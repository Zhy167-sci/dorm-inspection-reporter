'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const X = require('../vendor/xlsx.full.min.js');
const JSZip = require('../vendor/jszip.min.js');

const names = {
  roster: '期初住宿名单.xlsx', nextRoster: '第8周调整后住宿名单.xlsx',
  week7: '学校评分明细_第7周.xlsx', week8: '学校评分明细_第8周.xlsx'
};

function workbook(title, rows) {
  const book = X.utils.book_new();
  X.utils.book_append_sheet(book, X.utils.aoa_to_sheet(rows), title);
  return Buffer.from(X.write(book, { type: 'array', bookType: 'xlsx' }));
}

function examples() {
  const rosterHeaders = ['姓名', '班级', '住宿地址', '床号'];
  const schoolHeaders = ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '寝室得分'];
  const roster = address => [rosterHeaders, ['示例甲', '示例一班', 'A1-101', 1],
    ['示例乙', '示例一班', address, 2], ['示例丙', '示例二班', 'B1-101', 1]];
  return new Map([
    [names.roster, workbook('住宿名单', roster('A1-102'))],
    [names.nextRoster, workbook('住宿名单', roster('C1-201'))],
    [names.week7, workbook('学校逐次检查', [schoolHeaders,
      ['A1', '101', '2026-10-12', '示例甲 80', '混寝室友 60', '', '', 70],
      ['A1', '101', '2026-10-15', '示例甲 92', '混寝室友 85', '', '', 88.5],
      ['B1', '101', '2026-10-12', '示例丙 76', '', '', '', 76],
      ['C1', '201', '2026-10-12', '', '其他学生 82', '', '', 82]])],
    [names.week8, workbook('学校逐次检查', [schoolHeaders,
      ['A1', '101', '2026-10-19', '示例甲 90', '混寝室友', '', '', 90],
      ['C1', '201', '2026-10-19', '', '示例乙 0', '', '', 0],
      ['A1', '102', '2026-10-19', '', '其他学生 95', '', '', 95]])]
  ]);
}

async function main() {
  const zip = new JSZip();
  for (const [name, data] of examples()) zip.file(name, data);
  zip.file('演示步骤.txt', '\uFEFF' + [
    '宿舍查寝汇总 · 演示数据（全部为虚构记录）', '',
    '先解压，打开程序。演示时为这组数据单独建一个学期，例如「评选演示」。', '',
    '1. 选择「学生住宿名单」，导入期初住宿名单。设为第 1 周生效，确认 3 间寝室。',
    '2. 导入第 7 周学校评分明细。3 间寝室导出 4 行，其中 A1-101 检查两次，A1-102 未查到，B1-101 独立计分。',
    '3. 导入第 8 周调整后住宿名单，设为第 8 周生效。预览中新增 C1-201、移出 A1-102。也可先取消草稿，查看原周报再重新导入。',
    '4. 导入第 8 周学校评分明细。3 间寝室导出 3 行，其中 C1-201 为 0 分，B1-101 未查到，A1-101 的混寝室友保留姓名且缺分，可在核对清单记录原因。',
    '5. 重新导入第 7 周学校评分明细。摘要显示采用第 1 周起的范围，A1-102 回到全表。保存 Excel，核对两个检查日期与原分。'
  ].join('\r\n'));
  zip.file('Demo instructions.txt', '\uFEFF' + [
    'Dorm Inspection Reporter demo (all records are fictional)', '',
    'Extract the ZIP and open the app. Create a separate term for the demo, such as "Demo".', '',
    `1. Select 学生住宿名单 (student housing roster) and import ${names.roster}. Set the roster to take effect in week 1 and confirm the three rooms.`,
    `2. Import ${names.week7}. The three rooms produce four rows. A1-101 was inspected twice, A1-102 has no inspection record, and B1-101 has its own score of 76.`,
    `3. Import ${names.nextRoster} and set it to take effect in week 8. The preview adds C1-201 and removes A1-102. To try cancellation, cancel the draft, view the original report, then import the roster again and confirm it.`,
    `4. Import ${names.week8}. The three rooms produce three rows. C1-201 scored zero, B1-101 has no inspection record, and the roommate in A1-101 is listed by name with a missing score. You can record the reason in the review checklist.`,
    `5. Import ${names.week7} again. The summary uses the room list effective from week 1, and A1-102 reappears in the full report. Save the Excel file and check the two A1-101 inspections against the original scores (70 on October 12 and 88.5 on October 15).`
  ].join('\r\n'));
  const target = path.resolve(__dirname, '../dist/评选演示数据.zip');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log(target);
}

module.exports = { names, examples };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
