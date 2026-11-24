const path=require("path"),fs=require("fs"),os=require("os");
(async()=>{
  const tmpRoot=fs.mkdtempSync(path.join(os.tmpdir(),"p4-dbg-"));
  fs.mkdirSync(path.join(tmpRoot,"projects","workbench-v10"),{recursive:true});
  fs.copyFileSync(path.join(process.env.P4_WORKSPACE,"projects","workbench-v10","mappings.json"),path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const mod=await import("file:///"+path.resolve(process.env.P4_INSTALLED,"src","index.js").replace(/\\/g,"/"));
  const routes=[];
  const ctx={workspaceRegistry:{list:()=>[{id:"ws",title:"t",path:tmpRoot}],get:(id)=>id==="ws"?{id:"ws",title:"t",path:tmpRoot}:undefined},
    sessions:{get:()=>undefined},sessionPersistence:{stat:async()=>undefined},
    subagents:{listDescendants:async()=>[],prompt:async()=>({}),interruptByParent:()=>{}},
    connection:{fetch:{register:(r)=>routes.push(r)}},effect:()=>{},logger:{warn:()=>{}}};
  mod.apply(ctx,{workspaceRoot:tmpRoot,python:"python"});
  const team=routes.find(r=>r.path==="/api/agent-team");
  const req=new Request("http://127.0.0.1/api/agent-team",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"relation-read",workspaceId:"ws",missionId:"3c1ceafe-bca1-5dda-8990-48cfccdce176"})});
  const res=await team.fetch(req);
  console.log("status",res.status);
  console.log("body",JSON.stringify(await res.json(),null,1));
})().catch(e=>{console.error("ERR",e.stack||e);process.exit(1)});
