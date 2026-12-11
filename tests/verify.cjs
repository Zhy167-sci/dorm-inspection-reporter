'use strict';

// Run after python build.py. All fixtures use invented people and are generated in memory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.resolve(__dirname, '..');
const fullHeaders = ['序号', '楼栋', '寝室号', '检查日期', '专业', '班级', '床位1', '床位2', '床位3', '床位4', '总分'];
const classHeaders = ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '总分'];
const buildingHeaders = ['寝室号', '班级', '检查日期', '床位1', '床位2', '床位3', '床位4', '总分'];
const rawHeaders = ['寝室号', '床位1', '床位2', '床位3', '床位4', '寝室得分'];

function loadProduct() {
  const html = fs.readFileSync(path.join(project, 'dist', 'dorm-inspection-reporter.html'), 'utf8');
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate,
    Blob, URL, ArrayBuffer, Uint8Array, DataView, TextDecoder, TextEncoder, atob, btoa
  };
  sandbox.self = sandbox.window = sandbox;
  vm.createContext(sandbox);
  let scripts = 0;
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const source = match[1].match(/\bdata-source\s*=\s*["']([^"']+)["']/i)?.[1];
    const src = match[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    const dataPrefix = 'data:text/javascript;base64,';
    assert.ok(source && (!src || src.startsWith(dataPrefix)), 'The release page must embed its scripts');
    if (source === 'app.js') continue; // DOM interactions are exercised separately in Edge.
    const code = src ? Buffer.from(src.slice(dataPrefix.length), 'base64').toString('utf8') : match[2];
    vm.runInContext(code, sandbox, { filename: source });
    scripts++;
  }
  assert.ok(scripts > 0 && sandbox.XLSX && sandbox.JSZip && sandbox.ExcelJS &&
    sandbox.DORM_INPUT && sandbox.DORM_REPORT, 'The release must include the import and reporting APIs and their dependencies');
  return sandbox;
}

const api = loadProduct();
function workbookFile(name, rows, sheetName = '汇总') {
  const wb = api.XLSX.utils.book_new();
  api.XLSX.utils.book_append_sheet(wb, api.XLSX.utils.aoa_to_sheet(rows), sheetName);
  return { name, buffer: new Uint8Array(api.XLSX.write(wb, { type: 'array', bookType: 'xlsx' })) };
}

async function bytes(value) {
  return new Uint8Array(typeof value?.arrayBuffer === 'function' ? await value.arrayBuffer() : value);
}

async function readWorkbook(value) {
  const wb = new api.ExcelJS.Workbook();
  await wb.xlsx.load(await bytes(value));
  return wb;
}

function sheetRows(sheet) {
  const rows = [];
  sheet.eachRow(row => rows.push(Array.from(row.values).slice(1)));
  return rows;
}

function inspectStyle(sheet, headers) {
  const actual = Array.from(sheet.getRow(2).values).slice(1);
  assert.deepEqual(actual, headers, 'Row 2 must contain all column headings in the correct order and leave them visible');
  assert.ok(!sheet.getRow(2).hidden && sheet.state === 'visible');
  for (let col = 1; col <= headers.length; col++) {
    assert.ok(!sheet.getColumn(col).hidden);
    assert.ok(sheet.getCell(2, col).font.bold);
  }
  assert.ok(sheet.views.some(view => view.state === 'frozen' && view.ySplit === 2), 'Freeze the title and column headings');
}

async function unpackResult(value) {
  const zip = await api.JSZip.loadAsync(await bytes(value));
  const files = new Map();
  for (const entry of Object.values(zip.files)) {
    if (!entry.dir && /\.xlsx$/i.test(entry.name)) {
      files.set(entry.name, await readWorkbook(await entry.async('uint8array')));
    }
  }
  return files;
}

function findSheet(files, needle, sheetNumber = 0) {
  const matches = [...files].filter(([name]) => name.includes(needle));
  assert.equal(matches.length, 1, `The categorized archive must contain exactly one match for ${needle}`);
  return matches[0][1].worksheets[sheetNumber];
}

