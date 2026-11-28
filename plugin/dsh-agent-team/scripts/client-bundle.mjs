import {readFileSync} from 'node:fs'
const root = new URL('../', import.meta.url)
function replaceOnce(source,pattern,replacement,label){
  const matches=source.match(new RegExp(pattern.source,'gm'))
  if(matches?.length!==1)throw new Error(`Expected exactly one ${label}`)
  return source.replace(pattern,replacement)
}
export function readClientSource() {
  let draft=readFileSync(new URL('src/draft-editor.js',root),'utf8')
  for(const name of ['draftFieldDiff','draftFieldProjection','draftContextOptions','recordDraftOperation','createDraftWorkbench'])draft=replaceOnce(draft,new RegExp('^export function '+name+'\\b','m'),'function '+name,name+' export')
  let state = readFileSync(new URL('src/draft-editor-state.js',root),'utf8')
  state=replaceOnce(state,/^export function createDraftEditor\b/m,'function createDraftEditor','createDraftEditor export')
  state=replaceOnce(state,/^export function reduceDraftEditor\b/m,'function reduceDraftEditor','reduceDraftEditor export')
  let role = readFileSync(new URL('src/role-binding-form.js',root),'utf8')
  for (const [name,replacement] of [
    ['roleBindingPreview','function roleBindingPreview'],
    ['rootOperationUncertain','function rootOperationUncertain'],
    ['roleCandidatePending','function roleCandidatePending'],
    ['bindingReceiptMatches','function bindingReceiptMatches'],
    ['renderRoleBindingForm','function renderRoleBindingForm'],
    ['missingOperationRecord','function missingOperationRecord'],
  ]) role=replaceOnce(role,new RegExp('^export function '+name+'\\b','m'),replacement,name+' export')
  let picker = readFileSync(new URL('src/session-picker.js',root),'utf8')
  for(const name of ['sessionPickerErrorText','sessionPickerReason','sessionPickerData','renderSessionPicker'])
    picker=replaceOnce(picker,new RegExp('^export function '+name+'\\b','m'),'function '+name,name+' export')
  let dispatch = readFileSync(new URL('src/dispatch-form.js',root),'utf8')
  dispatch=replaceOnce(dispatch,/^export async function dispatchTextHash\b/m,'async function dispatchTextHash','dispatchTextHash export')
  for(const name of ['dispatchTaskOptions','dispatchBusinessReview','dispatchDimensions','createDispatchWorkbench'])
    dispatch=replaceOnce(dispatch,new RegExp('^export function '+name+'\\b','m'),'function '+name,name+' export')
  let org=readFileSync(new URL('src/org-binding-form.js',root),'utf8')
  for(const name of ['workbenchApiError','orgBindingPreview','createOrgBindingWorkbench'])
    org=replaceOnce(org,new RegExp('^export function '+name+'\\b','m'),'function '+name,name+' export')
  const topology=replaceOnce(readFileSync(new URL('src/member-topology.js',root),'utf8'),/^export function buildMemberTopology\b/m,'function buildMemberTopology','member topology export')
  let client=replaceOnce(readFileSync(new URL('src/client.js',root),'utf8'),/^import \{ createDraftEditor, reduceDraftEditor \} from '\.\/draft-editor-state\.js'\r?\n/m,'','draft editor import')
  client=replaceOnce(client,/^import \{ buildMemberTopology \} from '\.\/member-topology\.js'\r?\n/m,'','member topology import')
  client=replaceOnce(client,/^import \{ roleBindingPreview, rootOperationUncertain, roleCandidatePending, bindingReceiptMatches, renderRoleBindingForm, missingOperationRecord \} from '\.\/role-binding-form\.js'\r?\n/m,'','role binding import')
  client=replaceOnce(client,/^import \{ sessionPickerReason, sessionPickerErrorText, renderSessionPicker \} from '\.\/session-picker\.js'\r?\n/m,'','session picker import')
  client=replaceOnce(client,/^import \{ createDispatchWorkbench \} from '\.\/dispatch-form\.js'\r?\n/m,'','dispatch form import')
  client=replaceOnce(client,/^import \{ createOrgBindingWorkbench, workbenchApiError \} from '\.\/org-binding-form\.js'\r?\n/m,'','org binding form import')
  client=replaceOnce(client,/^import \{ createDraftWorkbench, recordDraftOperation \} from '\.\/draft-editor\.js'\r?\n/m,'','draft workbench import')
  if (/^\s*(?:import|export)\s/m.test(state) || /^\s*import\s/m.test(client) || /^\s*export\s(?!function buildClient\b)/m.test(client)) throw new Error('Unsupported client dependency')
  if((client.match(/^export function buildClient\b/gm)||[]).length!==1)throw new Error('Missing client factory')
  if (/^\s*(?:import|export)\s/m.test(role)) throw new Error('Unsupported role binding dependency')
  if (/^\s*(?:import|export)\s/m.test(picker)) throw new Error('Unsupported session picker dependency')
  if (/^\s*(?:import|export)\s/m.test(dispatch)) throw new Error('Unsupported dispatch form dependency')
  if (/^\s*(?:import|export)\s/m.test(org)) throw new Error('Unsupported org binding dependency')
  if (/^\s*(?:import|export)\s/m.test(draft)) throw new Error('Unsupported draft editor dependency')
  if (/^\s*(?:import|export)\s/m.test(topology)) throw new Error('Unsupported member topology dependency')
  return state+'\n'+draft+'\n'+role+'\n'+picker+'\n'+dispatch+'\n'+org+'\n'+topology+'\n'+client
}
export function clientBundle() {
  return `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${readClientSource().replace('export function buildClient','function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
}
