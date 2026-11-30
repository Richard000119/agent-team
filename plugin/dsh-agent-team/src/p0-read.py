#!/usr/bin/env python3
"""Read-only fixed-source sampler. Only tracker project_lock may touch legacy locks."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import stat
import sys
from datetime import datetime, timezone

MAX_SOURCE = 4 * 1024 * 1024
MANUAL_FIELDS = ('goal','stack','architecture','development','execution','plan','knownIssues')

def now(): return datetime.now(timezone.utc).isoformat()
def digest(raw): return hashlib.sha256(raw).hexdigest()
def canonical(value):
    # Local candidate keys contain only ASCII; full canonical implementation is in store.
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
def safe(root, relative):
    path = root / relative
    if path.resolve() != path.absolute(): raise ValueError('PATH_FORBIDDEN: symlink/reparse source')
    if root not in path.resolve().parents: raise ValueError('PATH_FORBIDDEN')
    return path

def source(root, relative, optional=False):
    path = safe(root, relative)
    if optional and not path.exists(): return {'locator':relative,'text':None,'sha256':None,'hashMissingReason':'not-found'}
    if not stat.S_ISREG(path.stat().st_mode): raise ValueError('PATH_FORBIDDEN: regular file required')
    with path.open('rb') as f: raw=f.read(MAX_SOURCE+1)
    if len(raw)>MAX_SOURCE: raise ValueError('SOURCE_TOO_LARGE')
    return {'locator':relative,'text':raw.decode('utf-8'),'sha256':digest(raw),'hashMissingReason':None}

def teams_parse(text):
    teams={}; current=None
    for line in (text or '').splitlines():
        match=re.fullmatch(r'  ([A-Za-z0-9_-]+):\s*',line)
        if match: current=match[1];teams[current]={};continue
        match=re.fullmatch(r'    (name|lead_role|member_roles):\s*(.*)',line)
        if match and current:
            key,value=match.groups()
            teams[current][key]=[v.strip() for v in value.strip('[]').split(',') if v.strip()] if key=='member_roles' else value
    return teams

def load_tracker(root):
    path=safe(root,'agent_team.py')
    spec=importlib.util.spec_from_file_location('_p0_tracker',path); module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    if module.ROOT.resolve()!=root: raise ValueError('PATH_FORBIDDEN')
    try:
        from bridge import install_compat_project_lock
        install_compat_project_lock(module)
    except Exception:
        pass
    return module

def sample(root, workspace_id):
    root=Path(root).resolve(strict=True); tracker=load_tracker(root); observed=now();missions=[];errors=[]
    coverage={'projects':'configured-root-direct-children','tasks':'all-valid-rows-per-project','events':{'mode':'tail','limit':100,'returned':0,'total':None},'sessions':'not-requested'}
    extras={}
    for key,relative in [('teams','teams/teams.yaml'),('manual','.agent-team-manager/management.json')]:
        try: extras[key]=source(root,relative,True)
        except Exception as exc: errors.append({'scope':relative,'code':str(exc).split(':')[0] if ':' in str(exc) else 'SOURCE_READ_FAILED','message':str(exc)});extras[key]={'locator':relative,'sha256':None,'text':None,'hashMissingReason':'read-failed'}
    manual=None
    if extras['manual']['text'] is not None:
        try:
            management=json.loads(extras['manual']['text']);context=management.get('contexts',{}).get(workspace_id)
            # Existing manager uses workspaces[id].context (also accept contexts for fixtures).
            if context is None: context=management.get('workspaces',{}).get(workspace_id,{}).get('context')
            if context is not None: manual={k:context[k] for k in (*MANUAL_FIELDS,'source','updatedAt','decisions') if k in context}
        except Exception as exc: errors.append({'scope':'manual','code':'SOURCE_INVALID','message':str(exc)})
    projects=safe(root,'projects')
    for entry in sorted(projects.iterdir(),key=lambda p:p.name) if projects.exists() else []:
        if not entry.is_dir(): continue
        slug=entry.name
        try:
            if not re.fullmatch('[a-z0-9][a-z0-9-]{0,47}',slug): raise ValueError('Invalid slug')
            project=safe(root,'projects/'+slug)
            # Only a directory that actually holds the project manifest is a
            # legacy project. Scanning every directory under projects/ made a
            # stray directory (for example one left behind by relocating the
            # project files elsewhere, holding only a `.agent-team.lock`)
            # fail the six-file check below and report SOURCE_INVALID — an
            # error about the SCAN SCOPE, not about the p0 registry.
            #
            # A directory that is not a project is skipped silently: it is not
            # a registered mission, so it can carry no identity, and its
            # absence is not a defect of anything p0 owns.
            if not (project / 'project.json').is_file(): continue
            for filename in ['.agent-team.lock','.agent-team.lock.excl','project.json','tasks.json','goal.md','events.jsonl','decisions.json']: safe(root,'projects/'+slug+'/'+filename)
            with tracker.project_lock(project):
                sources={k:source(root,'projects/'+slug+'/'+filename) for k,filename in [('metadata','project.json'),('tasks','tasks.json'),('goal','goal.md'),('events','events.jsonl'),('decisions','decisions.json')]}
                metadata=json.loads(sources['metadata']['text']);ledger=json.loads(sources['tasks']['text']);tasks=tracker.get_tasks(project)
                if not isinstance(metadata,dict) or metadata.get('slug')!=slug or not isinstance(metadata.get('created_at'),str) or not isinstance(metadata.get('goal'),str):raise ValueError('Invalid metadata')
                events=[json.loads(line) for line in sources['events']['text'].splitlines() if line.strip()][-100:]
                if any(not isinstance(e,dict) for e in events):raise ValueError('Invalid events')
                decisions=json.loads(sources['decisions']['text'])
            goal=sources['goal']['text'];equivalent=goal.replace('\r\n','\n')=='# 项目目标\n\n'+metadata['goal'].replace('\r\n','\n')+'\n'
            env={'source':{'system':'legacy-cli','locator':'projects/'+slug,'sha256':sources['metadata']['sha256'],'hashMissingReason':None},'observedAt':observed,'coverage':{**coverage,'events':{**coverage['events'],'returned':len(events)}},'stale':False,'errors':[]}
            missions.append({'slug':slug,'missionIdentity':None,'identityStatus':'unregistered','taskIdentities':[], 'legacy':{'metadata':metadata,'tasks':tasks,'tasksDocument':ledger,'goalText':goal,'events':events,'decisions':decisions,'manualContext':manual},'sources':sources,'goalComparison':{'equivalent':equivalent,'code':None if equivalent else 'GOAL_CONFLICT','metadataHash':digest(metadata['goal'].encode('utf-8')),'bodyHash':sources['goal']['sha256']},'overview':{'completed':sum(t['status']=='completed' for t in tasks),'total':len(tasks),'percentage':sum(t['status']=='completed' for t in tasks)/len(tasks)*100 if tasks else None,'completionLabel':'历史账本通过，版本绑定未核实','nextStep':'核对数据'},**env})
        except Exception as exc: errors.append({'scope':'projects/'+slug,'code':'SOURCE_TOO_LARGE' if 'SOURCE_TOO_LARGE' in str(exc) else 'SOURCE_INVALID','message':str(exc)})
    candidate={'missions':[{'slug':m['slug'],'sourceHash':m['sources']['metadata']['sha256'],'created_at':m['legacy']['metadata']['created_at'],'taskIds':[t['id'] for t in m['legacy']['tasks']]} for m in missions]}
    return {'binding':None,'bindingCandidate':candidate,'bindingCandidateHash':digest(canonical(candidate).encode()),'missions':missions,'overview':{'completed':sum(m['overview']['completed'] for m in missions),'total':sum(m['overview']['total'] for m in missions)},'teams':{'raw':extras['teams']['text'],'parsed':teams_parse(extras['teams']['text']),'source':extras['teams']},'manual':{'context':manual,'source':extras['manual']},'source':{'system':'legacy-cli','locator':'.','sha256':None,'hashMissingReason':'multi-source-snapshot'},'observedAt':observed,'coverage':coverage,'stale':False,'partial':bool(errors),'errors':errors,'capabilities':{'contractVersion':1,'read':True,'drafts':True,'confirm':False,'execute':False,'modelActual':'unknown','confirmCapability':{'available':False,'reason':'ACTOR_AUTHORITY_UNCONNECTED'}},'identityLimitation':'相同字节离线复制或重建不可可靠自动检测；已知复制或重建必须重新绑定。'}

if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser();parser.add_argument('--root',required=True);args=parser.parse_args();request=json.load(sys.stdin)
        print(json.dumps({'ok':True,'data':sample(args.root,request['workspaceId'])},ensure_ascii=True))
    except Exception as exc: print(json.dumps({'ok':False,'error':{'code':'SOURCE_READ_FAILED','message':str(exc)}},ensure_ascii=True));sys.exit(2)
