const fs=require('node:fs'),path=require('node:path');
const root=__dirname;
let js=fs.readFileSync(path.join(root,'prototype.js'),'utf8');
js=js.replace("['03','待决策 / 验收','含阻塞事项']","['02','待决策 / 验收','另有 1 项阻塞']");
js=js.replace("title:'检索接口回归结果待验收',project:'知识库助手'","title:'客户标签回归结果待验收',project:'客户服务平台'");
js=js.replace("title:'接口兼容方案需要决定',project:'客户服务平台'","title:'接口兼容方案需要决定',project:'知识库助手'");
js=js.replace("['交付健康','待验收','amber','check']","['交付健康','存在异常','amber','check']");
fs.writeFileSync(path.join(root,'prototype.js'),js);
let css=fs.readFileSync(path.join(root,'prototype.css'),'utf8');
css+='\n/* Stable brand proportions and legible secondary labels. */\n.brandmark{flex-shrink:0}.brand small{white-space:nowrap;font-size:9px;letter-spacing:.7px}.brand strong{font-size:16px}\n';
fs.writeFileSync(path.join(root,'prototype.css'),css);
const boardPath=path.resolve(root,'../../.Codex/tasks/board.json');
const board=JSON.parse(fs.readFileSync(boardPath,'utf8').replace(/^\uFEFF/,''));
const now=new Date().toISOString();
if(!board.tasks.some(t=>t.id==='UI-DESIGN-001')){
board.tasks.push({id:'UI-DESIGN-001',title:'DSH 工作台 UX/UI 高保真原型与实现交接',type:'docs',state:'Reviewing',input:{title:'根据现有工作台理念和功能设计页面',acceptance:'高保真页面图、可点击原型、功能与状态语义一致、提供其他会话可用的实现交接',context:'基于当前工作区源码和产品文档；不修改部署应用'},next_agent:'code-reviewer',auto_trigger:true,branch:null,commit_hash:null,artifact_path:'output/workbench-design/',comments:[{at:now,author:'architect',body:'产品结构与交互语义已梳理，产物 UX-brief.md。'},{at:now,author:'codex-orchestrator',body:'九个主页面、任务验收和发送确认及移动稿已完成，正在独立设计审查；运行交互导出检查。'}],updated_at:now});
board.updated_at=now;fs.writeFileSync(boardPath,JSON.stringify(board,null,2)+'\n');
}
console.log('Design semantics aligned; new design-only board task recorded.');
