import { realpath } from 'node:fs/promises'
import { runP0Python } from './p0-store.js'
const cache=new Map()
export async function readP0Sources({root,python,workspaceId}) {
  root=await realpath(root)
  const key=JSON.stringify([root,workspaceId]);const response=await runP0Python({root,python,script:'./p0-read.py',input:{workspaceId}})
  if(response.ok) {cache.set(key,{snapshot:structuredClone(response.data),at:Date.now()});return response.data}
  const old=cache.get(key)
  if(old) {const value=structuredClone(old.snapshot);value.stale=true;value.partial=true;value.errors.push({scope:'.',code:response.error?.code??'SOURCE_READ_FAILED',message:'读取失败，保留上次成功采样'});return value}
  return {binding:null,bindingCandidate:null,bindingCandidateHash:null,missions:[],data:null,partial:true,stale:true,source:{system:'legacy-cli',locator:'.',sha256:null,hashMissingReason:'read-failed'},observedAt:null,coverage:{projects:'configured-root-direct-children',tasks:'all-valid-rows-per-project',events:{mode:'tail',limit:100,returned:0,total:null},sessions:'not-requested'},errors:[{scope:'.',code:response.error?.code??'SOURCE_READ_FAILED',message:'来源无法读取'}]}
}
export function cachedP0Sources({root,workspaceId}) {
  const item=cache.get(JSON.stringify([root,workspaceId]));if(!item)return null
  const value=structuredClone(item.snapshot);if(Date.now()-item.at>=60000)value.stale=true;return value
}
