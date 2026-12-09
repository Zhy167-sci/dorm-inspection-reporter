(function (root) {
  'use strict';
  const { toText, normRoom, normName } = root.CORE;
  const { building, newRoom, key } = root.DORM_INPUT;
  const names = {
    room: ['寝室号','宿舍号','房间号','寝室','宿舍','住宿地址','宿舍地址','寝室地址','宿舍编号','房号','房间'],
    building: ['楼栋','宿舍楼栋','宿舍楼','寝室楼','公寓楼','楼号','楼栋号','楼宇','楼'],
    name: ['姓名','学生姓名','学生名字'], classes: ['班级','行政班','所属班级','行政班级'],
    bed: ['床号','床位','床位号','床位编号']
  };
  const titles = {room: '寝室号或完整地址', building: '楼栋', name: '姓名', classes: '班级', bed: '床号'};
  const clean = v => toText(v).replace(/\s/g, '');
  function headings(row) {
    return Object.fromEntries(Object.entries(names).map(([field, list]) =>
      [field, row.findIndex(v => list.includes(clean(v)))]));
  }
  const signature = row => JSON.stringify(row.map(clean));
  function configure(sheet, header, saved) {
    const row = sheet.rows[header] || [];
    sheet.header = header;
    sheet.map = headings(row);
    const cached = saved[signature(row)];
    for (const field of Object.keys(names)) {
      const pos = cached?.[field];
      if (Number.isInteger(pos) && pos >= -1 && pos < row.length) sheet.map[field] = pos;
    }
    sheet.fixes = new Map();
  }
  function setup(sheet, saved) {
    let best = -1, header = 0;
    for (let i = 0; i < Math.min(40,sheet.rows.length); i++) {
      const row = sheet.rows[i], cols = headings(row);
      const score = Object.values(cols).filter(n => n >= 0).length * 2 + (cols.room >= 0 ? 3 : 0)
        + (row.filter(clean).length >= 2 ? 1 : 0) + (saved[signature(row)] ? 20 : 0);
      if (score > best) { best = score; header = i; }
    }
    configure(sheet, header, saved);
    sheet.included = !sheet.scoreSheet;
    return sheet;
  }
  function address(block, cell) {
    const addr = toText(cell).replace(/[－—–_]/g, '-').trim();
    const provided = building(block);
    const joined = /^(.+?)(?:号楼|楼栋|栋|楼)\s*[-/／]?\s*([A-Z]?\d+[A-Z]?)(?:宿舍|寝室|室)?$/i.exec(addr)
      || /^([A-Z]*\d+)\s*[-/／\s]\s*([A-Z]?\d+[A-Z]?)(?:寝室|室)?$/i.exec(addr);
    let bld = provided, room = addr;
    if (joined) {
      const embedded = building(joined[1]);
      if (provided && embedded !== provided) return null;
      bld = embedded;
      room = joined[2];
    }
    if (!bld || /^(?:无|待定|未知|未分配|[-—/]+)$/.test(bld) || /[#；;,，、]/.test(bld)) return null;
    if (!/^[A-Z]?\d+[A-Z]?(?:寝室|室)?$/i.test(room)) return null;
    return {building: bld, room: normRoom(room)};
  }
  function collect(sheets) {
    const rooms = new Map(), problems = [], skipped = [], warnings = [], claims = new Map();
    for (const sheet of sheets.filter(s => s.included)) {
      const {map, rows, header, source} = sheet;
      const selected = Object.values(map).filter(n => n >= 0);
      if (map.room < 0 || new Set(selected).size !== selected.length) {
        throw new Error(source + '：请选择寝室所在列，每一列只对应一种信息。');
      }
      for (let i = header + 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row.some(v => toText(v)) || signature(row) === signature(rows[header])) continue;
        const where = source + ' 第' + (sheet.offset + i + 1) + '行';
        const fix = sheet.fixes.get(i);
        if (fix?.skip) { skipped.push(where + ' 已忽略' + (fix.reason ? '：' + fix.reason : '')); continue; }
        const raw = toText(row[map.room]), person = normName(row[map.name]);
        const dest = fix ? address(fix.building, fix.room) : address(row[map.building], raw);
        if (!dest) {
          problems.push({sheet, i, where, person, raw, block: toText(row[map.building])});
          continue;
        }
        const k = key(dest.building, dest.room);
        if (!rooms.has(k)) rooms.set(k, newRoom(dest.building, dest.room));
        const room = rooms.get(k), cls = toText(row[map.classes]);
        if (cls && !room.classes.includes(cls)) room.classes.push(cls);
        const bed = /^(?:床位?)?([1-4])(?:号?床|号)?$/.exec(clean(row[map.bed]));
        if (person && bed) {
          const pos = k + '#' + bed[1];
          if (!claims.has(pos)) claims.set(pos, {room, index: Number(bed[1])-1, people: new Set()});
          claims.get(pos).people.add(person);
        }
      }
    }
    for (const {room, index, people} of claims.values()) {
      if (people.size === 1) {
        room.lastBeds[index] = [...people][0];
        room.unknownBeds = room.unknownBeds.filter(n => n !== index+1);
      } else warnings.push(key(room.building,room.room) + ' ' + (index+1) + '床有多个姓名，床位归属待核。');
    }
    return {profile: {version: 1, sourceWeek: '', rooms: [...rooms.values()], members: [], warnings, skipped}, problems};
  }
  root.DORM_ROSTER = {titles, signature, setup, configure, collect};
})(globalThis);
