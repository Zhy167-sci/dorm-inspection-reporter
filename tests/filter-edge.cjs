// 新功能在离线 Edge 中用虚构数据验收。不会访问用户日常浏览器的存储。
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const X = require('../vendor/xlsx.full.min.js');
const {examples,names} = require('../examples/make-demo.cjs');
const fixtures = examples();
function file(name,buffer) {
  return {name,buffer,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}
function full(week,scores,old=false) {
  const book=X.utils.book_new();
  const headers=old?['楼栋','寝室号','个人均分','寝室得分']:['楼栋','寝室号','检查日期','总分'];
  const rows=scores.map((s,i)=>['A01','101',old?80:'2026-10-'+(20+i),s]);
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['查寝全表'+week],headers,...rows]),'查寝全表');
  return file('查寝全表'+week+'.xlsx',Buffer.from(X.write(book,{type:'array',bookType:'xlsx'})));
}
async function run() {
  const browser=await chromium.launch({channel:'msedge'});
  try {
    const ctx=await browser.newContext({offline:true,viewport:{width:1280,height:850}});
    const p=await ctx.newPage();
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(5000);
    const $=s=>p.locator(s);
    const go=v=>$('[data-tab='+v+']').click();
    const rows=() => $('#filter-body tr').allTextContents();
    const values=() => $('#filter-body td').allTextContents();
    async function exportFile(id) {
      const [d]=await Promise.all([p.waitForEvent('download'),$(id).click()]);
      const buffer=fs.readFileSync(await d.path());
      const book=X.read(buffer);
      return {data:file(d.suggestedFilename(),buffer),body:X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1}).slice(2)};
    }
    async function upload(files) {
      await $('#open-import').click();
      await $('#import-files').setInputFiles(files);
      await $('#import-info:not(:empty)').waitFor();
      await p.waitForFunction(()=> !document.getElementById('import-info').textContent.includes('正在读取'));
    }
    await p.goto(pathToFileURL(path.resolve(__dirname,'../dist/dorm-inspection-reporter.html')).href);
    await go('weekly');
    assert(await $('#empty-archive').isVisible());
    await go('work');
    await $('#scope-files').setInputFiles(file(names.roster,fixtures.get(names.roster)));
    await $('#scope-term').fill('测试秋');
    await $('#save-scope').click();
    await $('#week-files').setInputFiles(file(names.week7,fixtures.get(names.week7)));
    await $('#inspect-week').click();
    assert.equal((await rows()).length,2);
    assert.deepEqual(await $('#filter-metrics dd').allTextContents(),['3 间','2 间','2 间','100.00%','1 间']);
    await $('#limit').fill('76');
    assert.equal((await rows()).length,1);
    await $('#limit').fill('76.1');
    assert.equal((await rows()).length,2);
    const filtered = await exportFile('#export-filter');
    assert.deepEqual(filtered.body.map(r=>r[3]),[70,76]);
    await $('#filter-building').selectOption('B1');
    assert.equal((await values())[0],'B1-101');
    await $('#clear-filter').click();
    await go('work');
    const original=await exportFile('#generate');
    assert.deepEqual(original.body.map(r=>r.at(-1)),[70,88.5,'未查到',76]);
    await go('history');
    await upload([original.data]);
    assert.match(await $('#import-info').innerText(),/跳过 1/);
    await $('#cancel-import').click();
    const eight=full('第8周',[0,84.99,85,'未查到']);
    await upload([eight,eight,full('第10周',[95],true)]);
    await $('#commit-import').click();
    assert.match(await $('#coverage').innerText(),/第 1–6、9 周/);
    assert.match(await $('#coverage').innerText(),/旧版/);
    await $('#min-times').fill('3');
    assert.deepEqual(await values(),['A1-101','6','3','2','50.00%','70.58','0']);
    await $('.room-link').first().click();
    assert.equal((await rows()).length,7);
    assert.equal(await $('#plot g').count(),6);
    assert.deepEqual(await $('#filter-metrics dd').allTextContents(),['6 条','3 次','2 周','50.00%','70.58 / 0']);
    if(process.env.CHECK_SHOTS) await p.screenshot({path:'dist/check.png',fullPage:true});
    await $('#limit').fill('85.1');
    assert.equal((await $('#filter-metrics dd').allTextContents())[1],'4 次');
    await p.reload();
    await go('history');
    assert.equal(await $('#limit').inputValue(),'85.1');
    await $('#from-week').fill('8');
    await $('#to-week').fill('8');
    assert.deepEqual((await values()).slice(0,4),['A1-101','3','3','1']);
    await $('.room-link').first().click();
    assert.equal((await rows()).length,4);
    await go('history');
    await upload([full('第8周',[95])]);
    assert(await $('#commit-import').isDisabled());
    await $('#allow-overwrite').check();
    await $('#commit-import').click();
    assert.equal((await values())[1],'4'); // 第7周两条，第8周和第10周各一条
    assert.equal((await values())[2],'1');
    await upload([full('第11周',[80]),full('第11周',[81])]);
    assert(await $('#commit-import').isDisabled());
    await $('#cancel-import').click();
    await upload([full('第12周',['??'])]);
    assert(await $('#commit-import').isDisabled());
    await $('#cancel-import').click();
    await upload([full('',[0])]);
    await $('#import-term').fill('另一学期');
    await $('#import-list input').fill('1');
    await $('#commit-import').click();
    assert.equal((await values())[1],'1');
    await go('weekly');
    assert.equal((await values())[3],'0');
    await $('#filter-term').selectOption('测试秋');
    await $('#filter-week').selectOption('7');
    await $('#filter-room').fill('Ａ１－１０１');
    assert.equal((await rows()).length,1);
    await p.setViewportSize({width:375,height:820});
    for(const tab of ['weekly','history','detail','work']){
      await go(tab);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),tab+' 页面超宽');
    }
    assert.deepEqual(errors,[]);
    console.log('Passed offline filtering, live preview, workbook round trip, storage, threshold, term, gap, repeat, correction, chart and mobile checks.');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
