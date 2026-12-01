#!/usr/bin/env python3
"""One-shot local SQLite store; no legacy command/control entry points."""
import argparse
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path, PureWindowsPath
import re
import sqlite3
import sys
from urllib.parse import quote
import uuid

SCHEMA_VERSION=1
MAX_SAFE=9007199254740991
UNKNOWN={'kind':'unknown','id':None,'evidenceRef':None}
NOTICE='已保存/读取本地计划；未执行，未投递'
class Fault(Exception):
    def __init__(self,code,status=400,message=None,fields=None,current=None): self.code,self.status,self.message,self.fields,self.current=code,status,message or code,fields or [],current

def now():return datetime.now(timezone.utc).isoformat()
def uid():return str(uuid.uuid4())
def pairs(items):
    result={}
    for k,v in items:
        if k in result:raise Fault('INVALID_JSON',message='重复JSON键')
        result[k]=v
    return result

def loads(raw):return json.loads(raw,object_pairs_hook=pairs,parse_float=lambda _: (_ for _ in ()).throw(Fault('INVALID_JSON',message='禁止浮点数')),parse_constant=lambda _: (_ for _ in ()).throw(Fault('INVALID_JSON')))
def quote(value):
    out='"'
    for ch in value:
        n=ord(ch)
        if ch=='"':out+='\\"'
        elif ch=='\\':out+='\\\\'
        elif ch=='\b':out+='\\b'
        elif ch=='\f':out+='\\f'
        elif ch=='\n':out+='\\n'
        elif ch=='\r':out+='\\r'
        elif ch=='\t':out+='\\t'
        elif n<32 or 0xD800<=n<=0xDFFF:out+='\\u%04x'%n
        else:out+=ch
    return out+'"'
def canonical(value):
    if value is None:return 'null'
    if value is True:return 'true'
    if value is False:return 'false'
    if isinstance(value,str):return quote(value)
    if type(value) is int and abs(value)<=MAX_SAFE:return str(value)
    if isinstance(value,list):return '['+','.join(canonical(x) for x in value)+']'
    if isinstance(value,dict):return '{'+','.join(quote(k)+':'+canonical(value[k]) for k in sorted(value))+'}'
    raise Fault('INVALID_FIELD',message='canonical-v1仅接受JSON及安全整数')
def digest(value):return hashlib.sha256(canonical(value).encode('utf-8')).hexdigest()
def require_uuid(value):
    if not isinstance(value,str) or not re.fullmatch(r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}',value):raise Fault('INVALID_FIELD',message='需要UUID')
def utf16(value):return len(value.encode('utf-16-le','surrogatepass'))//2
def nonempty(value):return isinstance(value,str) and bool(value.strip())
def field(path,code='PLAN_INCOMPLETE',message='请补充内容',**extra):return {'path':path,'code':code,'message':message,**extra}

def validate_shape(p):
    def obj(v,keys,path):
        if not isinstance(v,dict):raise Fault('INVALID_FIELD',fields=[field(path,'INVALID_FIELD','需要对象')])
        unknown=set(v)-set(keys);missing=set(keys)-set(v)
        if unknown:raise Fault('UNKNOWN_FIELD',fields=[field(path+'/'+k,'UNKNOWN_FIELD','未知字段') for k in sorted(unknown)])
        if missing:raise Fault('INVALID_FIELD',fields=[field(path+'/'+k,'INVALID_FIELD','字段缺失') for k in sorted(missing)])
    def text(v,path,nullable=False):
        if nullable and v is None:return
        if not isinstance(v,str) or utf16(v)>12000:raise Fault('INVALID_FIELD',fields=[field(path,'INVALID_FIELD','文本类型或长度不合法')])
    def array(v,path):
        if not isinstance(v,list) or len(v)>200:raise Fault('INVALID_FIELD',fields=[field(path,'INVALID_FIELD','数组超限或类型不合法')])
    def strings(v,path):
        array(v,path)
        for i,x in enumerate(v):text(x,path+'/'+str(i))
    def actor(v,path):
        obj(v,['kind','id','evidenceRef'],path)
        if v['kind'] not in ('human','session','legacy_label','unknown'):raise Fault('INVALID_FIELD')
        text(v['id'],path+'/id',True);text(v['evidenceRef'],path+'/evidenceRef',True)
    obj(p,['mission','background','backgroundRefIds','teamCompatibilityRefIds','goalResolution','tasks','progressPolicy'],'')
    m=p['mission'];obj(m,['slug','goal','scope','exclusions','priority','knowledgeVersionIds','teamVersionIds','expectedDeliverables','acceptance','constraints'],'/mission')
    for k in ['slug','goal','scope','exclusions','priority']:text(m[k],'/mission/'+k)
    if not re.fullmatch('[a-z0-9][a-z0-9-]{0,47}',m['slug']) or m['priority'] not in ['P0','P1','P2','P3']:raise Fault('INVALID_FIELD')
    for k in ['knowledgeVersionIds','teamVersionIds','expectedDeliverables','acceptance','constraints']:strings(m[k],'/mission/'+k)
    if m['knowledgeVersionIds'] or m['teamVersionIds']:raise Fault('INVALID_FIELD',message='正式版本未接入，必须为空')
    b=p['background'];obj(b,['goal','authorizedSources','content','gaps'],'/background')
    text(b['goal'],'/background/goal');text(b['content'],'/background/content');strings(b['gaps'],'/background/gaps');array(b['authorizedSources'],'/background/authorizedSources')
    for i,s in enumerate(b['authorizedSources']):
        path='/background/authorizedSources/'+str(i);obj(s,['locator','scope','sha256','collectedAt','content','missingReason'],path)
        for k in ['locator','content']:text(s[k],path+'/'+k)
        for k in ['sha256','collectedAt','missingReason']:text(s[k],path+'/'+k,True)
        if s['scope'] not in ['project-file','manual-context','inline']:raise Fault('INVALID_FIELD')
    for k in ['backgroundRefIds','teamCompatibilityRefIds']:strings(p[k],'/'+k)
    g=p['goalResolution']
    if g is not None:
        obj(g,['selected','metadataHash','bodyHash','actorAttestation'],'/goalResolution')
        if g['selected'] not in ['metadata','body']:raise Fault('INVALID_FIELD')
        for k in ['metadataHash','bodyHash']:text(g[k],'/goalResolution/'+k)
        obj(g['actorAttestation'],['label','statement'],'/goalResolution/actorAttestation')
        for k in ['label','statement']:text(g['actorAttestation'][k],'/goalResolution/actorAttestation/'+k)
    obj(p['progressPolicy'],['denominator','emptyPercentage'],'/progressPolicy')
    if p['progressPolicy']!={'denominator':'all_legacy_tasks','emptyPercentage':None}:raise Fault('INVALID_FIELD')
    array(p['tasks'],'/tasks')
    for i,t in enumerate(p['tasks']):
        path='/tasks/'+str(i);obj(t,['rowId','title','description','teamRefId','roleKey','candidate','expectedModel','acceptance','requiredDeliverables','dependencyRowIds','baselineBackgroundRefIds','reviewer'],path)
        for k in ['rowId','title','description','roleKey']:text(t[k],path+'/'+k)
        if not re.fullmatch('[A-Za-z0-9_-]{1,64}',t['rowId']):raise Fault('INVALID_FIELD')
        text(t['teamRefId'],path+'/teamRefId',True);actor(t['candidate'],path+'/candidate')
        if t['expectedModel'] is not None:
            obj(t['expectedModel'],['provider','model','note'],path+'/expectedModel')
            for k in ['provider','model']:text(t['expectedModel'][k],path+'/expectedModel/'+k,True)
            text(t['expectedModel']['note'],path+'/expectedModel/note')
        for k in ['acceptance','dependencyRowIds','baselineBackgroundRefIds']:strings(t[k],path+'/'+k)
        array(t['requiredDeliverables'],path+'/requiredDeliverables')
        for j,d in enumerate(t['requiredDeliverables']):
            q=path+'/requiredDeliverables/'+str(j);obj(d,['rowId','title','type','expectedLocation'],q)
            for k in ['rowId','title','type','expectedLocation']:text(d[k],q+'/'+k)
            if not re.fullmatch('[A-Za-z0-9_-]{1,64}',d['rowId']):raise Fault('INVALID_FIELD')
        r=t['reviewer'];obj(r,['teamRefId','roleKey','candidate'],path+'/reviewer');text(r['teamRefId'],path+'/reviewer/teamRefId',True);text(r['roleKey'],path+'/reviewer/roleKey');actor(r['candidate'],path+'/reviewer/candidate')
    if len(canonical(p).encode())>750*1024:raise Fault('PAYLOAD_TOO_LARGE',413)

