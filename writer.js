/* 全表、班级、楼栋和低分表共用的 ExcelJS 版式，沿用正式交付工具。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WRITER = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const C = {
    head: 'FF1F4E79',      // 表头深蓝
    band: 'FFF4F7FA',      // 斑马纹
    line: 'FFBFC7D2',      // 边框
    warn: 'FFB45309',      // 空床橙
    bad: 'FFFCE8E8',       // 未查到浅红
    top3: 'FFFFF3E0',      // 前三名
  };
  const FONT = '微软雅黑';

  const font = (size, bold, color) => {
    const f = { name: FONT, size: size || 10, bold: !!bold };
    if (color) f.color = { argb: color };
    return f;
  };
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const side = { style: 'thin', color: { argb: C.line } };
  const border = () => ({ left: side, right: side, top: side, bottom: side });

  /** 通用写表：标题（合并）+ 表头 + 数据 + 打印设置，不显示副标题 */
  function writeTable(ws, { title, subtitle, headers, body, widths, landscape, badRows, bandStart }) {
    const n = headers.length;

    // 标题
    ws.mergeCells(1, 1, 1, n);
    const t = ws.getCell(1, 1);
    t.value = title;
    t.font = font(15, true);
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 30;

    // 表头
    headers.forEach((h, i) => {
      const c = ws.getCell(2, i + 1);
      c.value = h;
      c.font = font(10, true, 'FFFFFFFF');
      c.fill = fill(C.head);
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = border();
    });
    ws.getRow(2).height = 32;

    // 数据
    body.forEach((row, ri) => {
      const r = ri + 3;
      row.forEach((v, ci) => {
        const c = ws.getCell(r, ci + 1);
        c.value = v;
        c.font = font(10);
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.border = border();

        const isBad = badRows && badRows.has(ri);
        if (isBad || v === '未查到') c.fill = fill(C.bad);
        else if (bandStart && r <= bandStart) c.fill = fill(C.top3);
        else if (r % 2 === 0) c.fill = fill(C.band);

        if (v === '空床') c.font = font(10, true, C.warn);
      });
      ws.getRow(r).height = 23;
    });

    // 列宽
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    // 冻结表头
    ws.views = [{ state: 'frozen', ySplit: 2 }];

    // 打印：A4、一页宽
    ws.pageSetup = {
      paperSize: 9,
      orientation: landscape ? 'landscape' : 'portrait',
      fitToWidth: 1,
      fitToHeight: 0,
      fitToPage: true,
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    };
    return ws;
  }

  /* ---------------------------------------------------------------- 单元格渲染 */

  const EMPTY = '空床';

  function bedText(b, emptyText) {
    if (!b) return emptyText;
    if (b.unknown) return '未查到';
    if (!b.name) return b.score === null ? '未署名' : `未署名 ${fmtNum(b.score)}`;
    if (b.score === null) return `${b.name} 未查到`;
    return `${b.name} ${fmtNum(b.score)}`;
  }

  function fmtNum(v) {
    if (v === null || v === undefined || v === '') return '';
    const n = Number(v);
    if (Number.isNaN(n)) return String(v);
    return Number.isInteger(n) ? String(n) : String(n);
  }

  /* ---------------------------------------------------------------- 四类表 */

  /** 班级表：只列本班学生，其他床位显示 — */
  function classSheet(wb, cls, week, rows) {
    const ws = wb.addWorksheet('汇总');
    const body = [];
    const bad = new Set();

    rows.forEach((r, i) => {
      const beds = r.beds.map(b => bedText(b, '—'));
      if (beds.some(t => t.endsWith('未查到')) || r.roomScore === null) bad.add(i);
      body.push([
        r.bld, r.room, r.date || '—', ...beds,
        r.roomScore === null ? '未查到' : r.roomScore,
      ]);
    });

    return writeTable(ws, {
      title: `${cls}　查寝得分汇总`,
      subtitle: `${week}　共 ${rows.length} 条检查记录　总分，不平均、不改分`,
      headers: ['楼栋', '寝室号', '检查日期', '床位1', '床位2', '床位3', '床位4', '总分'],
      body,
      widths: [7, 10, 14, 17, 17, 17, 17, 18],
      landscape: false,
      badRows: bad,
    });
  }

  /** 楼栋表：整间 4 个床位全部列出（含外班、含名单外） */
  function buildingSheet(wb, bld, week, rows) {
    const ws = wb.addWorksheet('汇总');
    const body = [];
    const bad = new Set();

    rows.forEach((r, i) => {
      const beds = r.beds.map(b => bedText(b, EMPTY));
      if (r.roomScore === null || r.beds.some(b => !b || b.score === null)) bad.add(i);
      body.push([
        r.room, r.cls, r.date || '—', ...beds,
        r.roomScore === null ? '未查到' : r.roomScore,
      ]);
    });

    return writeTable(ws, {
      title: `${bld} 栋 查寝得分汇总`,
      subtitle: `${week}　共 ${rows.length} 条检查记录　总分，不平均、不改分`,
      headers: ['寝室号', '班级', '检查日期', '床位1', '床位2', '床位3', '床位4', '总分'],
      body,
      widths: [10, 30, 14, 17, 17, 17, 17, 18],
      landscape: true,
      badRows: bad,
    });
  }

  const fullHeaders = ['序号', '楼栋', '寝室号', '检查日期', '专业', '班级', '床位1', '床位2', '床位3', '床位4', '总分'];

  function fullRowValues(row, index) {
    const majors = Array.isArray(row.majors) ? row.majors.join('+') : row.majors;
    return [index + 1, row.bld, row.room, row.date || '—', majors, row.cls,
      ...row.beds.map(bed => bedText(bed, EMPTY)), row.roomScore === null ? '未查到' : row.roomScore];
  }

  /** 全表：一周一张，所有寝室按楼栋号 → 门牌号排 */
  function fullSheet(wb, week, rows) {
    const ws = wb.addWorksheet('查寝全表');
    const bad = new Set();

    rows.forEach((r, i) => {
      if (r.roomScore === null || r.beds.some(b => !b || b.score === null)) bad.add(i);
    });

    return writeTable(ws, {
      title: `查寝全表（${week}）`,
      subtitle: `${week}　共 ${rows.length} 条检查记录　总分，不平均、不改分`,
      headers: fullHeaders,
      body: rows.map(fullRowValues),
      widths: [6, 7, 9, 14, 9, 26, 17, 17, 17, 17, 18],
      landscape: true,
      badRows: bad,
    });
  }

  /** 低分重点关注：只写总分，学生和寝室分别保存。 */
  function lowScoreSheet(wb, type, rows, threshold = 85) {
    const student = type === 'student';
    const ws = wb.addWorksheet(student ? '学生低于85分' : '寝室低于85分');
    const headers = student
      ? ['序号', '周次', '检查日期', '姓名', '班级', '楼栋', '寝室号', '床号', '总分']
      : ['序号', '周次', '检查日期', '楼栋', '寝室号', '班级', '总分'];
    const body = rows.map((r, i) => student
      ? [i + 1, r.week, r.date, r.name, r.cls, r.bld, r.room, r.bed, r.score]
      : [i + 1, r.week, r.date, r.bld, r.room, r.cls, r.score]);
    const unit = student ? '条' : '间次';
    const label = student ? '学校原始床位评分' : '总分';
    const subtitle = rows.length
      ? `仅老师名单范围 · ${label} < ${threshold} · 不平均、不改分 · 共 ${rows.length} ${unit}`
      : `老师名单范围内未发现${label}低于 ${threshold} 分 · 共 0 ${unit}`;
    writeTable(ws, {
      title: student ? '学生低于85分重点关注表' : '寝室低于85分重点关注表',
      subtitle,
      headers,
      body,
      widths: student ? [6, 10, 14, 14, 18, 9, 10, 8, 16] : [6, 10, 14, 9, 10, 30, 16],
      landscape: true,
    });
    const scoreColumn = student ? 9 : 7;
    for (let r = 3; r <= ws.rowCount; r++) {
      const cell = ws.getCell(r, scoreColumn);
      cell.fill = fill(C.bad);
      cell.font = font(10, true, 'FFB4232F');
    }
    ws.autoFilter = {
      from: { row: 2, column: 1 },
      to: { row: Math.max(2, ws.rowCount), column: headers.length },
    };
    return ws;
  }

  return { writeTable, classSheet, buildingSheet, fullSheet, fullHeaders, fullRowValues, lowScoreSheet, fmtNum };
}));
