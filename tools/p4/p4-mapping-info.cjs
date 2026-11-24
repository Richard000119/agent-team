const fs=require("fs");
const p="projects/workbench-v10/mappings.json";
const m=JSON.parse(fs.readFileSync(p,"utf8"));
console.log("schemaVersion =", m.schemaVersion);
console.log("top keys =", Object.keys(m).join(","));
console.log("mappingId =", m.mappingId);
