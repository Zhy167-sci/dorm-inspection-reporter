/* Combine the teacher's assigned rooms with the school's per-inspection scores. Only in-scope rows enter reports and history. */
(function (root) {
  'use strict';

  const compare = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const key = (building, room) => root.DORM_INPUT.key(building, room);
  const locationOrder = (a, b) => compare(a.bld, b.bld) || compare(a.room, b.room);
  const knownScore = value => typeof value === 'number' && Number.isFinite(value);
  const sameName = (a, b) => !!a && !!b && root.CORE.normName(a) === root.CORE.normName(b);
  const unique = values => [...new Set(values.filter(Boolean))];

  function membersByRoom(profile) {
    const positions = new Map();
    for (const member of profile.members) {
      const k = key(member.building, member.room);
      if (!positions.has(k)) positions.set(k, [null, null, null, null]);
      positions.get(k)[member.bed - 1] = member;
    }
    return positions;
  }

  function referenceBeds(room) {
    return [0, 1, 2, 3].map(i => {
      const name = room.lastBeds[i];
      if (name) return { bed: i + 1, name, score: null };
      return room.unknownBeds?.includes(i + 1) ? { bed: i + 1, name: '', score: null, unknown: true } : null;
    });
  }

  function prepare(profile, data, week) {
    if (!/^第[1-9]\d*周$/.test(week)) throw new Error('请填写本次报表的周次。');
    if (!profile?.rooms?.length || !Array.isArray(profile.members)) throw new Error('请先确认管理范围。');
    if (!Array.isArray(data?.records) || (!data.records.length && data.emptyInspection !== true)) {
      throw new Error('请先导入可识别的学校评分表。');
    }
    const rooms = new Map(profile.rooms.map(room => [key(room.building, room.room), room]));
    const members = membersByRoom(profile);
    const covered = new Set();
    const checksByRoom = new Map();
    for (const r of data.records) {
      covered.add(key(r.building, ''));
      const k = key(r.building, r.room);
      if (!rooms.has(k)) continue;
      if (!checksByRoom.has(k)) checksByRoom.set(k, []);
      checksByRoom.get(k).push(r);
    }

    const rows = [], issues = [], missingBuildings = new Map();
    const issue = (kind, fingerprint, message) => {
      issues.push({ id: JSON.stringify([week, kind, fingerprint]), kind, message });
    };
    for (const warning of unique(data.warnings || [])) {
      if (!/^未标注周次/.test(warning)) issue('input', warning, warning);
    }
    for (const warning of data.rowWarnings || []) {
      const k = key(warning.building, warning.room);
      if (rooms.has(k)) {
        issue('source-row', [k, warning.source, warning.identity, warning.message],
          warning.building + '－' + warning.room + '（' + warning.source + '）' + warning.message);
      }
    }
    if (data.emptyInspection && !data.records.length) {
      issue('empty-inspection', [...rooms.keys()].sort(), '已识别学校评分表，表中没有检查记录。请核对本周文件，范围内所有寝室将显示「未查到」。');
    } else if (checksByRoom.size === 0) {
      issue('no-match', [...rooms.keys()].sort(), '学校文件中的检查记录与已保存范围没有重合。请核对文件和楼栋编号。本次全表的所有寝室都将显示「未查到」。');
    }
    for (const [k, scopeRoom] of rooms) {
      const checks = checksByRoom.get(k) || [];
      const roomMembers = members.get(k) || [];
      const { building: bld, room } = scopeRoom;
      const cls = unique(scopeRoom.classes || []).join('+');
      const majors = unique(scopeRoom.majors || []);
      const base = { bld, room, cls, majors, checkCount: checks.length };
      const label = bld + '－' + room;
      if (!checks.length) {
        const beds = referenceBeds(scopeRoom);
        rows.push({ ...base, date: '—', beds, roomScore: null, source: '' });
        if (!covered.has(key(bld, ''))) {
          if (!missingBuildings.has(bld)) missingBuildings.set(bld, []);
          missingBuildings.get(bld).push(room);
        } else {
          issue('room-absent', [k, cls, majors, beds], label + ' 没有本周检查记录，寝室和床位得分均标为「未查到」。');
        }
        continue;
      }
      const dates = new Map();
      for (const r of checks) {
        const beds = r.beds.map((b, i) => b ? { bed: i + 1, name: b.name || '', score: b.score } : null);
        const row = { ...base, date: r.date, beds, roomScore: r.roomScore, source: r.source };
        rows.push(row);
        const fingerprint = [k, r.date, r.source, r.roomScore, beds, cls, majors];
        if (!dates.has(r.date)) dates.set(r.date, []);
        dates.get(r.date).push({ source: r.source, fingerprint });
        const changes = [], missing = [];
        if (r.roomScore === null) missing.push('寝室总分');
        beds.forEach((b, i) => {
          const expected = roomMembers[i]?.name || scopeRoom.lastBeds[i];
          if (expected && !sameName(expected, b?.name)) {
            changes.push((i + 1) + '床原为' + expected + '，本次为' + (b ? (b.name || '未署名') : '空床'));
          }
          if (b && !b.name) missing.push((i + 1) + '床姓名');
          if (b && b.score === null) missing.push((i + 1) + '床得分');
        });
        if (changes.length) {
          issue('occupants', [fingerprint, changes], label + ' ' + r.date + ' 的人员与模板有出入（' + changes.join('；') + '）。全表照录学校本次记录。来源：' + r.source);
        }
        if (missing.length) issue('partial', fingerprint, label + ' ' + r.date + ' 的学校原表缺少' + missing.join('、') + '。来源：' + r.source);
      }
      for (const [date, entries] of dates) {
        if (entries.length > 1) {
          issue('same-day', entries.map(e => e.fingerprint), label + ' 在 ' + date + ' 有 ' + entries.length + ' 条检查记录，已逐条列出。来源：' + entries.map(e => e.source).join('；'));
        }
      }
    }
    for (const [bld, missingRooms] of missingBuildings) {
      missingRooms.sort(compare);
      issue('building-absent', [bld, missingRooms], '本周学校文件中没有 ' + bld + ' 栋的有效记录。范围内的 ' + missingRooms.length + ' 间寝室已保留并标为「未查到」（' + missingRooms.join('、') + '）。');
    }
    rows.sort((a, b) => locationOrder(a, b) || compare(a.date, b.date));
    return { week, rows, issues, roomCount: rooms.size, matchedRooms: checksByRoom.size };
  }

  function safePart(value) {
    let s = String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '＿').trim().slice(0, 80).replace(/[. ]+$/, '');
    if (!s) s = '未命名';
    return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s) ? '_' + s : s;
  }

  function folderNames(labels, display) {
    const names = new Map(), used = new Set();
    for (const label of labels) {
      const base = safePart(display(label));
      let name = base, index = 1;
      while (used.has(name.normalize('NFKC').toLowerCase())) name = base + '（' + (++index) + '）';
      used.add(name.normalize('NFKC').toLowerCase());
      names.set(label, name);
    }
    return names;
  }

  function weekFolder(week) {
    const n = Number(week.slice(1, -1)), digits = '零一二三四五六七八九';
    if (n >= 100) return week;
    const tens = Math.floor(n / 10), ones = n % 10;
    return '第' + (tens ? (tens === 1 ? '' : digits[tens]) + '十' : '') + (ones ? digits[ones] : '') + '周';
  }

  function classRows(rows, positions, cls) {
    const output = [];
    for (const row of rows) {
      const members = positions.get(key(row.bld, row.room));
      if (!members?.some(m => m?.className === cls)) continue;
      const beds = members.map((m, i) => {
        if (m?.className !== cls) return null;
        const b = row.beds[i];
        return { bed: i + 1, name: m.name, score: sameName(m.name, b?.name) ? b.score : null };
      });
      output.push({ ...row, beds });
    }
    return output;
  }

  function scopedHistory(history, result, profile) {
    const allowed = new Set(profile.rooms.map(r => key(r.building, r.room)));
    const periods = new Map();
    for (const h of history) {
      if (h?.week === result.week || !/^第[1-9]\d*周$/.test(h?.week) || !Array.isArray(h.rows)) continue;
      const rows = h.rows.filter(r => r && allowed.has(key(r.bld, r.room)) && Array.isArray(r.beds) && r.beds.length === 4);
      if (rows.length) periods.set(h.week, rows);
    }
    periods.set(result.week, result.rows);
    return [...periods.entries()].sort((a, b) => compare(a[0], b[0]));
  }

  function masterSheet(wb, profile, periods) {
    const W = root.WRITER;
    const classes = unique(profile.rooms.flatMap(r => r.classes).concat(profile.members.map(m => m.className))).sort(compare);
    const classBody = classes.map(cls => {
      const rooms = profile.rooms.filter(r => r.classes.includes(cls));
      // Only single-major rooms establish a class's major. Labels in mixed-major rooms do not identify which major belongs to each class.
      const majors = unique(rooms.filter(r => r.majors.length === 1).map(r => r.majors[0]));
      const count = profile.members.filter(m => m.className === cls).length;
      return [cls, majors.length === 1 ? majors[0] : '—', count || '未确认', rooms.length];
    });
    W.writeTable(wb.addWorksheet('班级汇总'), {
      title: '查寝得分　班级名单统计', headers: ['班级', '专业', '已确认人数', '寝室'],
      body: classBody, widths: [20, 18, 14, 10], landscape: false
    });
    const buildings = unique(profile.rooms.map(r => r.building)).sort(compare);
    const buildingBody = buildings.map(bld => [bld, profile.rooms.filter(r => r.building === bld).length,
      profile.members.filter(m => m.building === bld).length || '未确认']);
    W.writeTable(wb.addWorksheet('楼栋汇总'), {
      title: '查寝得分　楼栋名单统计', headers: ['楼栋', '寝室', '已确认人数'], body: buildingBody,
      widths: [14, 12, 14], landscape: false
    });
    const detail = periods.flatMap(([week, rows]) => rows.map(r => [r.bld, r.room, r.cls, week, r.date,
      knownScore(r.roomScore) ? r.roomScore : '未查到']));
    detail.sort((a, b) => compare(a[0], b[0]) || compare(a[1], b[1]) || compare(a[3], b[3]) || compare(a[4], b[4]));
    W.writeTable(wb.addWorksheet('寝室明细'), {
      title: '查寝得分　寝室逐次原始评分', headers: ['楼栋', '寝室号', '班级', '周次', '检查日期', '总分'],
      body: detail, widths: [9, 10, 30, 10, 14, 18], landscape: true
    });
  }

  function lowScores(periods, positions) {
    const students = [], rooms = [];
    for (const [week, rows] of periods) {
      for (const row of rows) {
        const { date, bld, room } = row;
        if (knownScore(row.roomScore) && row.roomScore < 85) {
          rooms.push({ week, date, bld, room, cls: row.cls, score: row.roomScore });
        }
        const members = positions.get(key(bld, room));
        if (!members) continue;
        row.beds.forEach((b, i) => {
          const m = members[i];
          if (m && b && sameName(m.name, b.name) && knownScore(b.score) && b.score < 85) {
            students.push({ week, date, bld, room, bed: i + 1, name: m.name, cls: m.className, score: b.score });
          }
        });
      }
    }
    const chronological = (a, b) => compare(a.week, b.week) || compare(a.date, b.date);
    rooms.sort((a, b) => locationOrder(a, b) || chronological(a, b));
    students.sort((a, b) => locationOrder(a, b) || a.bed - b.bed || chronological(a, b));
    return { students, rooms };
  }

  async function workbook(write) {
    const wb = new root.ExcelJS.Workbook();
    wb.creator = '查寝得分汇总工具';
    write(wb);
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }

  async function exportFull(result) {
    const full = await workbook(wb => root.WRITER.fullSheet(wb, result.week, result.rows));
    return { full, fullName: '查寝全表_' + result.week + '.xlsx' };
  }

  async function exportFiles(profile, result, history = []) {
    const { rows, week } = result;
    const W = root.WRITER, zip = new root.JSZip();
    const base = zip.folder('查寝得分汇总'), folder = base.folder(weekFolder(week));
    const { full, fullName } = await exportFull(result);
    folder.file(fullName, full);
    const positions = membersByRoom(profile);
    const classes = unique(profile.members.map(m => m.className)).sort(compare);
    const classDirs = folderNames(classes, c => c);
    for (const cls of classes) {
      const shortName = safePart(cls.replace(/\d{2,4}级(?=\d+班$)/, ''));
      const selected = classRows(rows, positions, cls);
      folder.folder('按班级分类').folder(classDirs.get(cls)).file(shortName + '_' + week + '.xlsx',
        await workbook(wb => W.classSheet(wb, cls, week, selected)));
    }
    const buildings = unique(rows.map(r => r.bld)).sort(compare);
    const buildingDirs = folderNames(buildings, b => b.replace(/^(\D*)(\d+)$/, (_, p, n) => p + n.padStart(2, '0')) + '楼');
    for (const bld of buildings) {
      const name = buildingDirs.get(bld), selected = rows.filter(r => r.bld === bld);
      folder.folder('按寝室楼分类').folder(name).file(name + '_' + week + '.xlsx',
        await workbook(wb => W.buildingSheet(wb, bld, week, selected)));
    }
    const periods = scopedHistory(history, result, profile);
    base.file('查寝得分总表.xlsx', await workbook(wb => masterSheet(wb, profile, periods)));
    const focus = base.folder('低于85分重点关注'), low = lowScores(periods, positions);
    focus.file('寝室低于85分.xlsx', await workbook(wb => W.lowScoreSheet(wb, 'room', low.rooms)));
    if (classes.length) {
      focus.file('学生低于85分.xlsx', await workbook(wb => W.lowScoreSheet(wb, 'student', low.students)));
    }
    return { full, fullName, zip: await zip.generateAsync({ type: 'uint8array' }), zipName: '查寝得分汇总_' + week + '.zip' };
  }

  root.DORM_REPORT = { prepare, exportFull, exportFiles };
})(globalThis);
