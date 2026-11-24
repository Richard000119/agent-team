const path=require("path"),fs=require("fs"),os=require("os");
(async()=>{
  const rs=await import("file:///"+path.resolve(process.env.P4_INSTALLED,"src","relation-store.js").replace(/\\/g,"/"));
  const pi=await import("file:///"+path.resolve(process.env.P4_INSTALLED,"src","project-identity.js").replace(/\\/g,"/"));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"p4-fx2-"));
  fs.mkdirSync(path.join(tmp,"projects","workbench-v10"),{recursive:true});
  fs.copyFileSync(path.join(process.env.P4_WORKSPACE,"projects","workbench-v10","mappings.json"),path.join(tmp,"projects","workbench-v10","mappings.json"));
  const loaded=pi.loadMappingDocument(path.join(tmp,"projects","workbench-v10","mappings.json"));
  const resolver=rs.createMappingResolver(loaded.mapping);
  const store=rs.createRelationStore({root:tmp,resolver});
  const db=store.dbPath;
  console.log("after create: exists="+fs.existsSync(db)+" size="+(fs.existsSync(db)?fs.statSync(db).size:-1));
  try { store.counts(); } catch(e){ console.log("counts threw "+e.code); }
  console.log("after counts: exists="+fs.existsSync(db)+" size="+(fs.existsSync(db)?fs.statSync(db).size:-1));
  store.close();
  console.log("after close : exists="+fs.existsSync(db)+" size="+(fs.existsSync(db)?fs.statSync(db).size:-1));
  console.log("sha256="+require("crypto").createHash("sha256").update(fs.readFileSync(db)).digest("hex"));
})().catch(e=>{console.error("ERR",e.stack||e);process.exit(1)});