async function synthetic() {
  const cls = '文史26级1班', oldDate = '2026-11-23';
  const full = workbookFile('查寝全表_第13周.xlsx', [
    ['查寝全表（第13周）'], fullHeaders,
    [1, 'C6', '101', oldDate, '文史', cls, '本班甲 90', '外班乙 90', '空床', '空床', 90],
    [2, 'C6', '102', '—', '文史', cls, '本班丙 未查到', '空床', '空床', '空床', '未查到']
  ], '查寝全表');
  const classSheet = workbookFile(`${cls}_第13周.xlsx`, [
    [`${cls}　查寝得分汇总`], classHeaders,
    ['C6', '101', oldDate, '本班甲 90', '—', '—', '—', 90],
    ['C6', '102', '—', '本班丙 未查到', '—', '—', '—', '未查到']
  ]);
  const floorRows = [rawHeaders, ['101', '本班甲 0', '外班乙 73.25', '', '', 0],
    ['999', '界外丁 2', '', '', '', 2]];
  const raw = workbookFile('C6_20261130.xlsx', floorRows);
  const later = workbookFile('C6_20261201.xlsx', floorRows);
  const otherBuilding = workbookFile('A6_20261130.xlsx', [
    rawHeaders, ['101', '界外戊 8', '', '', '', 8]
  ]);
  const roomOnly = await api.DORM_INPUT.readScope([full]);
  assert.equal(roomOnly.rooms.length, 2);
  assert.equal(roomOnly.members.length, 0, 'A single room-level class label cannot establish individual class membership');
  const profile = await api.DORM_INPUT.readScope([full, classSheet]);
  assert.deepEqual(Array.from(profile.members, m => m.name).sort(), ['本班丙', '本班甲'].sort());
  const namedGroup = workbookFile('按班级分类/文史2601/文史2601_第13周.xlsx', [
    ['文史2601　查寝得分汇总'], classHeaders, ['C6', '101', oldDate, '本班甲 90', '—', '—', '—', 90]
  ]);
  assert.equal((await api.DORM_INPUT.readScope([namedGroup])).members[0].className, '文史2601');

  const week = await api.DORM_INPUT.readWeek([raw, { name: 'C6_20261130 (1).xlsx', buffer: raw.buffer },
    later, otherBuilding]);
  const result = api.DORM_REPORT.prepare(profile, week, '第14周');
  assert.equal(result.roomCount, 2);
  assert.equal(result.matchedRooms, 1);
  assert.equal(result.rows.length, 3);
  const checked = result.rows.filter(r => r.room === '101');
  assert.deepEqual(Array.from(checked, r => r.date), ['2026-11-30', '2026-12-01']);
  for (const r of checked) {
    assert.equal(r.bld, 'C6');
    assert.equal(r.roomScore, 0);
    assert.equal(r.beds[0].score, 0);
    assert.equal(r.beds[1].score, 73.25);
    assert.equal(r.beds[2], null);
  }
  const exported = await api.DORM_REPORT.exportFiles(profile, result);
  const sheet = (await readWorkbook(exported.full)).worksheets[0];
  inspectStyle(sheet, fullHeaders);
  const rows = sheetRows(sheet).slice(2);
  assert.deepEqual(rows[0].slice(6), ['本班甲 0', '外班乙 73.25', '空床', '空床', 0]);
  assert.deepEqual(rows[2].slice(6), ['本班丙 未查到', '空床', '空床', '空床', '未查到']);
  const files = await unpackResult(exported.zip);
  const desktopFile = await api.DORM_REPORT.exportFull(result);
  const desktopBook = await readWorkbook(desktopFile.full);
  assert.equal(desktopFile.fullName, '查寝全表_第14周.xlsx');
  assert.equal(desktopBook.worksheets.length, 1, 'The weekly export must contain one full-report worksheet');
  assert.deepEqual(sheetRows(desktopBook.worksheets[0]), sheetRows(sheet));
  assert.deepEqual(sheetRows(findSheet(files, '查寝全表')), sheetRows(sheet));
  const classOutput = findSheet(files, '按班级分类');
  inspectStyle(classOutput, classHeaders);
  assert.deepEqual(sheetRows(classOutput)[2].slice(3), ['本班甲 0', '—', '—', '—', 0]);
  inspectStyle(findSheet(files, '按寝室楼分类'), buildingHeaders);
  const low = sheetRows(findSheet(files, '学生低于85分')).slice(2);
  assert.equal(low.length, 2);
  assert.ok(low.every(r => r.includes('本班甲') && r.at(-1) === 0));
  for (const wb of files.values()) for (const s of wb.worksheets) {
    assert.ok(!JSON.stringify(sheetRows(s)).includes('界外'), 'Every exported worksheet must include only rooms managed by the teacher');
  }
  const roomResult = api.DORM_REPORT.prepare(roomOnly, week, '第14周');
  const roomFiles = await unpackResult((await api.DORM_REPORT.exportFiles(roomOnly, roomResult)).zip);
  assert.ok(![...roomFiles.keys()].some(n => n.includes('按班级分类') || n.includes('学生低于85分')));
  assert.equal(sheetRows(findSheet(roomFiles, '查寝全表'))[4][6], '本班丙 未查到',
    'When other records are missing, recover bed occupants from the full report and strip status suffixes');
  const changed = workbookFile('C6_20261130.xlsx', [rawHeaders,
    ['101', '新住己 51', '外班乙 73.25', '', '', 65]]);
  const changedResult = api.DORM_REPORT.prepare(profile, await api.DORM_INPUT.readWeek([changed]), '第14周');
  const changedFiles = await unpackResult((await api.DORM_REPORT.exportFiles(profile, changedResult)).zip);
  assert.equal(sheetRows(findSheet(changedFiles, '查寝全表'))[2][6], '新住己 51');
  assert.equal(sheetRows(findSheet(changedFiles, '按班级分类'))[2][3], '本班甲 未查到');
  assert.equal(sheetRows(findSheet(changedFiles, '学生低于85分')).length, 2,
    'When the bed occupant changes, the new occupant\'s score must not be attributed to the former occupant in the low-score list');
  const partial = workbookFile('C6_20261207.xlsx', [rawHeaders,
    ['101', '本班甲 0', '外班乙', '', '', ''], ['102', '本班丙 85', '', '', '', 85]]);
  const next = api.DORM_REPORT.prepare(profile, await api.DORM_INPUT.readWeek([partial]), '第15周');
  assert.equal(next.matchedRooms, 2);
  assert.ok(next.issues.some(i => i.message.includes('缺少')));
  const published = workbookFile('总表.xlsx', [
    ['学校查寝成绩（第15周）'],
    ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '寝室得分'],
    ['C6', '101', 20261207, '本班甲 0', '外班乙', '', '', ''],
    ['C6', '102', '2026-12-07', '本班丙 85', '', '', '', 85],
    ['A6', '101', '2026-12-07', '界外戊 8', '', '', '', 8]
  ], '总表');
  const publishedData = await api.DORM_INPUT.readWeek([published]);
  assert.equal(publishedData.week, '第15周');
  const fromPublication = api.DORM_REPORT.prepare(profile, publishedData, publishedData.week);
  const displayed = rows => Array.from(rows, r => [r.bld, r.room, r.date, r.roomScore, JSON.stringify(r.beds)]);
  assert.deepEqual(displayed(fromPublication.rows), displayed(next.rows),
    'The school\'s consolidated inspection records alone must yield the same original scores for the managed rooms');
  const revision = workbookFile('C6_20261207.xlsx', [rawHeaders,
    ['101', '本班甲 20', '外班乙', '', '', ''], ['102', '本班丙 85', '', '', '', 85]]);
  const corrected = api.DORM_REPORT.prepare(profile, await api.DORM_INPUT.readWeek([revision]), '第15周');
  const issueId = r => r.issues.find(i => i.message.includes('缺少'))?.id;
  assert.ok(issueId(corrected) && issueId(next) && issueId(corrected) !== issueId(next),
    'A revised source score must give the issue a new ID so an earlier dismissal does not carry over');
  const stale = { ...result, week: '第15周' };
  const foreign = { ...result.rows[0], bld: 'A6', cls: '界外班' };
  const past = { ...result, rows: [...result.rows, foreign] };
  const withHistory = await unpackResult((await api.DORM_REPORT.exportFiles(profile, next, [past, stale])).zip);
  const latestSheet = sheetRows(findSheet(withHistory, '查寝全表'));
  assert.equal(latestSheet[2][6], '本班甲 0');
  assert.equal(latestSheet[2][7], '外班乙 未查到');
  assert.equal(latestSheet[2][10], '未查到');
  const detail = sheetRows(findSheet(withHistory, '查寝得分总表', 2)).slice(2);
  assert.equal(detail.filter(r => r[3] === '第14周').length, 3);
  assert.equal(detail.filter(r => r[3] === '第15周').length, 2, 'Revised data for the same week must replace the previous records');
  assert.ok(detail.every(r => r[0] === 'C6'), 'The historical report must exclude buildings and rooms outside the current scope');
  const focus = sheetRows(findSheet(withHistory, '学生低于85分')).slice(2);
  assert.equal(focus.length, 3);
  assert.ok(focus.every(r => r[3] === '本班甲' && r[8] === 0));
  console.log('Passed cross-building scope, mixed-class rooms, repeated identical scores, duplicate files, zero and missing scores, and Excel/ZIP round trips');
}

