// 纯计算模块。先把新旧全表转换成相同的行结构，再按楼栋和房号统计。
(function (root) {
  'use strict';
  const input = root.DORM_INPUT;
  const compare = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const id = r => input.key(r.bld, r.room);
  const label = r => r.bld + '-' + r.room;
  const valid = r => Number.isFinite(r.score);
  const low = (r, limit) => valid(r) && r.score < limit;
  const order = (a,b) => compare(a.bld,b.bld) || compare(a.room,b.room) || compare(a.date,b.date);
  const weekNumber = week => Number(String(week).replace(/^第|周$/g, ''));
  const validWeek = n => Number.isSafeInteger(n) && n >= 1;
  // 统计不需要学生姓名。床位只保留数字，方便回看原始成绩。
  function snapshot(report) {
    const rows = report.rows.map(r => ({
      bld: input.building(r.bld), room: root.CORE.normRoom(r.room), date: r.date || '—',
      cls: r.cls || '', score: r.roomScore, beds: r.beds.map(b => b?.score ?? null)
    })).sort(order);
    return {week: weekNumber(report.week), legacy: false, rows};
  }
  function summarize(rows, limit) {
    const scored = rows.filter(valid);
    const lows = scored.filter(r => low(r,limit));
    const scores = scored.map(r => r.score);
    const count = scored.length;
    return {
      count, lows: lows.length, lowWeeks: new Set(lows.map(r => r.week)).size,
      rate: count ? lows.length / count : null,
      average: count ? scores.reduce((a,b) => a+b,0)/count : null,
      min: count ? scores.reduce((a,b) => Math.min(a,b)) : null
    };
  }
  // 同周多次复查逐条计数，低分周数用 Set 去重。缺查行保留在档案里。
  function group(weeks, limit) {
    const rooms = new Map();
    for (const {week,legacy,rows} of [...weeks].sort((a,b) => a.week-b.week)) {
      for (const row of rows) {
        const key = id(row);
        if (!rooms.has(key)) rooms.set(key, {key, bld:row.bld, room:row.room, rows:[]});
        rooms.get(key).rows.push({...row,week,legacy});
      }
    }
    return Array.from(rooms.values(), room => ({...room,...summarize(room.rows,limit)})).sort(order);
  }
  // 缺周按区间显示，统计到第 N 周也无需遍历空缺的每个周次。
  function gaps(weeks, start, end) {
    let next = start;
    const gaps = [];
    for (const week of [...weeks, end + 1]) {
      if (week > next) gaps.push(week === next+1 ? String(next) : next + '–' + (week-1));
      next = week+1;
    }
    return gaps.join('、');
  }
  root.DORM_STATS = {id,label,valid,low,compare,order,weekNumber,validWeek,snapshot,summarize,group,gaps};
})(globalThis);
