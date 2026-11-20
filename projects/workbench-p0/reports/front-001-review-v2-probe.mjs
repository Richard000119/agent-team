import {readFile} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const fixtureURL=new URL('../../../plugin/dsh-agent-team/test/fixtures/p0-contract/',import.meta.url)
const hash=b=>createHash('sha256').update(b).digest('hex').toUpperCase()
const bytes=await readFile(new URL('manifest.json',fixtureURL));assert.equal(hash(bytes),'F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57')
const manifest=JSON.parse(bytes);assert.equal(manifest.version,'p0-contract-fixtures-v2-incident-rebaseline')
async function verify(){for(const [name,row] of Object.entries(manifest.files)){const b=await readFile(new URL(name,fixtureURL));assert.equal(hash(b),row.sha256);assert.equal(b.length,row.bytes)}console.log('V2_MANIFEST_AND_FIVE_HASHES=PASS '+new Date().toISOString())}
await verify()
const testURL=new URL('../../../plugin/dsh-agent-team/test/p0-client.test.js',import.meta.url),clientURL=new URL('../../../plugin/dsh-agent-team/src/client.js',import.meta.url)
let text=(await readFile(testURL,'utf8')).split("test('React substitute: restore all fields")[0]
text=text.replace("new URL('../src/client.js', import.meta.url)",`new URL(${JSON.stringify(clientURL.href)})`)+'\nexport {harness}\n'
const {harness}=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'))
const ui=await harness()
await ui.click('建立既有Mission本地草稿');await ui.input('目标 · /mission/goal','UNSAVED-REVIEW-SENTINEL')
ui.mode('network');await ui.click('保存草稿（不执行）');const original=structuredClone(ui.calls.at(-1))
function retained(){assert.ok(ui.nodes().some(n=>n.props.value==='UNSAVED-REVIEW-SENTINEL'));assert.ok(ui.text().includes(original.requestId));assert.ok(ui.text().includes(original.draftId))}
retained();ui.mode('ok');ui.setSnapshot({missions:[]});await ui.click('刷新来源');retained();console.log('ORIGINAL_F1_SEQUENCE input/requestId/draftId RETAINED=PASS')
const select=ui.nodes().find(n=>n.props['aria-label']==='既有任务组');select.props.onChange({target:{value:'malicious-switch'}});await ui.click('结构化计划');retained()
ui.setSnapshot({binding:{workspaceKey:randomUUID()},missions:[{slug:'fixture',identityStatus:'registered',missionIdentity:{missionId:original.missionIdentity.missionId,generation:randomUUID()}}]});await ui.activate(false);await ui.activate(true);retained()
await ui.click('查询原请求');let q=ui.calls.at(-1);for(const k of ['contractVersion','workspaceId','workspaceKey','missionIdentity','requestId'])assert.deepEqual(q[k],original[k])
ui.mode('conflict');await ui.click('同ID原载荷重试');assert.deepEqual(ui.calls.at(-1),original);retained()
ui.mode('ok');await ui.click('同ID原载荷重试');assert.deepEqual(ui.calls.at(-1),original);assert.equal(ui.controls(),0)
console.log('UNKNOWN_SCOPE_QUERY_RETRY_409_HANDLE_SELECTION_GUARD=PASS controls=0')
const dirty=await harness();await dirty.input('恢复草稿UUID',randomUUID());await dirty.click('读取持久草稿');const env=structuredClone(dirty.server());await dirty.click('①目标与范围');await dirty.input('目标 · /mission/goal','DIRTY-ENV-REVIEW')
dirty.mode('hold-read');await dirty.startRefresh();await dirty.activate(false);await dirty.activate(true);dirty.setSnapshot({missions:[]});await dirty.releaseRead();assert.ok(dirty.nodes().some(n=>n.props.value==='DIRTY-ENV-REVIEW'));assert.ok(dirty.text().includes(env.draftId));dirty.mode('ok');await dirty.click('刷新来源');assert.ok(dirty.nodes().some(n=>n.props.value==='DIRTY-ENV-REVIEW'));assert.ok(dirty.text().includes('revision='+env.revision));assert.equal(dirty.controls(),0)
console.log('DIRTY_ENVELOPE_LATE_READ_ACTIVATION_MISSING=PASS controls=0')
await verify()
