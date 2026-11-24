const path=require("path"),fs=require("fs"),os=require("os");
const INST=process.env.P4_INSTALLED;
(async()=>{
  const tmpRoot=fs.mkdtempSync(path.join(os.tmpdir(),"p4-ls-"));
  fs.mkdirSync(path.join(tmpRoot,"projects","workbench-v10"),{recursive:true});
  fs.copyFileSync(path.join(process.env.P4_WORKSPACE,"projects","workbench-v10","mappings.json"),path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const rel=await import("file:///"+path.resolve(INST,"src","relation-store.js").replace(/\\/g,"/"));
  const id=await import("file:///"+path.resolve(INST,"src","project-identity.js").replace(/\\/g,"/"));
  const ls=await import("file:///"+path.resolve(INST,"src","loop-store.js").replace(/\\/g,"/"));
  const l=id.loadMappingDocument(path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const resolver=rel.createMappingResolver(l.mapping);
  const seed=rel.createRelationStore({root:tmpRoot,resolver});
  const loop=ls.createLoopStore({root:tmpRoot,resolver});
  console.log("loop.dbPath =",loop.dbPath);
  console.log("loop.relationDbPath =",loop.relationDbPath);
  loop.close(); seed.close();
  const d=path.join(tmpRoot,"projects","workbench-v10","data");
  console.log("data files =",JSON.stringify(fs.readdirSync(d)));
})().catch(e=>{console.error("ERR",e.stack||e);process.exit(1)});
