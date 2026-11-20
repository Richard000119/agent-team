// Reviewer-only test stub for the missing optional peer '@deepseek-ai/schemastery'.
// Scope is exactly that one specifier; the workspace candidate src/index.js is not replaced.
const chain = () => {
  const f = (..._args) => chain()
  f.required = () => f
  f.default = () => f
  f.description = () => f
  f.example = () => f
  f.role = () => f
  return f
}
const Schema = {
  string: chain,
  number: chain,
  boolean: chain,
  array: (..._a) => chain(),
  object: (..._a) => chain(),
  dict: (..._a) => chain(),
  union: (..._a) => chain(),
  intersection: (..._a) => chain(),
  any: chain
}
export default Schema