def validate_plan(p,refs):
    validate_shape(p);errors=[]
    def need(value,path):
        if not nonempty(value):errors.append(field(path))
    def items(values,path):
        if not values or any(not nonempty(x) for x in values):errors.append(field(path))
    for k in ['slug','goal','scope','exclusions']:need(p['mission'][k],'/mission/'+k)
    for k in ['expectedDeliverables','acceptance']:items(p['mission'][k],'/mission/'+k)
    for k in ['goal','content']:need(p['background'][k],'/background/'+k)
    refmap={r['refId']:r for r in refs}
    for key,kind in [('backgroundRefIds','background'),('teamCompatibilityRefIds','team_compat')]:
        if not p[key]:errors.append(field('/'+key,'REFERENCE_INVALID','需要已确认本地引用'))
        for i,rid in enumerate(p[key]):
            if refmap.get(rid,{}).get('kind')!=kind:errors.append(field('/'+key+'/'+str(i),'REFERENCE_INVALID','引用不存在或类型不符'))
    ids={}
    for i,t in enumerate(p['tasks']):
        if t['rowId'] in ids:errors.append(field('/tasks/'+str(i)+'/rowId','DEPENDENCY_INVALID','计划行重复'))
        ids[t['rowId']]=i
    if not ids:errors.append(field('/tasks'))
    for i,t in enumerate(p['tasks']):
        path='/tasks/'+str(i)
        for k in ['title','description','roleKey']:need(t[k],path+'/'+k)
        items(t['acceptance'],path+'/acceptance')
        if not t['requiredDeliverables']:errors.append(field(path+'/requiredDeliverables'))
        outputs=set()
        for j,d in enumerate(t['requiredDeliverables']):
            for k in ['title','type','expectedLocation']:need(d[k],path+'/requiredDeliverables/'+str(j)+'/'+k)
            if d['rowId'] in outputs:errors.append(field(path+'/requiredDeliverables/'+str(j)+'/rowId','INVALID_FIELD','交付键重复'))
            outputs.add(d['rowId'])
        role=next((r for r in refmap.get(t['teamRefId'],{}).get('content',{}).get('roles',[]) if r['key']==t['roleKey']),None)
        review=next((r for r in refmap.get(t['reviewer']['teamRefId'],{}).get('content',{}).get('roles',[]) if r['key']==t['reviewer']['roleKey']),None)
        if t['teamRefId'] not in p['teamCompatibilityRefIds'] or not role or not any(nonempty(x) for x in role['responsibilities']):errors.append(field(path+'/teamRefId','REFERENCE_INVALID','缺少职责'))
        if t['reviewer']['teamRefId'] not in p['teamCompatibilityRefIds'] or not review or not any(nonempty(x) for x in review['responsibilities']) or t['reviewer']['roleKey'] not in (role or {}).get('reviewRoleKeys',[]):errors.append(field(path+'/reviewer','REFERENCE_INVALID','缺少审核职责'))
        for a,q in [(t['candidate'],path+'/candidate'),(t['reviewer']['candidate'],path+'/reviewer/candidate')]:
            if a['kind']=='unknown' or not nonempty(a['id']):errors.append(field(q))
        if t['candidate']['id']==t['reviewer']['candidate']['id']:errors.append(field(path+'/reviewer/candidate',message='工作审核候选需不同'))
        if not t['baselineBackgroundRefIds'] or any(x not in p['backgroundRefIds'] for x in t['baselineBackgroundRefIds']):errors.append(field(path+'/baselineBackgroundRefIds','REFERENCE_INVALID'))
        seen=set()
        for dep in t['dependencyRowIds']:
            if dep==t['rowId'] or dep not in ids or dep in seen:errors.append(field(path+'/dependencyRowIds','DEPENDENCY_INVALID','自环、悬空或重复'))
            seen.add(dep)
    state={};stack=[]
    def visit(rid):
        if state.get(rid)==2:return
        if state.get(rid)==1:
            errors.append(field('/tasks/'+str(ids[rid])+'/dependencyRowIds','DEPENDENCY_INVALID','依赖循环',cyclePath=stack[stack.index(rid):]+[rid]));return
        state[rid]=1;stack.append(rid)
        for dep in p['tasks'][ids[rid]]['dependencyRowIds']:
            if dep in ids:visit(dep)
        stack.pop();state[rid]=2
    for rid in ids:visit(rid)
    return errors

