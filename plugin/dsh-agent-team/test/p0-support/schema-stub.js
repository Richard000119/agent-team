// Test-only dependency surface. Does not emulate real Schemastery validation.
const node={required(){return this}}
export default {string:()=>node,object:()=>node}
