// 每学期单独存放，每次确认导入后整批写入，避免部分周次导入成功。
(function(root) {
  'use strict';
  const S = root.DORM_STATS, I = root.DORM_INPUT, text = root.CORE.toText;
  const prefix = 'cn.dorm.filter.scores.v1.';
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  function terms() {
    const list = [];
    for (let i=0; i<localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith(prefix)) list.push(key.slice(prefix.length));
    }
    return list;
  }
  function read(term) {
    const raw = localStorage.getItem(prefix+term);
    const list = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(list) || !list.every(item => S.validWeek(item.week) && Array.isArray(item.rows)
      && item.rows.every(r => r.bld && r.room && Array.isArray(r.beds) && (r.score === null || S.valid(r))))) {
      throw new Error('本学期历史格式异常，未覆盖原数据。');
    }
    return new Map(list.map(item => [item.week,item]));
  }
  // 在预览和保存之间如果另一窗口更改了归档，必须重新核对。
  function save(term, original, incoming) {
    if (!term || !same([...read(term)], [...original])) throw new Error('学期或已有历史发生变化，请重新核对。');
    const next = new Map(original);
    for (const item of incoming) {
      if (!S.validWeek(item.week)) throw new Error('周次必须是正整数。');
      next.set(item.week,item);
    }
    try { localStorage.setItem(prefix+term, JSON.stringify([...next.values()])); }
    catch (_) { throw new Error('无法写入本机历史，请检查浏览器存储权限和剩余空间，并保留 Excel。'); }
  }

  // 仅接收一周一份的查寝全表。旧表没有日期，只有每周汇总分。
  function parse(fileName, buffer) {
    const X = root.XLSX;
    const book = X.read(buffer,{type:'array'});
    if (book.SheetNames.length !== 1) throw new Error('请提供只有一个工作表的单周全表。');
    const name = book.SheetNames[0], sheet = book.Sheets[name];
    const grid = X.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:true});
    const header = grid.slice(0,30).findIndex(row => {
      const cols = row.map(text);
      return cols.includes('楼栋') && cols.includes('寝室号') && (cols.includes('总分') || cols.includes('寝室得分'));
    });
    if (header < 0) throw new Error('未找到楼栋、寝室号和总分列。');
    const labels = grid[header].map(text);
    const col = label => labels.indexOf(label);
    const legacy = col('检查日期') < 0 && col('个人均分') >= 0 && col('寝室得分') >= 0;
    const title = grid.slice(0,header).flat().map(text).join(' ');
    const full = /查寝全表/.test(name+' '+title+' '+fileName);
    if ((!legacy && (col('检查日期') < 0 || col('总分') < 0)) ||
        (!full && (col('班级') < 0 || col('床位1') < 0)) || /低分筛查|低分统计/.test(name+title)) {
      throw new Error('请选择查寝全表，不能用原始评分表、低分清单或跨周总表。');
    }
    const weeks = new Set(I.weeksIn([fileName,name,title].join(' ')).map(S.weekNumber));
    const rows = [];
    const start = X.utils.decode_range(sheet['!ref']).s;
    const totals = legacy ? col('寝室得分') : col('总分');
    const seen = new Set();
    for (let i=header+1;i<grid.length;i++) {
      const row = grid[i];
      const fail = reason => { throw new Error('第'+(i+start.r+1)+'行'+reason); };
      for (const c of [col('楼栋'),col('寝室号'),totals,col('检查日期')]) {
        if (c < 0) continue;
        const cell = sheet[X.utils.encode_cell({r:start.r+i,c:start.c+c})];
        if (cell?.t === 'e' || (cell?.f && cell.v == null)) fail('存在 Excel 错误或公式没有结果。');
      }
      if (!row.some(v => text(v))) continue;
      const bld = I.building(row[col('楼栋')]), room = root.CORE.normRoom(row[col('寝室号')]);
      if (I.noValue(bld) || !/\d/.test(room)) fail('楼栋或寝室号无效。');
      const raw = row[totals], score = I.noValue(raw) ? null : I.decimal(raw);
      if (score === null && !I.noValue(raw)) fail('总分不是数字，请核对。');
      const dateCell = row[col('检查日期')];
      const date = I.noValue(dateCell) ? '—' : I.calendarDate(dateCell,book.Workbook?.WBProps?.date1904);
      if (!date) fail('检查日期无法识别。');
      const beds = [1,2,3,4].map(n => I.bed(row[col('床位'+n)])?.score ?? null);
      const entry = {bld,room,date,cls:text(row[col('班级')]),score,beds};
      if (legacy && seen.has(S.id(entry))) fail('同寝室出现多条旧版周均分。');
      seen.add(S.id(entry));
      rows.push(entry);
      const week = text(row[col('周次')]);
      if (week) weeks.add(S.weekNumber(week));
    }
    if (!rows.length) throw new Error('没有寝室记录。');
    if (weeks.size > 1 || [...weeks].some(n => !S.validWeek(n))) throw new Error('文件名、标题或明细的周次冲突，请核对。');
    return {week:[...weeks][0] || null,legacy,rows:rows.sort(S.order)};
  }
  root.DORM_ARCHIVE = {terms,read,save,parse,same};
})(globalThis);