SCHEMA='''
CREATE TABLE bindings(workspace_key TEXT PRIMARY KEY,project_id TEXT UNIQUE NOT NULL,registry_id TEXT NOT NULL,canonical_path TEXT NOT NULL,aliases_json TEXT NOT NULL,revision INTEGER NOT NULL,record_json TEXT NOT NULL);
CREATE TABLE identities(workspace_key TEXT NOT NULL REFERENCES bindings(workspace_key),kind TEXT NOT NULL,locator TEXT NOT NULL,generation TEXT NOT NULL,entity_id TEXT UNIQUE NOT NULL,parent_mission_id TEXT REFERENCES identities(entity_id),active INTEGER NOT NULL,source_origin_json TEXT NOT NULL,PRIMARY KEY(workspace_key,kind,locator,generation));
CREATE UNIQUE INDEX active_locator ON identities(workspace_key,kind,locator) WHERE active=1;
CREATE TABLE references_store(ref_id TEXT PRIMARY KEY,workspace_key TEXT NOT NULL REFERENCES bindings(workspace_key),mission_id TEXT NOT NULL REFERENCES identities(entity_id),generation TEXT NOT NULL,kind TEXT NOT NULL,canonical_json TEXT NOT NULL,payload_hash TEXT NOT NULL,actor_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE drafts(draft_id TEXT PRIMARY KEY,workspace_key TEXT NOT NULL REFERENCES bindings(workspace_key),mission_id TEXT NOT NULL REFERENCES identities(entity_id),generation TEXT NOT NULL,revision INTEGER NOT NULL,plan_revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_hash TEXT NOT NULL,confirmed_id TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,preview_json TEXT NOT NULL);
CREATE TABLE draft_versions(draft_id TEXT NOT NULL REFERENCES drafts(draft_id),revision INTEGER NOT NULL,plan_revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_hash TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(draft_id,revision));
CREATE TABLE confirmations(confirmation_id TEXT PRIMARY KEY,draft_id TEXT NOT NULL REFERENCES drafts(draft_id),plan_revision INTEGER NOT NULL,payload_hash TEXT NOT NULL,canonical_json TEXT NOT NULL,actor_json TEXT NOT NULL,confirmed_at TEXT NOT NULL);
CREATE TABLE confirmation_events(event_id TEXT PRIMARY KEY,draft_id TEXT NOT NULL REFERENCES drafts(draft_id),confirmation_id TEXT NOT NULL REFERENCES confirmations(confirmation_id),kind TEXT NOT NULL,reason TEXT NOT NULL,revision INTEGER NOT NULL,at TEXT NOT NULL);
CREATE TABLE requests(workspace_key TEXT NOT NULL REFERENCES bindings(workspace_key),request_id TEXT NOT NULL,action TEXT NOT NULL,scope_id TEXT,fingerprint TEXT NOT NULL,response_json TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(workspace_key,request_id));
'''

def is_wsl_unc(raw):
    return bool(re.match(r'^(?:\\\\|//)(?:wsl\.localhost|wsl\$)[\\/]', str(raw), re.IGNORECASE))

def sqlite_uri(db, mode):
    raw = str(db)
    if raw.startswith(('\\\\', '//')):
        segs = [quote(s, safe='') for s in re.split(r'[\\/]+', re.sub(r'^[\\/]{2}', '', raw)) if s]
        extra = '&nolock=1' if is_wsl_unc(raw) else ''
        return f"file://localhost//{'/'.join(segs)}?mode={mode}{extra}"
    return f"{db.as_uri()}?mode={mode}"

def safe_db(root,write=False):
    root=Path(root).resolve(strict=True)
    if str(root).startswith(('\\\\','//')) and not is_wsl_unc(root):raise Fault('PATH_FORBIDDEN',403,message='只支持本地文件系统')
    directory=root/'.agent-team-workbench-p0';db=directory/'p0.sqlite3'
    for path in [directory,db,directory/'backups']:
        if path.resolve()!=path.absolute():raise Fault('PATH_FORBIDDEN',403,message='store禁止symlink/reparse')
    if write:directory.mkdir(exist_ok=True)
    return db

def connect(db,write=False):
    if not db.exists() and not write:return None
    if is_wsl_unc(db):
        con=sqlite3.connect(sqlite_uri(db,'rwc' if write else 'rw'),uri=True,timeout=5,isolation_level=None)
    else:
        con=sqlite3.connect(str(db) if write else sqlite_uri(db,'rw'),uri=not write,timeout=5,isolation_level=None)
    con.row_factory=sqlite3.Row;con.execute('PRAGMA foreign_keys=ON');con.execute('PRAGMA busy_timeout=5000');con.execute('PRAGMA synchronous=FULL')
    version=con.execute('PRAGMA user_version').fetchone()[0]
    if version not in [0,1]:con.close();raise Fault('SCHEMA_UNSUPPORTED',503)
    if version==0:
        if con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchone():con.close();raise Fault('SCHEMA_UNSUPPORTED',503)
        if not write:con.close();raise Fault('SCHEMA_UNSUPPORTED',503)
        con.execute('PRAGMA journal_mode=DELETE')
        # BEGIN and recheck schema while holding the writer lock for concurrent first registration.
        con.execute('BEGIN IMMEDIATE')
        if con.execute('PRAGMA user_version').fetchone()[0]==0:
            for statement in SCHEMA.split(';'):
                if statement.strip():con.execute(statement)
            for table in ['references_store','draft_versions','confirmations','confirmation_events','requests']:
                for op in ['UPDATE','DELETE']:con.execute(f'CREATE TRIGGER immutable_{table}_{op} BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,\'immutable history\'); END')
            con.execute('PRAGMA user_version=1')
        con.commit()
    return con

def beginMutation(con):con.execute('BEGIN IMMEDIATE')
def commitMutation(con):con.commit()
def read_result(db,key,rid):
    con=connect(db)
    try:
        row=con.execute('SELECT response_json FROM requests WHERE workspace_key=? AND request_id=?',(key,rid)).fetchone()
        if not row:raise Fault('STORAGE_RESULT_UNKNOWN',503)
        return loads(row[0])
    finally:con.close()