async function dirtySchoolRowsAndBedEvidence() {
  const cls = '护理26级2班';
  const classTemplate = workbookFile(cls + '_第15周.xlsx', [
    [cls + '　查寝得分汇总'], classHeaders,
    ['C7', '207', '2026-12-07', '班员甲 86', '—', '—', '—', 90],
    ['C7', '208', '2026-12-07', '班员乙 91', '—', '—', '—', 90]
  ]);
  const entireRoomTemplate = workbookFile('查寝全表_第15周.xlsx', [
    ['查寝全表（第15周）'], fullHeaders,
    [1, 'C7', '207', '2026-12-07', '护理', cls, '班员甲 86', '空床', '空床', '空床', 90],
    [2, 'C7', '208', '2026-12-07', '护理', cls, '空床', '空床', '空床', '空床', 90]
  ], '查寝全表');
  const onlyClass = await api.DORM_INPUT.readScope([classTemplate]);
  const bothSources = await api.DORM_INPUT.readScope([entireRoomTemplate, classTemplate]);
  assert.equal(bothSources.members.length, 2, 'Class worksheets independently establish class membership');
  const headers = ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '寝室得分'];
  const school = workbookFile('学校逐次查寝明细_第16周.xlsx', [headers,
    ['C9', '999', '并非日期', '界外庚 88', '', '', '', 88],
    ['C9', '888', '2026-12-14', '界外辛 91', '', '', '', '未填写数字'],
    ['C7', '207', '2026-12-14', '班员甲 79.5', '', '', '', 94.25],
    ['C7', '207', '2026-12-15', '班员甲 0', '室友壬 8..1', '', '', '分数待核']
  ], '学校逐次明细');
  const data = await api.DORM_INPUT.readWeek([school]);
  const result = api.DORM_REPORT.prepare(bothSources, data, '第16周');
  assert.equal(result.roomCount, 2);
  assert.equal(result.matchedRooms, 1);
  assert.equal(result.rows.length, 3);
  const problems = result.issues.map(i => i.message).join('\n');
  assert.doesNotMatch(problems, /C9|界外|999|888/, 'Invalid rows outside the managed rooms must not appear in the teacher\'s issue list');
  assert.ok(result.issues.some(i => i.id && i.message.includes('207') && i.message.includes('分数待核')),
    'An invalid score in a managed room must produce an issue with an ID for recording a review note');
  assert.ok(result.issues.some(i => i.id && i.message.includes('8..1')), 'An invalid bed score must retain its source value for review');
  const files = await unpackResult((await api.DORM_REPORT.exportFiles(bothSources, result)).zip);
  const full = sheetRows(findSheet(files, '查寝全表')).slice(2);
  assert.deepEqual(full[0].slice(6), ['班员甲 79.5', '空床', '空床', '空床', 94.25]);
  assert.deepEqual(full[1].slice(6), ['班员甲 0', '室友壬 未查到', '空床', '空床', '未查到']);
  assert.deepEqual(full[2].slice(6), ['空床', '空床', '空床', '空床', '未查到'],
    'For an uninspected room, the full report must retain previously confirmed empty beds');
  const classRows = sheetRows(findSheet(files, '按班级分类')).slice(2);
  assert.deepEqual(classRows[2].slice(3), ['班员乙 未查到', '—', '—', '—', '未查到']);
  const scoped = api.DORM_REPORT.prepare(onlyClass, data, '第16周');
  const classOnlyFull = (await readWorkbook((await api.DORM_REPORT.exportFiles(onlyClass, scoped)).full)).worksheets[0];
  assert.deepEqual(sheetRows(classOnlyFull)[4].slice(6),
    ['班员乙 未查到', '未查到', '未查到', '未查到', '未查到'],
    'When only a class worksheet is available and the room was not inspected, occupancy of the other beds is unknown');
  console.log('Passed isolation of invalid dates and scores outside the managed rooms, retention of valid fields inside them, and separate handling of class and full reports for missed inspections');
}

