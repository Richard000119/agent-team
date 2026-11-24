const path=require("path"),fs=require("fs"),os=require("os");
const INST=process.env.P4_INSTALLED, WORKSPACE=process.env.P4_WORKSPACE;
(async()=>{
  const tmpRoot=fs.mkdtempSync(path.join(os.tmpdir(),"p4-d1-"));
  fs.mkdirSync(path.join(tmpRoot,"projects","workbench-v10"),{recursive:true});
  fs.copyFileSync(path.join(WORKSPACE,"projects","workbench-v10","mappings.json"),path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const rel=await import("file:///"+path.resolve(INST,"src","relation-store.js").replace(/\\/g,"/"));
  const id=await import("file:///"+path.resolve(INST,"src","project-identity.js").replace(/\\/g,"/"));
  const ro=await import("file:///"+path.resolve(INST,"src","host-readonly-store.js").replace(/\\/g,"/"));
  const l=id.loadMappingDocument(path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const resolver=rel.createMappingResolver(l.mapping);
  const ms=resolver.missions();
  console.log("migrations sha256 =",l.sha256);
  console.log("missions count =",ms.length);
  const pids=[...new Set(ms.map(m=>m.projectId))];
  console.log("distinct projectIds in missions =",JSON.stringify(pids));
  console.log("all carry 55ead5e5 =",pids.every(p=>p==="55ead5e5-eccb-4f87-bae9-c2acbba63684"));
  console.log("missions[0].missionId =",ms[0].missionId,"| legacySlug =",ms[0].legacySlug);
  // now the READ-ONLY path reading the same migrated mapping
  const store=ro.createReadOnlyStore({root:tmpRoot});
  console.log("ro.relationPresent() =",store.relationPresent());
  console.log("ro.countsOrAbsent() =",JSON.stringify(store.countsOrAbsent()));
  console.log("ro.listOrAbsent('assignment',{missionId:ms[0].missionId}) =",JSON.stringify(store.listOrAbsent("assignment",{missionId:ms[0].missionId})));
  console.log("ro.missionTask via counts only (KINDS excludes mission_task)");
  try { store.list("mission_task",{missionId:ms[0].missionId}); console.log("  UNEXPECTED: mission_task listable"); }
  catch(e){ console.log("  ro.list('mission_task') ->",e.code,e.status); }
  store.close();
})().catch(e=>{console.error("ERR",e.stack||e);process.exit(1)});