def reader():
    spec=importlib.util.spec_from_file_location('_p0_read',Path(__file__).with_name('p0-read.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def binding(con):
    row=con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone() if con else None
    return loads(row[0]) if row else None

def ensure_scope(con,req,root):
    b=binding(con)
    if not b or req.get('workspaceKey')!=b['workspaceKey']:raise Fault('IDENTITY_REQUIRED',409)
    if b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req.get('workspaceId'):raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
    return b

def identities(con,key):return [dict(r) for r in con.execute('SELECT * FROM identities WHERE workspace_key=?',(key,))]
def identity_record(row):
    origin=loads(row['source_origin_json']);return {'workspaceKey':row['workspace_key'],'entityKind':row['kind'],'legacyLocator':row['locator'],'generation':row['generation'],'entityId':row['entity_id'],'active':bool(row['active']),**origin}

def project_snapshot(con,req,root,snapshot=None):
    b=ensure_scope(con,req,root);scope=req.get('missionIdentity')
    if not isinstance(scope,dict) or set(scope)!=set(['missionId','generation']):raise Fault('INVALID_FIELD')
    row=con.execute("SELECT * FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",(b['workspaceKey'],scope['missionId'],scope['generation'])).fetchone()
    if not row:raise Fault('GENERATION_CONFLICT',409)
    snapshot=snapshot or reader().sample(root,req['workspaceId']);slug=row['locator'].split('/')[-1];mission=next((m for m in snapshot['missions'] if m['slug']==slug),None)
    if not mission:raise Fault('GENERATION_CONFLICT',409,message='原组缺失或损坏')
    if slug in req.get('_observedMissing',[]):raise Fault('GENERATION_CONFLICT',409,message='曾缺失后重现，需登记新世代')
    origin=loads(row['source_origin_json'])
    if origin.get('currentStatus')!='active' or mission['legacy']['metadata']['created_at']!=origin['originCreatedAt']:raise Fault('GENERATION_CONFLICT',409)
    return b,mission,snapshot

def guards(b,m,s):return {'bindingRevision':b['revision'],'metadataHash':m['sources']['metadata']['sha256'],'goalHash':m['sources']['goal']['sha256'],'tasksHash':m['sources']['tasks']['sha256'],'teamsHash':s['teams']['source']['sha256'],'manualHash':s['manual']['source']['sha256']}

def draft_row(con,req):
    row=con.execute('SELECT * FROM drafts WHERE draft_id=?',(req.get('draftId'),)).fetchone()
    if not row:raise Fault('DRAFT_NOT_FOUND',404)
    scope=req['missionIdentity']
    if row['workspace_key']!=req['workspaceKey'] or row['mission_id']!=scope['missionId'] or row['generation']!=scope['generation']:raise Fault('GENERATION_CONFLICT',409)
    return row

def references(con,req,p):
    result=[]
    for rid in sorted(set(p['backgroundRefIds']+p['teamCompatibilityRefIds'])):
        row=con.execute('SELECT * FROM references_store WHERE ref_id=?',(rid,)).fetchone()
        if not row:raise Fault('REFERENCE_NOT_FOUND',404)
        if (row['workspace_key'],row['mission_id'],row['generation'])!=(req['workspaceKey'],req['missionIdentity']['missionId'],req['missionIdentity']['generation']):raise Fault('REFERENCE_INVALID')
        content=loads(row['canonical_json'])
        if digest(content)!=row['payload_hash']:raise Fault('STORAGE_CORRUPT',503)
        result.append(content)
    return result

def preview(con,req,b,m,s,p):
    if p['mission']['slug']!=m['slug']:raise Fault('GENERATION_CONFLICT',409,message='草稿slug必须等于已绑定原组')
    refs=references(con,req,p)
    obj={'contractVersion':1,'workspaceKey':req['workspaceKey'],'missionIdentity':req['missionIdentity'],'payload':p,'resolvedReferences':refs,'sourceGuards':guards(b,m,s)}
    if len(canonical(obj).encode())>750*1024:raise Fault('PAYLOAD_TOO_LARGE',413)
    return obj

def validation(con,req,b,m,s,p,refs):
    errors=validate_plan(p,refs)
    if s['errors'] or s.get('stale'):errors.append(field('','SOURCE_INVALID','来源不完整或过期'))
    g=m['goalComparison'];res=p['goalResolution']
    if not g['equivalent'] and not (res and res['metadataHash']==g['metadataHash'] and res['bodyHash']==g['bodyHash'] and nonempty(res['actorAttestation']['statement'])):errors.append(field('/goalResolution','GOAL_CONFLICT','目标双源需明确选择'))
    for task in m['legacy']['tasks']:
        row=con.execute("SELECT entity_id FROM identities WHERE workspace_key=? AND kind='task' AND locator=? AND active=1",(b['workspaceKey'],req['missionIdentity']['missionId']+'/'+task['id'])).fetchone()
        if not row:errors.append(field('/tasks','IDENTITY_REQUIRED','原任务有未登记映射'))
    for i,r in enumerate(refs):
        try:
            candidate=reference_candidate(root=Path(b['canonicalPath']),req={**req,'kind':r['kind'],'selection':r['selection'],'supplement':r.get('supplement')},m=m,s=s)
            if candidate['sourceHash']!=r['sourceHash'] or candidate['content']!=r['content']:errors.append(field('/resolvedReferences/'+str(i),'REFERENCE_INVALID','原来源已改变'))
        except Exception:errors.append(field('/resolvedReferences/'+str(i),'REFERENCE_INVALID','当前来源不可用'))
    return errors

def confirmation(con,cid):
    row=con.execute('SELECT canonical_json FROM confirmations WHERE confirmation_id=?',(cid,)).fetchone() if cid else None
    return loads(row[0]) if row else None

def envelope(con,row,req,b,m,s):
    p=loads(row['payload_json']);stored=loads(row['preview_json']);current=preview(con,req,b,m,s,p);conf=confirmation(con,row['confirmed_id']);changed=digest(current)!=row['payload_hash'];errs=validation(con,req,b,m,s,p,current['resolvedReferences'])
    history=[loads(x[0]) for x in con.execute('SELECT canonical_json FROM confirmations WHERE draft_id=? ORDER BY rowid',(row['draft_id'],))]+[dict(x) for x in con.execute('SELECT * FROM confirmation_events WHERE draft_id=? ORDER BY rowid',(row['draft_id'],))]
    return {'schemaVersion':1,'contractVersion':1,'draftId':row['draft_id'],'workspaceKey':row['workspace_key'],'missionIdentity':{'missionId':row['mission_id'],'generation':row['generation']},'revision':row['revision'],'planRevision':row['plan_revision'],'payload':p,'payloadHash':row['payload_hash'],'confirmedPlanRevision':conf['planRevision'] if conf else None,'confirmation':conf,'effectiveConfirmation':conf if not changed and not errs else None,'confirmationStatus':'stale' if conf and (changed or errs) else 'confirmed' if conf else 'draft','confirmationHistory':history,'createdBy':UNKNOWN,'createdAt':row['created_at'],'updatedAt':row['updated_at'],'source':{'system':'p0-store','locator':'draft:'+row['draft_id'],'sha256':row['payload_hash'],'hashMissingReason':None},'observedAt':s['observedAt'],'coverage':s['coverage'],'stale':changed,'errors':s['errors'],'validationErrors':errs}

def reference_candidate(root,req,m,s):
    selection=req.get('selection');kind=req.get('kind');supplement=req.get('supplement')
    if not isinstance(selection,dict) or set(selection)!=set(['locator','teamKey','inlineContent']):raise Fault('INVALID_FIELD')
    locator=selection['locator'];source_hash=None;content=None
    if kind=='background':
        if selection['teamKey'] is not None or supplement is not None:raise Fault('INVALID_FIELD')
        if locator=='draft:'+req['draftId']+'/background':
            content=selection['inlineContent']
            if not isinstance(content,str) or utf16(content)>12000:raise Fault('INVALID_FIELD')
            source_hash=hashlib.sha256(content.encode()).hexdigest()
        elif locator.startswith('manual:'):
            key=locator[len('manual:'):]
            if key not in reader().MANUAL_FIELDS or selection['inlineContent'] is not None:raise Fault('PATH_FORBIDDEN',403)
            content=(s['manual']['context'] or {}).get(key)
            if not isinstance(content,str):raise Fault('REFERENCE_INVALID')
            source_hash=s['manual']['source']['sha256']
        else:
            prefix='projects/'+m['slug']+'/'
            if not isinstance(locator,str) or not locator.startswith(prefix) or '..' in locator.replace('\\','/').split('/') or PureWindowsPath(locator).drive or selection['inlineContent'] is not None:raise Fault('PATH_FORBIDDEN',403)
            path=reader().safe(root,locator)
            if not path.is_file():raise Fault('REFERENCE_INVALID')
            with path.open('rb') as f:raw=f.read(256*1024+1)
            if len(raw)>256*1024:raise Fault('SOURCE_TOO_LARGE',413)
            content=raw.decode('utf-8');source_hash=hashlib.sha256(raw).hexdigest()
        content={'goal':m['legacy']['metadata']['goal'],'authorizedSources':[{'locator':locator,'sha256':source_hash,'content':content}],'content':content,'gaps':[]}
    elif kind=='team_compat':
        if locator!='teams/teams.yaml' or selection['inlineContent'] is not None or selection['teamKey'] not in s['teams']['parsed']:raise Fault('REFERENCE_INVALID')
        raw=s['teams']['parsed'][selection['teamKey']]
        if not isinstance(supplement,dict) or set(supplement)!=set(['roles','collaborationRules','reviewerPolicy']):raise Fault('REFERENCE_INVALID')
        keys=[raw['lead_role']]+raw['member_roles'];roles=supplement['roles']
        if not isinstance(roles,list) or not roles or len(roles)>200 or len({r.get('key') for r in roles})!=len(roles):raise Fault('REFERENCE_INVALID')
        for role in roles:
            if set(role)!=set(['key','responsibilities','reviewRoleKeys','expectedModel']) or role['key'] not in keys or not role['responsibilities'] or any(not nonempty(x) for x in role['responsibilities']) or any(x not in keys for x in role['reviewRoleKeys']):raise Fault('REFERENCE_INVALID')
        if not supplement['collaborationRules'] or any(not nonempty(x) for x in supplement['collaborationRules']) or supplement['reviewerPolicy']!={'independentActorsRequired':True}:raise Fault('REFERENCE_INVALID')
        content={'teamKey':selection['teamKey'],'configLocator':locator,'configSha256':s['teams']['source']['sha256'],'rawTeam':raw,**supplement};source_hash=s['teams']['source']['sha256']
    else:raise Fault('INVALID_FIELD')
    return {'kind':kind,'sourceLocator':locator,'sourceHash':source_hash,'content':content,'selection':selection,'supplement':supplement,'sourceEnvelope':{'source':{'system':'manual' if kind=='background' else 'legacy-cli','locator':locator,'sha256':source_hash,'hashMissingReason':None},'observedAt':s['observedAt'],'coverage':s['coverage'],'stale':False,'errors':[]}}

def require_authority(req):
    authority=req.get('_authority')
    if not isinstance(authority,dict) or authority.get('canConfirmLocalPlans') is not True:raise Fault('CONFIRM_AUTHORITY_UNAVAILABLE',503)
    actor=authority.get('actor',{})
    if actor.get('kind') not in ['human','session'] or not nonempty(actor.get('id')) or not nonempty(actor.get('evidenceRef')):raise Fault('CONFIRM_AUTHORITY_UNAVAILABLE',503)
    return actor

def check_revision(req,current):
    if req['expectedRevision']!=current:raise Fault('REVISION_CONFLICT',409,current=current,message='草稿已更新，请比较后重试')

def version(con,row):con.execute('INSERT INTO draft_versions VALUES(?,?,?,?,?,?)',(row['draft_id'],row['revision'],row['plan_revision'],row['payload_json'],row['payload_hash'],row['updated_at']))
def event(con,row,kind,reason,revision):
    if row['confirmed_id']:con.execute('INSERT INTO confirmation_events VALUES(?,?,?,?,?,?,?)',(uid(),row['draft_id'],row['confirmed_id'],kind,reason,revision,now()))
def update_draft(con,row,revision,plan_revision,payload,hashvalue,confirmed,preview_obj):
    cursor=con.execute('UPDATE drafts SET revision=?,plan_revision=?,payload_json=?,payload_hash=?,confirmed_id=?,updated_at=?,preview_json=? WHERE draft_id=? AND revision=?',(revision,plan_revision,canonical(payload),hashvalue,confirmed,now(),canonical(preview_obj),row['draft_id'],row['revision']))
    if cursor.rowcount!=1:raise Fault('REVISION_CONFLICT',409,current=row['revision'])
    updated=con.execute('SELECT * FROM drafts WHERE draft_id=?',(row['draft_id'],)).fetchone();version(con,updated);return updated

def bind(con,req,root,s):
    if req.get('candidateHash')!=s['bindingCandidateHash'] or s['errors']:raise Fault('SOURCE_CHANGED',409)
    att=req.get('attestation')
    if not isinstance(att,dict) or set(att)!=set(['label','statement']) or not all(nonempty(att[k]) for k in att):raise Fault('INVALID_FIELD')
    b=binding(con);mode=req.get('mode');previous=req.get('previousWorkspaceKey');target=req.get('targetSlug')
    if mode not in ['register','extend','new-generation','move','fork','restore']:raise Fault('INVALID_FIELD')
    if b:
        check_revision(req,b['revision'])
        if mode=='register':raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
        if mode in ['move','fork','restore']:
            if previous!=b['workspaceKey']:raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
            # Restore requires an offline verified backup operation, never an ordinary bind override.
            if mode=='restore':raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409,message='请先离线核验backup manifest/hash及唯一活动实例')
            if mode=='move' and (Path(b['canonicalPath']).exists() or b['canonicalPath']==str(root)):raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
            if mode=='fork':
                # A copied database cannot relabel historical snapshots; create fresh binding and leave old rows foreign.
                b=None
            else:b['pathAliases'].append(b['canonicalPath']);b['canonicalPath']=str(root);b['registryWorkspaceId']=req['workspaceId']
        elif b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req['workspaceId'] or req.get('workspaceKey')!=b['workspaceKey']:raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
    else:
        if mode!='register':raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
        check_revision(req,0)
    if b is None:
        b={'workspaceKey':uid(),'projectId':uid(),'registryWorkspaceId':req['workspaceId'],'canonicalPath':str(root),'pathAliases':[],'hostInstanceKey':None,'hostMissingReason':'unconnected','revision':0,'verifiedAt':now(),'attestation':{**att,'authentication':'unverified'}}
        con.execute('INSERT INTO bindings VALUES(?,?,?,?,?,?,?)',(b['workspaceKey'],b['projectId'],req['workspaceId'],str(root),'[]',0,canonical(b)))
    b['revision']+=1;b['verifiedAt']=now();b['attestation']={**att,'authentication':'unverified'}
    con.execute('UPDATE bindings SET revision=?,record_json=?,canonical_path=?,registry_id=?,aliases_json=? WHERE workspace_key=?',(b['revision'],canonical(b),b['canonicalPath'],b['registryWorkspaceId'],canonical(b['pathAliases']),b['workspaceKey']))
    present={'projects/'+m['slug'] for m in s['missions']}
    for old in con.execute("SELECT * FROM identities WHERE workspace_key=? AND kind='mission' AND active=1",(b['workspaceKey'],)).fetchall():
        if old['locator'] not in present:
            origin=loads(old['source_origin_json']);origin['currentStatus']='missing';con.execute('UPDATE identities SET source_origin_json=? WHERE entity_id=?',(canonical(origin),old['entity_id']))
    for m in s['missions']:
        if m['slug'] in req.get('_observedMissing',[]) and not (mode=='new-generation' and m['slug']==target):raise Fault('GENERATION_CONFLICT',409)
        locator='projects/'+m['slug'];existing=con.execute("SELECT * FROM identities WHERE workspace_key=? AND kind='mission' AND locator=? AND active=1",(b['workspaceKey'],locator)).fetchone()
        if mode=='new-generation' and m['slug']==target and existing:
            con.execute('UPDATE identities SET active=0 WHERE workspace_key=? AND (entity_id=? OR parent_mission_id=?)',(b['workspaceKey'],existing['entity_id'],existing['entity_id']));existing=None
        if existing:
            origin=loads(existing['source_origin_json'])
            if origin['originCreatedAt']!=m['legacy']['metadata']['created_at'] or origin.get('currentStatus')!='active':raise Fault('GENERATION_CONFLICT',409)
            mid,gen=existing['entity_id'],existing['generation']
        else:
            mid,gen=uid(),uid();origin={'originCreatedAt':m['legacy']['metadata']['created_at'],'originProjectHashAtBinding':m['sources']['metadata']['sha256'],'currentStatus':'active','bindingRevision':b['revision'],'registeredAt':now(),'attestation':b['attestation']}
            con.execute('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)',(b['workspaceKey'],'mission',locator,gen,mid,None,1,canonical(origin)))
        for task in m['legacy']['tasks']:
            loc=mid+'/'+task['id']
            if not con.execute("SELECT 1 FROM identities WHERE workspace_key=? AND kind='task' AND locator=? AND active=1",(b['workspaceKey'],loc)).fetchone():con.execute('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)',(b['workspaceKey'],'task',loc,gen,uid(),mid,1,canonical({'originCreatedAt':task.get('created_at'),'originProjectHashAtBinding':m['sources']['tasks']['sha256'],'currentStatus':'active','bindingRevision':b['revision'],'registeredAt':now(),'attestation':b['attestation']})))
    if mode=='new-generation' and not any(m['slug']==target for m in s['missions']):raise Fault('INVALID_FIELD')
    return {'binding':b,'identities':[identity_record(x) for x in identities(con,b['workspaceKey'])],'bindingRevision':b['revision']},b['workspaceKey']

def enrich_read(con,req,root,s):
    b=binding(con);s['binding']=b
    if not b:return s
    if b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req['workspaceId']:
        s['identityStatus']='identity_conflict';s['errors'].append({'scope':'binding','code':'IDENTITY_RECONCILIATION_REQUIRED','message':'移动或复制需人工登记'});s['partial']=True;return s
    records=identities(con,b['workspaceKey']);mapping={r['locator']:r for r in records if r['kind']=='mission' and r['active']}
    for m in s['missions']:
        r=mapping.get('projects/'+m['slug'])
        if not r:continue
        origin=loads(r['source_origin_json']);conflict=origin['originCreatedAt']!=m['legacy']['metadata']['created_at'] or origin.get('currentStatus')!='active'
        m['missionIdentity']={'missionId':r['entity_id'],'generation':r['generation']};m['identityStatus']='identity_conflict' if conflict else 'registered'
        taskmap={x['locator']:x for x in records if x['kind']=='task' and x['active']}
        m['taskIdentities']=[{'rawTaskId':t['id'],'entityId':taskmap.get(r['entity_id']+'/'+t['id'],{}).get('entity_id'),'generation':r['generation'],'identityStatus':'registered' if r['entity_id']+'/'+t['id'] in taskmap else 'unregistered'} for t in m['legacy']['tasks']]
        m['overview']['nextStep']='核对数据' if conflict or any(t['identityStatus']=='unregistered' for t in m['taskIdentities']) else '补背景'
    # Read stays read-only: missing observation is persisted only on the next explicit bind/mutation.
    return s

WRITES={'p0-bind','p0-draft-save','p0-reference-freeze','p0-plan-confirm','p0-plan-cancel'}
ACTIONS=WRITES|{'p0-read','p0-draft-get','p0-reference-preview','p0-plan-validate','p0-request-get','p0-export'}
ACTION_FIELDS={
'p0-read':[], 'p0-bind':['mode','requestId','expectedRevision','candidateHash','attestation','previousWorkspaceKey','targetSlug'],
'p0-draft-get':['draftId'], 'p0-draft-save':['draftId','requestId','expectedRevision','payload'],
'p0-reference-preview':['draftId','kind','selection','supplement'], 'p0-reference-freeze':['draftId','requestId','expectedRevision','candidate','candidateHash','acknowledgement'],
'p0-plan-validate':['draftId','expectedRevision'], 'p0-plan-confirm':['draftId','requestId','expectedRevision','planRevision','payloadHash','acknowledgement'],
'p0-plan-cancel':['draftId','requestId','expectedRevision','confirmationId','reason'], 'p0-request-get':['requestId'], 'p0-export':['draftId','expectedRevision']}
def execute(root,req):
    root=Path(root).resolve(strict=True);action=req.get('action')
    if action in ACTION_FIELDS:
        allowed=set(['action','contractVersion','workspaceId','workspaceKey','missionIdentity','_authority','_observedMissing']+ACTION_FIELDS[action])
        unknown=set(req)-allowed
        if unknown:raise Fault('UNKNOWN_FIELD',fields=[field('/'+k,'UNKNOWN_FIELD','未知请求字段') for k in sorted(unknown)])
        required=set(['contractVersion','workspaceId','workspaceKey','missionIdentity']+ACTION_FIELDS[action])
        if required-set(req):raise Fault('INVALID_FIELD',message='请求字段缺失')
    if 'expectedRevision' in req and (type(req['expectedRevision']) is not int or not 0<=req['expectedRevision']<=MAX_SAFE):raise Fault('INVALID_FIELD')
    if action not in ACTIONS:raise Fault('INVALID_FIELD',message='未知p0 action')
    if req.get('contractVersion')!=1 or not nonempty(req.get('workspaceId')):raise Fault('INVALID_FIELD')
    write=action in WRITES
    if write:
        require_uuid(req.get('requestId'))
        if type(req.get('expectedRevision')) is not int or not 0<=req['expectedRevision']<=MAX_SAFE:raise Fault('INVALID_FIELD')
    if action not in ['p0-read','p0-bind','p0-request-get']:
        require_uuid(req.get('draftId'));require_uuid(req.get('workspaceKey'))
        for k in ['missionId','generation']:require_uuid((req.get('missionIdentity') or {}).get(k))
    db=safe_db(root,write)
    if write and db.exists() and db.stat().st_size>=100*1024*1024:raise Fault('STORAGE_QUOTA',503)
    con=connect(db,write)
    try:
        s=None
        if action=='p0-read':
            return enrich_read(con,req,root,reader().sample(root,req['workspaceId'])),None
        if not con:raise Fault('IDENTITY_REQUIRED',409)
        b=binding(con)
        if action!='p0-bind':b=ensure_scope(con,req,root)
        key=b['workspaceKey'] if b else None
        fp=digest({k:v for k,v in req.items() if k not in ['requestId','_authority','_observedMissing']})
        if write:
            beginMutation(con)
            existing=con.execute('SELECT * FROM requests WHERE workspace_key=? AND request_id=?',(key,req['requestId'])).fetchone() if key else None
            if existing:
                if existing['fingerprint']!=fp:raise Fault('REQUEST_ID_CONFLICT',409)
                result=loads(existing['response_json']);result['replayed']=True
                row=con.execute('SELECT revision FROM drafts WHERE draft_id=?',(req.get('draftId'),)).fetchone()
                result['currentRevision']=row[0] if row else b['revision'];con.rollback();return None,result
        if action=='p0-bind':
            s=reader().sample(root,req['workspaceId']);data,key=bind(con,req,root,s)
        elif action=='p0-request-get':
            row=con.execute('SELECT * FROM requests WHERE workspace_key=? AND request_id=?',(key,req.get('requestId'))).fetchone()
            if not row:raise Fault('REQUEST_NOT_FOUND',404)
            original=loads(row['response_json']);rev=con.execute('SELECT revision FROM drafts WHERE draft_id=?',(row['scope_id'],)).fetchone()
            return {'action':row['action'],'scope':row['scope_id'],'fingerprint':row['fingerprint'],'result':original,'currentRevision':rev[0] if rev else b['revision']},None
        else:
            b,m,s=project_snapshot(con,req,root)
            if action=='p0-draft-save':
                validate_shape(req.get('payload'));p=req['payload'];pr=preview(con,req,b,m,s,p);h=digest(pr);row=con.execute('SELECT * FROM drafts WHERE draft_id=?',(req['draftId'],)).fetchone()
                if row:
                    row=draft_row(con,req);check_revision(req,row['revision']);changed=h!=row['payload_hash']
                    if changed:event(con,row,'invalidated','SOURCE_CHANGED' if loads(row['preview_json'])['sourceGuards']!=pr['sourceGuards'] else 'PAYLOAD_CHANGED',row['revision']+1)
                    row=update_draft(con,row,row['revision']+1,row['plan_revision']+int(changed),p,h,None if changed else row['confirmed_id'],pr)
                else:
                    check_revision(req,0);at=now();con.execute('INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(req['draftId'],key,req['missionIdentity']['missionId'],req['missionIdentity']['generation'],1,1,canonical(p),h,None,at,at,canonical(pr)));row=draft_row(con,req);version(con,row)
                data=envelope(con,row,req,b,m,s)
            else:
                row=draft_row(con,req)
                if 'expectedRevision' in req:check_revision(req,row['revision'])
                p=loads(row['payload_json']);pr=preview(con,req,b,m,s,p);h=digest(pr)
                if action=='p0-draft-get':return envelope(con,row,req,b,m,s),None
                elif action=='p0-reference-preview':
                    candidate=reference_candidate(root,req,m,s);stable={k:v for k,v in candidate.items() if k!='sourceEnvelope'}
                    return {'candidate':candidate,'candidateHash':digest(stable),'sourceEnvelope':candidate['sourceEnvelope']},None
                elif action=='p0-reference-freeze':
                    actor=require_authority(req)
                    if req.get('acknowledgement')!='local-reference-only':raise Fault('INVALID_FIELD')
                    candidate=req.get('candidate',{});current=reference_candidate(root,{**req,'kind':candidate.get('kind'),'selection':candidate.get('selection'),'supplement':candidate.get('supplement')},m,s)
                    stable={k:v for k,v in current.items() if k!='sourceEnvelope'}
                    if digest(stable)!=req.get('candidateHash') or stable!={k:v for k,v in candidate.items() if k!='sourceEnvelope'}:raise Fault('SOURCE_CHANGED',409)
                    rid=uid();reference={'refId':rid,'localReferenceId':rid,'kind':current['kind'],'content':current['content'],'contentHash':digest(current['content']),'sourceLocator':current['sourceLocator'],'sourceHash':current['sourceHash'],'selection':current['selection'],'supplement':current['supplement'],'confirmedBy':actor,'confirmedAt':now(),'confirmationScope':'local-material-only' if current['kind']=='background' else 'local-team-compat-only','delivery':'not_provided','legacyReceipt':'unknown'}
                    con.execute('INSERT INTO references_store VALUES(?,?,?,?,?,?,?,?,?)',(rid,key,req['missionIdentity']['missionId'],req['missionIdentity']['generation'],reference['kind'],canonical(reference),digest(reference),canonical(actor),now()))
                    row=update_draft(con,row,row['revision']+1,row['plan_revision'],p,row['payload_hash'],row['confirmed_id'],loads(row['preview_json']));data={'reference':reference,'draft':envelope(con,row,req,b,m,s)}
                elif action=='p0-plan-validate':
                    if h!=row['payload_hash']:raise Fault('SOURCE_CHANGED',409,current=row['revision'])
                    errors=validation(con,req,b,m,s,p,pr['resolvedReferences']);return {'valid':not errors,'validationErrors':errors,'previewPayload':pr,'canonicalJson':canonical(pr),'payloadHash':h,'planRevision':row['plan_revision'],'effectiveConfirmation':envelope(con,row,req,b,m,s)['effectiveConfirmation']},None
                elif action=='p0-plan-confirm':
                    actor=require_authority(req)
                    if req.get('acknowledgement')!='local-plan-only-not-executed':raise Fault('INVALID_FIELD')
                    if h!=row['payload_hash']:raise Fault('SOURCE_CHANGED',409,current=row['revision'])
                    if req.get('payloadHash')!=h or req.get('planRevision')!=row['plan_revision']:raise Fault('CONFIRMATION_STALE',409,current=row['revision'])
                    errors=validation(con,req,b,m,s,p,pr['resolvedReferences'])
                    if errors:raise Fault(errors[0]['code'],400,fields=errors)
                    conf=confirmation(con,row['confirmed_id'])
                    if not conf:
                        cid=uid();conf={'id':cid,'draftId':row['draft_id'],'planRevision':row['plan_revision'],'payloadHash':h,'previewPayload':pr,'canonicalJson':canonical(pr),'referenceSummaries':[{'refId':r['refId'],'kind':r['kind'],'contentHash':r['contentHash'],'sourceHash':r['sourceHash']} for r in pr['resolvedReferences']],'actor':actor,'confirmedAt':now(),'confirmationScope':'local-plan-only','executionState':'not-executed'}
                        con.execute('INSERT INTO confirmations VALUES(?,?,?,?,?,?,?)',(cid,row['draft_id'],row['plan_revision'],h,canonical(conf),canonical(actor),conf['confirmedAt']))
                        row=update_draft(con,row,row['revision']+1,row['plan_revision'],p,h,cid,pr);event(con,row,'confirmed','HUMAN_ATTESTED',row['revision'])
                    data={'draft':envelope(con,row,req,b,m,s),'confirmation':conf}
                elif action=='p0-plan-cancel':
                    if not nonempty(req.get('reason')) or utf16(req['reason'])>4000:raise Fault('INVALID_FIELD')
                    if req.get('confirmationId')!=row['confirmed_id'] or not row['confirmed_id']:raise Fault('CONFIRMATION_STALE',409)
                    event(con,row,'cancelled',req['reason'],row['revision']+1);row=update_draft(con,row,row['revision']+1,row['plan_revision'],p,row['payload_hash'],None,loads(row['preview_json']));data={'draft':envelope(con,row,req,b,m,s)}
                elif action=='p0-export':
                    obj={'draft':envelope(con,row,req,b,m,s),'previewPayload':loads(row['preview_json'])};content=canonical(obj);return {'filename':'p0-plan-'+row['draft_id']+'-r'+str(row['revision'])+'.json','mime':'application/json','content':content,'sha256':hashlib.sha256(content.encode()).hexdigest()},None
                else:raise Fault('INVALID_FIELD')
        if write:
            response={'ok':True,'contractVersion':1,'action':action,'requestId':req['requestId'],'replayed':False,'data':data,'notice':NOTICE}
            con.execute('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',(key,req['requestId'],action,req.get('draftId'),fp,canonical(response),now()))
            commitMutation(con)
            try:response=read_result(db,key,req['requestId'])
            except Exception:raise Fault('STORAGE_RESULT_UNKNOWN',503)
            return None,response
        return data,None
    finally:
        if con:
            if con.in_transaction:con.rollback()
            con.close()

def dispatch(root,req):
    try:
        data,response=execute(root,req)
        return response or {'ok':True,'contractVersion':1,'action':req.get('action'),'requestId':req.get('requestId'),'replayed':False,'data':data,'notice':NOTICE}
    except Exception as exc:
        if isinstance(exc,Fault):error=exc
        elif isinstance(exc,sqlite3.Error):
            code=getattr(exc,'sqlite_errorcode',0)&255
            error=Fault('STORAGE_BUSY' if code in [sqlite3.SQLITE_BUSY,sqlite3.SQLITE_LOCKED] else 'STORAGE_CORRUPT' if code in [sqlite3.SQLITE_CORRUPT,sqlite3.SQLITE_NOTADB] else 'STORAGE_UNAVAILABLE',503)
        elif isinstance(exc,(json.JSONDecodeError,UnicodeError)):error=Fault('INVALID_JSON')
        else:error=Fault('STORAGE_UNAVAILABLE',503)
        return {'ok':False,'status':error.status,'contractVersion':1,'action':req.get('action'),'requestId':req.get('requestId'),'error':{'code':error.code,'message':error.message,'fields':error.fields,'currentRevision':error.current,'retryable':error.status==503},'notice':'本地输入应保留；未执行'}

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--root',required=True);args=parser.parse_args()
    try:
        raw=sys.stdin.buffer.read(1000001)
        if len(raw)>1000000:raise Fault('BODY_TOO_LARGE',413)
        req=loads(raw.decode('utf-8'));result=dispatch(args.root,req)
    except Exception as exc:result={'ok':False,'status':getattr(exc,'status',400),'error':{'code':getattr(exc,'code','INVALID_JSON'),'message':'无效请求','fields':[],'currentRevision':None,'retryable':False}}
    print(json.dumps(result,ensure_ascii=True,separators=(',',':')))
