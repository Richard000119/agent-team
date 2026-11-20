// QA-only Schemastery replacement. Implements exactly the surface src/index.js touches.
function schema(extra = {}) {
  return {
    required() { return schema({...extra}) },
    default(v) { return schema({...extra, defaultValue: v}) },
    optional() { return schema(extra) },
    ...extra
  }
}
const factory = () => schema()
const Schema = new Proxy({}, {
  get(_t, key) {
    if (['object', 'string', 'boolean', 'array', 'number', 'dict', 'any'].includes(key)) return (...args) => schema({args})
    if (key === 'default') return v => schema({defaultValue: v})
    throw new Error('qa schema stub: unsupported member ' + String(key))
  }
})
export default Schema