const { chromium } = require('./.tools/node_modules/playwright');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1050},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const root=pathToFileURL(path.join(__dirname,'index.html')).href;
const names=['overview','decisions','portfolio','execution','history','project','prepare','dispatch','collaboration'];
let report=[];
for(let i=0;i<names.length;i++){
await page.goto(root+'#'+names[i]);await page.evaluate(()=>document.fonts.ready);
await page.screenshot({path:path.join(__dirname,'screens',`${String(i+1).padStart(2,'0')}-${names[i]}.png`),fullPage:true});
report.push({page:names[i],width:await page.evaluate(()=>document.documentElement.scrollWidth),viewport:1440});
}
await page.goto(root+'#project');await page.getByRole('button',{name:'查看任务 QA-008'}).click();await page.screenshot({path:path.join(__dirname,'screens','10-task-acceptance.png'),fullPage:true});
await page.keyboard.press('Escape');
await page.goto(root+'#collaboration');await page.getByRole('button',{name:'核对并发送'}).click();await page.screenshot({path:path.join(__dirname,'screens','11-send-confirmation.png'),fullPage:true});
await page.getByRole('button',{name:'确认人工代发（演示）'}).click();if(!await page.locator('#toast').innerText().then(t=>t.includes('未向 DSH 发送')))throw Error('send simulation failed');
await page.getByRole('button',{name:'管理会话与绑定'}).click();await page.locator('[data-action=verify-binding]').click();await page.locator('#bind-ack').check();await page.getByRole('button',{name:'保存角色绑定（演示）'}).click();
await page.goto(root+'#overview');await page.getByRole('textbox',{name:'搜索项目或工作区'}).fill('知识库');if(await page.locator('tbody tr:visible').count()!==1)throw Error('search failed');
await page.goto(root+'#decisions');await page.locator('.listitem').nth(2).click();if(!await page.locator('#decision-detail').innerText().then(s=>s.includes('接口兼容')))throw Error('decision selection failed');
await page.getByRole('button',{name:'数据异常 0'}).click();if(!await page.locator('#issue-list').innerText().then(s=>s.includes('没有数据异常事项')))throw Error('empty state failed');
await page.goto(root+'#prepare');for(let i=0;i<3;i++)await page.getByRole('button',{name:'下一步',exact:true}).click();if(!await page.locator('#step-content').innerText().then(s=>s.includes('保存本地计划')))throw Error('stepper failed');
await page.setViewportSize({width:390,height:844});await page.goto(root+'#overview');await page.screenshot({path:path.join(__dirname,'screens','12-mobile-overview.png'),fullPage:true});
report.push({page:'mobile-overview',width:await page.evaluate(()=>document.documentElement.scrollWidth),viewport:390});
fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify({resolution:'1440 × 1050',errors,checks:['9 pages rendered','task drawer','message confirmation and local simulation','binding confirmation','project search','decision selection','empty state','four-step plan','mobile layout'],layouts:report},null,2));
if(errors.length)throw Error(errors.join('\n'));
await browser.close();console.log('Rendered 12 screens; interaction checks passed.');
})().catch(e=>{console.error(e);process.exit(1)});
