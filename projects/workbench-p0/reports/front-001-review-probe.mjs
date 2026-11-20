import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const testURL=new URL('../../../plugin/dsh-agent-team/test/p0-client.test.js',import.meta.url)
const clientURL=new URL('../../../plugin/dsh-agent-team/src/client.js',import.meta.url)
let harnessSource=(await readFile(testURL,'utf8')).split("test('React substitute: restore all fields")[0]
harnessSource=harnessSource.replace("new URL('../src/client.js', import.meta.url)",`new URL(${JSON.stringify(clientURL.href)})`)
harnessSource=harnessSource.replace('return { click, input, text:', 'return { setSnapshot: value => Object.assign(snapshot,value), click, input, text:')
harnessSource+='\nexport {harness}\n'
const {harness}=await import('data:text/javascript;base64,'+Buffer.from(harnessSource).toString('base64'))
const ui=await harness()
await ui.click('建立既有Mission本地草稿')
await ui.input('目标 · /mission/goal','UNSAVED-REVIEW-SENTINEL')
ui.mode('network'); await ui.click('保存草稿（不执行）')
assert.ok(ui.text().includes('请求结果未知'))
assert.ok(ui.nodes().some(n=>n.props.value==='UNSAVED-REVIEW-SENTINEL'))
const original=ui.calls.at(-1)
console.log('PRE_REFRESH unknown requestId='+original.requestId+' localInput=present')
ui.mode('ok'); ui.setSnapshot({missions:[]})
await ui.click('刷新来源')
const lostInput=!ui.nodes().some(n=>n.props.value==='UNSAVED-REVIEW-SENTINEL')
const lostPending=!ui.text().includes(original.requestId)
console.log('POST_REFRESH mission disappeared localInputLost='+lostInput+' pendingRequestIdLost='+lostPending)
assert.equal(lostInput,true); assert.equal(lostPending,true)
console.log('REPRODUCED F1: refresh silently drops unresolved request and unsaved payload; controls='+ui.controls())