async function run() {
  await synthetic();
  await dirtySchoolRowsAndBedEvidence();
  await rosterAndTerms();
  await emptySchoolWeek();
}

async function emptySchoolWeek() {
  const profile = { rooms: [api.DORM_INPUT.newRoom('C6', '101'), api.DORM_INPUT.newRoom('A6', '101')], members: [] };
  profile.rooms[0].lastBeds[0] = '甲';
  const header = ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '总分'];
  const merged = rows => workbookFile('学校明细_第15周.xlsx', [header, ...rows]);
  const headerOnly = merged([]);
  const placeholders = merged([['C6','101','—','甲 未查到','空床','空床','空床','未查到']]);
  for (const file of [headerOnly, placeholders, workbookFile('C6_第15周.xlsx', [rawHeaders])]) {
    const data = await api.DORM_INPUT.readWeek([file]);
    assert.equal(data.emptyInspection, true);
    assert.equal(data.records.length, 0);
    const result = api.DORM_REPORT.prepare(profile, data, data.week);
    assert.equal(result.matchedRooms, 0);
    assert.equal(result.roomCount, 2);
    assert.ok(result.issues.some(i => i.kind === 'empty-inspection'));
    const full = await readWorkbook((await api.DORM_REPORT.exportFull(result)).full);
    const rows = sheetRows(full.worksheets[0]).slice(2);
    assert.deepEqual(rows.map(r => [r[1],r[2],r[3],r.at(-1)]),
      [['A6','101','—','未查到'], ['C6','101','—','未查到']]);
    assert.equal(rows[1][6], '甲 未查到');
  }
  assert.throws(() => api.DORM_REPORT.prepare(profile, {records: []}, '第15周'));
  const read = (...files) => api.DORM_INPUT.readWeek(files);
  const badDate = merged([['C6','101','日期录错','甲 0','','','',0]]);
  await assert.rejects(read(headerOnly,badDate), /检查日期/);
  await assert.rejects(read(placeholders,merged([['','101','','','','','','未查到']])), /缺少楼栋/);
  await assert.rejects(read(merged([['C6','','2026-12-07','甲 0','','','',0]])), /寝室号/);
  await assert.rejects(read(workbookFile('成绩.xlsx', [rawHeaders])), /无法识别/);
  await assert.rejects(read(workbookFile('住宿名单.xlsx', [['学号','姓名'],[1,'甲']])));
  await assert.rejects(read(workbookFile('总表.xlsx', [['班级','均分'],['一班',80]],'班级汇总')));
  await assert.rejects(read(workbookFile('损坏表头.xlsx', [['楼栋','门牌','随笔'],['C6',101,'错误']])));
  await assert.rejects(read({name:'学校.xlsx', buffer:new Uint8Array([80,75,3,4])}));

  const wb = api.XLSX.utils.book_new(), ws = {};
  api.XLSX.utils.sheet_add_aoa(ws, [header, ['C6','101','2026-12-07']], {origin:'C5'});
  ws.F6 = {t:'e', v:7}; // The formula for bed 1 returns #DIV/0!.
  ws.J6 = {t:'e', v:15}; // The total-score formula returns #VALUE!.
  ws['!ref'] = 'C5:J6';
  api.XLSX.utils.book_append_sheet(wb,ws,'学校明细');
  const formulaError = {name:'学校第15周.xlsx', buffer:api.XLSX.write(wb,{type:'array',bookType:'xlsx'})};
  const data = await read(formulaError);
  assert.equal(data.emptyInspection, false);
  assert.equal(data.records[0].source, '学校第15周.xlsx / 学校明细 第6行');
  assert.equal(data.records[0].roomScore, null);
  assert.equal(data.records[0].beds[0].score, null);
  assert.match(data.rowWarnings[0].message, /#DIV\/0!/);
  assert.match(data.rowWarnings[0].message, /#VALUE!/);
  console.log('Passed cell-by-cell checks for a valid empty week, rejection of invalid files and rows, and preservation of Excel errors and source row numbers');
}

async function rosterAndTerms() {
  const R = api.DORM_ROSTER, T = api.DORM_RANGES;
  const books = [workbookFile('分配.xlsx', [['名单'], ['姓名','班级','住宿地址'],
    ['甲','一班','Ｃ１６－４０９'], ['乙','二班','C16栋409室'], ['丙','三班','C6-409'],
    ['丁','一班','421'], ['戊','一班','待定']])];
  const [sheet] = (await api.DORM_INPUT.rosterSheets(books)).map(s => R.setup(s, {}));
  let parsed = R.collect([sheet]);
  assert.equal(parsed.problems.length, 2);
  assert.equal(parsed.profile.rooms.length, 2);
  assert.ok(parsed.problems[0].where.includes('第6行'));
  sheet.fixes.set(5, {building:'C16',room:'421'});
  sheet.fixes.set(6, {skip:true,reason:'走读'});
  parsed = R.collect([sheet]);
  assert.equal(parsed.problems.length, 0);
  assert.ok(parsed.profile.skipped[0].includes('走读'));
  assert.deepEqual(Array.from(parsed.profile.rooms[0].unknownBeds), [1,2,3,4]);
  assert.deepEqual(Array.from(parsed.profile.rooms[0].classes), ['一班','二班']);
  const other = workbookFile('第二次分配.xlsx', [
    ['学员','院区栏','门牌栏','床号'], ['己','C16','409',2], ['庚','C8','305',1], ['辛','C8','305',1]]);
  const [nextSheet] = await api.DORM_INPUT.rosterSheets([other]);
  const layout = {room:2,building:1,name:0,classes:-1,bed:3};
  R.setup(nextSheet,{[R.signature(nextSheet.rows[0])]:layout});
  const next = R.collect([nextSheet]).profile;
  assert.equal(next.rooms[0].lastBeds[1], '己');
  assert.ok(next.warnings.some(s => s.includes('多个姓名')));
  const old = T.restore({activeId:'old',entries:[{id:'old',profile:parsed.profile}]},'原管理学期');
  assert.equal(T.effective(old.entries,'原管理学期',7).id,'old');
  const entries = [{term:'2026秋',start:1,profile:parsed.profile},{term:'2026秋',start:8,profile:next},
    {term:'2027春',start:2,profile:next}];
  assert.equal(T.effective(entries,'2027春',1),null);
  assert.equal(T.effective(entries,'2026秋',10).profile,next);
  const diff = T.changes(parsed.profile,next);
  assert.deepEqual(Array.from(diff.added),['C8－305']);
  assert.deepEqual(Array.from(diff.removed),['C6－409','C16－421']);
  const school = workbookFile('学校周表.xlsx', [
    ['楼栋','寝室号','检查日期','床位1','床位2','床位3','床位4','寝室得分'],
    ['C16','409','2026-10-15','室友乙 0','己 90','','',45],['C8','305','2026-10-15','庚 90','','','',90]]);
  const data = await api.DORM_INPUT.readWeek([school]);
  for (const week of [8,7]) {
    const report = api.DORM_REPORT.prepare(T.effective(entries,'2026秋',week).profile,data,'第'+week+'周');
    const out = await readWorkbook((await api.DORM_REPORT.exportFull(report)).full);
    const body = sheetRows(out.worksheets[0]).slice(2);
    assert.equal(out.worksheets.length,1);
    assert.equal(body.length,week===7?3:2);
    assert.equal(body.find(r=>r[1]==='C16' && r[2]==='409')[6],'室友乙 0');
    if (week===7) assert.ok(body.some(r=>r[1]==='C6' && r[6]==='未查到' && r.at(-1)==='未查到'));
    else assert.ok(body.some(r=>r[1]==='C8' && r.at(-1)===90));
  }
  console.log('Passed rosters without scores, column mapping, row corrections, term boundaries, version migration, and Excel exports before and after a roster change');
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
