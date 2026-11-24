const path=require("path"),fs=require("fs"),os=require("os");
const INST=process.env.P4_INSTALLED, WORKSPACE=process.env.P4_WORKSPACE;
(async()=>{
  const pi=await import("file:///"+path.resolve(INST,"src","project-identity.js").replace(/\\/g,"/"));
  const real=path.join(WORKSPACE,"projects","workbench-v10","mappings.json");
  const l=pi.loadMappingDocument(real);
  console.log("REAL  exists=",l.exists,"corrupt=",JSON.stringify(l.corrupt),"sha=",l.sha256);
  console.log("REAL  schemaVersion=",l.mapping&&l.mapping.schemaVersion);
  // now the TEMP copy
  const tmpRoot=fs.mkdtempSync(path.join(os.tmpdir(),"p4-mv-"));
  fs.mkdirSync(path.join(tmpRoot,"projects","workbench-v10"),{recursive:true});
  fs.copyFileSync(real,path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  const l2=pi.loadMappingDocument(path.join(tmpRoot,"projects","workbench-v10","mappings.json"));
  console.log("TEMP  exists=",l2.exists,"corrupt=",JSON.stringify(l2.corrupt),"sha=",l2.sha256);
  console.log("TEMP  schemaVersion=",l2.mapping&&l2.mapping.schemaVersion);
  // raw read of both
  const rawReal=fs.readFileSync(real,"utf8");
  const rawTemp=fs.readFileSync(path.join(tmpRoot,"projects","workbench-v10","mappings.json"),"utf8");
  console.log("raw real len=",rawReal.length,"sha=",require("crypto").createHash("sha256").update(rawReal).digest("hex").slice(0,16));
  console.log("raw temp len=",rawTemp.length,"sha=",require("crypto").createHash("sha256").update(rawTemp).digest("hex").slice(0,16));
  console.log("identical=",rawReal===rawTemp);
})().catch(e=>{console.error("ERR",e.stack||e);process.exit(1)});
