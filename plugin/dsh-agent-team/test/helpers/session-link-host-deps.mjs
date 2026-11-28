// Only ancillary dependencies of the pinned defineTool compiler.
// These are test-only; production never substitutes its tool helper.
export class HarnessError extends Error {
  constructor(code,message){super(message??code);this.code=code}
}
export function assertNever(value){throw Error(`Unexpected value: ${value}`)}
export function isJsonValue(value){
  if(value===null || ['string','boolean'].includes(typeof value))return true
  if(typeof value==='number')return Number.isFinite(value)
  if(Array.isArray(value))return value.every(isJsonValue)
  return !!value && typeof value==='object' && Object.values(value).every(isJsonValue)
}

export function snapshotJsonValue(value){
  if(!isJsonValue(value))throw Error("Expected JSON-compatible tool parameters")
  return structuredClone(value)
}
