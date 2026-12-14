'use strict';

// Optional desktop UI regression. Requires playwright-core and Microsoft Edge.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const X = require('../vendor/xlsx.full.min.js');
const { examples, names } = require('../examples/make-demo.cjs');

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1093, height: 614 }, deviceScaleFactor: 1.25 });
    await context.setOffline(true);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const $ = selector => page.locator(selector);
    const files = examples();
    const upload = (selector, name, data = files.get(name)) => $(selector).setInputFiles({
      name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: data
    });
    async function dropFile(zone, name) {
      const transfer = await page.evaluateHandle(({ name, bytes }) => {
        const data = new DataTransfer();
        data.items.add(new File([Uint8Array.from(bytes)], name, {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }));
        return data;
      }, { name, bytes: [...files.get(name)] });
      try {
        for (const event of ['dragenter', 'dragover', 'drop']) {
          await $(zone).dispatchEvent(event, { dataTransfer: transfer });
        }
      } finally {
        await transfer.dispose();
      }
    }
    async function expectText(selector, substring) {
      await $(selector).filter({ hasText: substring }).waitFor({state: 'visible'});
    }
    async function checkSidebar(rooms, week, startWeek, rows) {
      assert.equal(await $('#side-rooms').innerText(), rooms + ' 间');
      await expectText('#side-week', '第' + week + '周');
      await expectText('#side-scope', '第' + startWeek + '周起');
      assert.equal(await $('#side-rows').innerText(), rows + ' 行');
    }
    async function checkDownload(week, scores) {
      const [download] = await Promise.all([page.waitForEvent('download'), $('#generate').click()]);
      assert.equal(download.suggestedFilename(), '查寝全表_第' + week + '周.xlsx');
      const book = X.read(await fs.readFile(await download.path()));
      assert.deepEqual(book.SheetNames, ['查寝全表']);
      const rows = X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {header: 1}).slice(2);
      assert.deepEqual(rows.map(row => row[10]), scores);
      return rows;
    }
    await page.goto(pathToFileURL(path.resolve(__dirname, '../dist/dorm-inspection-reporter.html')).href);
    assert.equal(await $('#scope-panel').evaluate(el => el.open), true);
    assert.equal(await $('#generate').isVisible(), true);
    assert.equal(await $('#generate').isDisabled(), true, '首次打开页右栏不能导出');
    await dropFile('#scope-dropzone', names.roster);
    await $('#scope-preview').waitFor();
    await $('#cancel-scope').click();
    assert.equal(await $('#generate').isDisabled(), true, '取消首次范围草稿后仍没有可导出的周报');
    assert.equal(await $('#side-rows').innerText(), '—');
    await $('#scope-mode').selectOption('report');
    await upload('#scope-files', names.roster);
    await expectText('#scope-status', '未能读取');
    await $('#scope-mode').selectOption('roster');
    await $('#scope-preview').waitFor();
    await $('#scope-term').fill('演示学期');
    await $('#save-scope').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#week-files').disabled);
    await dropFile('#week-dropzone', names.week7);
    assert.equal(await $('#week-files').evaluate(el => el.files[0]?.name), names.week7);
    await expectText('#result-summary', '第1周起');
    assert.equal(await $('#row-count').innerText(), '4');
    await checkSidebar(3, 7, 1, 4);
    await $('#preview-details summary').focus();
    await page.keyboard.press('Enter');
    await $('#preview-building').selectOption('A1');
    await $('#preview-room').fill('１０１');
    assert.equal(await $('#preview-rows tr').count(), 2);
    assert.match(await $('#preview-rows').innerText(), /混寝室友 85/);
    await $('#preview-room').fill('909');
    await expectText('#preview-count', '没有匹配');
    const oldRows = await checkDownload(7, [70, 88.5, '未查到', 76]);
    await expectText('#recent-exports li', '演示学期 · 第7周');
    const recentDownload = await $('#recent-exports').innerText();
    assert.match(recentDownload, /已发起下载/);
    assert.doesNotMatch(recentDownload, /已保存|已写入|已落盘|保存成功|下载完成|下载成功/);
    assert.deepEqual(oldRows.slice(0, 2).map(row => row[3]), ['2026-10-12', '2026-10-15']);

    await upload('#week-files', names.week8);
    await expectText('#result-summary', '报表第8周');
    await $('#scope-toggle').click();
    await upload('#scope-files', names.nextRoster);
    await $('#scope-start').fill('8');
    await expectText('#range-changes', 'C1－201');
    assert.equal(await $('#generate').isDisabled(), true, '范围草稿未确认时不能导出旧预览');
    await $('#cancel-scope').click();
    await expectText('#result-summary', '第1周起');
    assert.equal(await $('#week-files').evaluate(el => el.files[0].name), names.week8);
    await $('#scope-toggle').click();
    await upload('#scope-files', names.nextRoster);
    await $('#scope-start').fill('8');
    await $('#save-scope').click();
    await expectText('#result-summary', '采用第8周起');
    assert.equal(await $('#row-count').innerText(), '3');
    await checkSidebar(3, 8, 8, 3);
    assert.equal(await $('#missing-details').evaluate(el => el.open), false);
    const partial = $('#issues li').filter({hasText: '2床得分'});
    await partial.locator('input[type=text]').fill('已向楼栋核实');
    await partial.locator('input[type=checkbox]').check();
    await expectText('#review-caption', '已全部知悉');
    const currentRows = await checkDownload(8, [90, '未查到', 0]);
    assert.equal(currentRows[0][7], '混寝室友 未查到');
    assert.deepEqual(currentRows.map(row => row[1]), ['A1', 'B1', 'C1']);
    await upload('#week-files', names.week7);
    await expectText('#result-summary', '采用第1周起');
    await checkSidebar(3, 7, 1, 4);
    assert.deepEqual(await checkDownload(7, [70, 88.5, '未查到', 76]), oldRows);

    for (const width of [1366, 1093, 390]) {
      await page.setViewportSize({width, height: 768});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Page overflows horizontally at viewport width ' + width);
    }
    await upload('#week-files', names.roster);
    await expectText('#week-status', '未能读取');
    assert.equal(await $('#generate').isDisabled(), true, '失败的周表导入不能继续导出旧周次');
    assert.equal(await $('#side-rows').innerText(), '—');
    await page.reload();
    await upload('#week-files', names.week8);
    await expectText('#result-summary', '采用第8周起');
    await $('#review-details summary').click();
    assert.equal(await partial.locator('input[type=text]').inputValue(), '已向楼栋核实');
    assert.ok(await partial.locator('input[type=checkbox]').isChecked());

    function workbook(rows) {
      const book = X.utils.book_new();
      X.utils.book_append_sheet(book, X.utils.aoa_to_sheet(rows), '明细');
      return Buffer.from(X.write(book, {type: 'array', bookType: 'xlsx'}));
    }
    const rooms = Array.from({length: 55}, (_, i) => ['C1', String(i + 101)]);
    await $('#scope-toggle').click();
    await upload('#scope-files', '另一学期.xlsx', workbook([['楼栋','寝室号'], ...rooms]));
    await $('#scope-term').fill('另一学期');
    await $('#scope-start').fill('1');
    await $('#save-scope').click();
    assert.equal(await $('#report-term').inputValue(), '演示学期', 'Creating a room list for a new term must preserve the weekly report in progress');
    await expectText('#result-summary', '采用第8周起');
    await $('#report-term').selectOption('另一学期');
    const emptyWeek = workbook([['楼栋','寝室号','检查日期','床位1','床位2','床位3','床位4','总分']]);
    await upload('#week-files','学校第8周.xlsx',emptyWeek);
    await expectText('#issues', '没有检查记录');
    assert.equal(await $('#missing-count').innerText(), '55');
    await $('#preview-details summary').click();
    assert.equal(await $('#preview-rows tr').count(), 50);
    await $('#preview-next').click();
    assert.equal(await $('#preview-rows tr').count(), 5);
    assert.equal(await $('#preview-rows tr').first().locator('td').first().innerText(), '51');
    await checkDownload(8, rooms.map(() => '未查到'));
    assert.deepEqual(pageErrors, []);
    console.log('Passed offline setup in Edge, drag-and-drop and file reuse, roster draft cancellation and confirmation, historical weeks, sidebar summaries and export status, preview filters, saved notes, keyboard controls, download history and verification, and narrow layouts');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
