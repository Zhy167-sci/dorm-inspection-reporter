/* Import files locally in the browser. Keep evidence of room and student assignments in the reporting scope. Read this week's scores only from the selected score files. */
(function (root) {
  'use strict';
  const C = root.CORE;
  const text = C.toText;
  const clean = value => text(value).replace(/\s/g, '');
  const basename = path => String(path).split(/[\\/]/).pop();
  const noValue = value => /^(?:|[-—–]+|未查到|未查|未检查|未查寝|无记录)$/.test(clean(value));
  const simpleBuilding = /^(?:[A-Z]+[- ]?)?\d+(?:号楼|楼|栋)?$/i;
  const auxiliary = /查寝得分总表|跨周总表|低分|低于\s*\d+\s*分|(?:^|[/\\])总表(?:\.|$)/;
  const summarySheet = /^(班级汇总|楼栋汇总|寝室明细)$/;
  const lowScoreList = /低分|低于\s*\d+\s*分/;
  const spreadsheet = /\.xlsx?$/i;
  const numberedCopy = /\s*[（(]\d+[)）](?=\.xlsx?$)/i;
  const excelError = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!|ERROR!)$/i;

  function building(value) {
    const v = clean(value).toUpperCase().replace(/(?:号楼|楼栋|栋|楼)$/, '');
    const m = /^([A-Z]*)-?(\d+)$/.exec(v);
    return m ? m[1] + String(Number(m[2])) : v;
  }
  function key(bld, room) { return building(bld) + '#' + C.normRoom(room); }

  function weeksIn(value) {
    return Array.from(text(value).matchAll(/第\s*([0-9零一二三四五六七八九十]+)\s*周/g),
      m => '第' + C.cnToInt(m[1]) + '周');
  }
  function decideWeek(weeks, warnings) {
    if (weeks.size > 1) throw new Error('同时识别到多个周次（' + [...weeks].join('、') + '）。请选择同一周的文件。');
    if (!weeks.size) warnings.push('未标注周次，请核对并填写周次。');
    return [...weeks][0] || '';
  }

  async function spreadsheets(files) {
    const books = [];
    for (const f of files || []) {
      const name = f.webkitRelativePath || f.path || f.name;
      const buffer = f.buffer != null ? f.buffer : await f.arrayBuffer();
      if (spreadsheet.test(name)) {
        books.push({ name, buffer });
      } else if (/\.zip$/i.test(name)) {
        let zip;
        try {
          zip = await root.JSZip.loadAsync(buffer, {
            decodeFileName: bytes => {
              try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
              catch (_) { return new TextDecoder('gb18030').decode(bytes); }
            },
          });
        } catch (err) { throw new Error(name + '：无法打开 ZIP。' + err.message); }
        let found = 0;
        for (const item of Object.values(zip.files)) {
          if (item.dir || /(?:^|[\\/])(?:__MACOSX[\\/]|~\$|\._)/.test(item.name) || !spreadsheet.test(item.name)) continue;
          books.push({ name: name + '/' + item.name, buffer: await item.async('uint8array') });
          found++;
        }
        if (!found) throw new Error(name + '：ZIP 内未发现 Excel 文件。');
      } else { throw new Error(name + '：请选择 .xls、.xlsx 或含 Excel 的 .zip。'); }
    }
    if (!books.length) throw new Error('请选择 Excel 文件或周 ZIP。');
    return books;
  }

  const aliases = {
    building: ['楼栋', '楼号', '宿舍楼', '楼栋号', '寝室楼', '楼'],
    room: ['寝室号', '宿舍号', '房间号', '寝室', '宿舍'],
    score: ['寝室得分', '宿舍得分', '寝室分数', '总分'],
    date: ['检查日期', '查寝日期', '检查时间', '日期'],
    classes: ['班级', '所属班级'], majors: ['专业', '所属专业'], week: ['周次', '检查周次'],
  };
  function columns(rows) {
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const labels = (rows[i] || []).map(clean);
      const col = { header: i };
      for (const [name, names] of Object.entries(aliases)) {
        col[name] = names.map(alias => labels.indexOf(alias)).find(index => index >= 0) ?? -1;
      }
      col.beds = [1, 2, 3, 4].map(n => labels.findIndex(v =>
        v === '床位' + n || v === '床位' + n + '号' || v === n + '号床' || v === '床' + n));
      if (col.room >= 0 && col.score >= 0 && col.beds.every(n => n >= 0)) return col;
    }
    return null;
  }
  function readBook(file) {
    try { return root.XLSX.read(file.buffer, { type: 'array' }); }
    catch (err) { throw new Error(file.name + '：Excel 文件无法读取。' + err.message); }
  }
  function sheetRows(wb, sheet) {
    return root.XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true, defval: '', blankrows: true });
  }
  function restoreExcelErrors(ws, rows, start) {
    // SheetJS converts error cells to empty strings by default, which would make formula errors look like missed inspections.
    for (const address in ws) {
      const cell = ws[address];
      if (cell?.t !== 'e') continue;
      const pos = root.XLSX.utils.decode_cell(address);
      if (rows[pos.r - start.r]) rows[pos.r - start.r][pos.c - start.c] = cell.w || '#ERROR!';
    }
  }
  function preamble(rows, col) {
    return rows.slice(0, col.header).flat().map(text).filter(Boolean).join(' ');
  }
  function addWeeks(set, value) { for (const week of weeksIn(value)) set.add(week); }

  function calendarDate(value, date1904) {
    if (typeof value === 'number' && value > 0) {
      if (/^\d{8}$/.test(String(value))) return calendarDate(String(value), false);
      const d = root.XLSX.SSF.parse_date_code(value, { date1904 });
      return d ? calendarDate(d.y + '-' + d.m + '-' + d.d, false) : '';
    }
    const match = text(value).match(/(?:^|[^\d])(\d{4})(?:[-/.年](\d{1,2})[-/.月](\d{1,2})日?|(\d{2})(\d{2}))(?!\d)/);
    if (!match) return '';
    const y = Number(match[1]), m = Number(match[2] || match[4]), d = Number(match[3] || match[5]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d
      ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : '';
  }
  function decimal(value) {
    const token = text(value).replace(/−/g, '-');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) return null;
    const n = Number(token);
    return Number.isFinite(n) ? n : null;
  }
  function bed(value, onError) {
    if (noValue(value) || /^(空床|空床位|无人)$/.test(clean(value))) return null;
    const v = text(value);
    if (excelError.test(v)) {
      if (onError) onError(v);
      return { name: '', score: null };
    }
    const missing = /^(.*?)\s*(?:未查到|未查|无成绩|缺分)$/.exec(v);
    // Accept both “张三 80” and “张三80”. Validate the entire numeric suffix so a malformed decimal cannot yield a partial score.
    const tail = /^(.*?)\s+([+−.\d-][^\s]*)$/.exec(v) ||
      /^(.*?)([+−.\d-]+(?:[eE][+\d-]+)?分?)$/.exec(v) ||
      /^(.*?)\s*(待核(?:实)?|待确认|无效|错误|NaN|N\/A|[?？]+)$/i.exec(v);
    let name = v, score = null;
    if (missing) {
      name = missing[1];
    } else if (tail) {
      name = tail[1];
      score = decimal(tail[2].replace(/分$/, ''));
      if (score === null && onError) onError(tail[2]);
    }
    name = C.normName(name);
    return { name: name === '未署名' ? '' : name, score };
  }
  function roomId(value) {
    const v = C.normRoom(value);
    return /\d/.test(v) ? v : '';
  }
  function labels(value) {
    return noValue(value) ? [] : text(value).split(/[+、,，;；\n]/).map(v => v.trim()).filter(Boolean);
  }
  function classTitle(fileName, sheet, rows, col) {
    if (col.building < 0 || col.classes >= 0 || col.majors >= 0) return '';
    const title = text(rows[0]?.[0]);
    const m = title.match(/^(.+?班)\s*(?:查寝|寝室|宿舍|卫生|得分|$)/);
    if (m) return m[1].trim();
    const parts = fileName.split(/[\\/]/);
    const idx = parts.lastIndexOf('按班级分类');
    if (idx >= 0 && idx < parts.length - 2 && parts[idx + 1].trim()) return parts[idx + 1].trim();
    if (/班$/.test(sheet)) return sheet;
    const name = basename(fileName).match(/^(.+?班)[_-]第.+周\.xlsx?$/i);
    return name ? name[1] : '';
  }
  function newRoom(bld, room) {
    return { building: bld, room, classes: [], majors: [], lastBeds: [null, null, null, null], unknownBeds: [1, 2, 3, 4] };
  }
  function addLabels(dest, names) { for (const name of names) if (!dest.includes(name)) dest.push(name); }

  async function readScope(files) {
    const warnings = [], weeks = new Set(), full = new Map(), fromClasses = new Map();
    const evidence = new Map(), latest = new Map(), disputedBeds = new Map();
    for (const file of await spreadsheets(files)) {
      if (lowScoreList.test(basename(file.name))) continue;
      const wb = readBook(file);
      // A school may name a room-by-room detail sheet “总表”. Check the actual headers to decide whether it can be used.
      const summaryBook = auxiliary.test(basename(file.name));
      let known = summaryBook;
      for (const sheet of wb.SheetNames) {
        if (lowScoreList.test(sheet)) { known = true; continue; }
        const rows = sheetRows(wb, sheet);
        if (!rows.some(r => r.some(v => text(v)))) continue;
        const col = columns(rows);
        if (!col) {
          if (summaryBook || summarySheet.test(sheet) || auxiliary.test(sheet)) { known = true; continue; }
          warnings.push(file.name + ' / ' + sheet + '：未识别为范围明细页。'); continue;
        }
        if (col.building < 0) { known = true; warnings.push(file.name + ' / ' + sheet + '：单栋表未作为范围证据。'); continue; }
        const cls = classTitle(file.name, sheet, rows, col);
        const isFull = !cls && (col.classes >= 0 || /查寝全表/.test(sheet + basename(file.name) + text(rows[0]?.[0])));
        if (!cls && !isFull) continue;
        known = true;
        addWeeks(weeks, file.name + ' ' + sheet + ' ' + preamble(rows, col));
        for (let i = col.header + 1; i < rows.length; i++) {
          const row = rows[i], room = roomId(row[col.room]);
          if (!room) continue;
          addWeeks(weeks, row[col.week]);
          const bld = building(row[col.building]);
          if (!bld) throw new Error(file.name + ' / ' + sheet + ' 第' + (i + 1) + '行缺少楼栋。');
          const k = key(bld, room), map = isFull ? full : fromClasses;
          if (!map.has(k)) map.set(k, newRoom(bld, room));
          const dst = map.get(k), names = col.beds.map(c => bed(row[c])?.name || null);
          addLabels(dst.classes, isFull ? labels(row[col.classes]) : [cls]);
          if (isFull) {
            addLabels(dst.majors, labels(row[col.majors]));
            const date = calendarDate(row[col.date], wb.Workbook?.WBProps?.date1904);
            const unknown = col.beds.map((c, idx) => !names[idx] && !/^(空床|空床位|无人)$/.test(clean(row[c])) ? idx + 1 : 0).filter(Boolean);
            if (!latest.has(k) || date > latest.get(k)) {
              dst.lastBeds = names;
              dst.unknownBeds = unknown;
              latest.set(k, date);
              disputedBeds.set(k, new Set());
            } else if (date === latest.get(k)) {
              for (let idx = 0; idx < 4; idx++) {
                if (dst.lastBeds[idx] === names[idx] && dst.unknownBeds.includes(idx + 1) === unknown.includes(idx + 1)) continue;
                dst.lastBeds[idx] = null;
                if (!dst.unknownBeds.includes(idx + 1)) dst.unknownBeds.push(idx + 1);
                disputedBeds.get(k).add(idx + 1);
                warnings.push(k + ' ' + (idx + 1) + '床：最新日期有不一致的全表床位记录，请核实。');
              }
            }
          } else {
            names.forEach((name, idx) => {
              if (!name) return;
              const pos = k + '#' + (idx + 1);
              if (!evidence.has(pos)) evidence.set(pos, new Map());
              evidence.get(pos).set(JSON.stringify([cls, name]), { building: bld, room, bed: idx + 1, name, className: cls });
            });
          }
        }
      }
      if (!known) throw new Error(file.name + '：无法识别为上周查寝全表或可确认班级的明细表。');
    }
    const rooms = full.size ? full : fromClasses;
    if (!rooms.size) throw new Error('未找到有效的上周全表或班级明细。总表和低分名单无法恢复完整管理范围。');
    const sourceWeek = decideWeek(weeks, warnings), members = [];
    for (const matches of evidence.values()) {
      const m = matches.values().next().value, k = key(m.building, m.room);
      if (!rooms.has(k)) { warnings.push(k + '：班级明细在所选全表范围之外，未纳入。'); continue; }
      if (matches.size !== 1) { warnings.push(k + ' ' + m.bed + '床：班级表有相互冲突的姓名或班级，未确证。'); continue; }
      const r = rooms.get(k);
      if (full.size && (disputedBeds.get(k)?.has(m.bed) || (r.classes.length && !r.classes.includes(m.className)) ||
          (!r.unknownBeds.includes(m.bed) && r.lastBeds[m.bed - 1] !== m.name))) {
        warnings.push(k + ' ' + m.bed + '床：班级明细与全表的班级或最新床位记录不一致。已分别保留班表成员和全表原格，请核实。');
      }
      members.push(m);
      addLabels(r.classes, [m.className]);
      if (!full.size) {
        r.lastBeds[m.bed - 1] = m.name;
        r.unknownBeds = r.unknownBeds.filter(bedNo => bedNo !== m.bed);
      }
    }
    if (!members.length) warnings.push('未发现能确证个人归属的班级明细。全表仅提供房间范围和上周床位参考。');
    return { version: 1, sourceWeek, rooms: [...rooms.values()], members, warnings };
  }

  function buildingFromSheet(fileName, sheet, intro) {
    const name = basename(fileName).replace(/\.xlsx?$/i, '').split('_')[0];
    const title = intro.match(/(?:^|\s)([A-Z]*\d+)\s*(?:号楼|栋|楼)/i);
    if (simpleBuilding.test(name)) return building(name);
    if (simpleBuilding.test(sheet)) return building(sheet);
    return title ? building(title[1]) : '';
  }
  function rosterHeader(rows) {
    return rows.slice(0, 30).some(r => {
      const h = r.map(clean);
      return h.includes('学号') && (h.includes('姓名') || h.includes('学生姓名'));
    });
  }
  function sameBytes(a, b) {
    const left = a instanceof Uint8Array ? a : new Uint8Array(a);
    const right = b instanceof Uint8Array ? b : new Uint8Array(b);
    return left.length === right.length && left.every((value, i) => value === right[i]);
  }

  async function readWeek(files) {
    const warnings = [], rowWarnings = [], weeks = new Set(), records = [], seen = [];
    let scoreSheets = 0, skippedDates = 0, missingBuildings = 0, missingRooms = 0, unknownSheets = 0;
    for (const file of await spreadsheets(files)) {
      if (lowScoreList.test(basename(file.name))) { warnings.push(basename(file.name) + '：已跳过低分名单。'); continue; }
      const wb = readBook(file), batch = [], localWarnings = [];
      const summaryBook = auxiliary.test(basename(file.name));
      let recognized = summaryBook, omitted = 0, unlocated = 0, unidentified = 0;
      for (const sheet of wb.SheetNames) {
        if (lowScoreList.test(sheet)) { recognized = true; continue; }
        const rows = sheetRows(wb, sheet);
        const ws = wb.Sheets[sheet];
        if (!ws['!ref']) continue;
        const start = root.XLSX.utils.decode_range(ws['!ref']).s;
        restoreExcelErrors(ws, rows, start);
        if (!rows.some(r => r.some(v => text(v)))) continue;
        const col = columns(rows);
        if (!col && rosterHeader(rows)) { recognized = true; warnings.push(file.name + ' / ' + sheet + '：名单不含本周查寝成绩。'); continue; }
        if (!col) {
          if (summaryBook || summarySheet.test(sheet) || auxiliary.test(sheet)) { recognized = true; continue; }
          unknownSheets++;
          warnings.push(file.name + ' / ' + sheet + '：未识别为含四个床位的评分页。'); continue;
        }
        recognized = true;
        const intro = preamble(rows, col);
        const className = classTitle(file.name, sheet, rows, col);
        if (className || /按寝室楼分类|按班级分类/.test(file.name)) {
          warnings.push(file.name + ' / ' + sheet + '：分类成品不作为学校原始成绩。'); continue;
        }
        const isPriorAverage = col.building >= 0 && col.date < 0 && rows[col.header].map(clean).includes('个人均分')
          && /查寝全表|寝室均分/.test(sheet + intro + basename(file.name));
        if (isPriorAverage) throw new Error(file.name + ' / ' + sheet + '：这是周平均成品，无法恢复每次原分，请选择学校原始评分。');
        const bld = col.building >= 0 ? '' : buildingFromSheet(file.name, sheet, intro);
        if (col.building < 0 && !bld) {
          unknownSheets++;
          warnings.push(file.name + ' / ' + sheet + '：未能从评分表或文件名识别楼栋，已跳过这张工作表。');
          continue;
        }
        scoreSheets++;
        addWeeks(weeks, file.name + ' ' + sheet + ' ' + intro);
        const nameDate = calendarDate(basename(file.name)), titleDate = calendarDate(intro);
        if (nameDate && titleDate && nameDate !== titleDate) {
          warnings.push(file.name + ' / ' + sheet + '：文件名与标题日期不一致，无逐行日期时采用文件名日期 ' + nameDate + '。');
        }
        for (let i = col.header + 1; i < rows.length; i++) {
          const row = rows[i], room = roomId(row[col.room]);
          if (!room || excelError.test(text(row[col.room]))) {
            if (row.some(v => text(v))) unidentified++;
            continue;
          }
          addWeeks(weeks, row[col.week]);
          const rowBuilding = bld || building(row[col.building]);
          if (noValue(rowBuilding) || excelError.test(rowBuilding)) { unlocated++; continue; }
          const scoreCell = row[col.score], dateCell = row[col.date];
          const problems = [];
          const beds = col.beds.map((c, idx) => bed(row[c], token => problems.push(
            (idx + 1) + '床的得分「' + token + '」无法解析，已保留姓名并将该床分数记为缺失')));
          if (noValue(scoreCell) && !problems.length && !beds.some(b => b?.score != null) && noValue(dateCell)) { omitted++; continue; }
          const location = file.name + ' / ' + sheet + ' 第' + (start.r + i + 1) + '行';
          const rowDate = calendarDate(dateCell, wb.Workbook?.WBProps?.date1904);
          const date = noValue(dateCell) ? nameDate || titleDate : rowDate;
          const roomScore = noValue(scoreCell) ? null : decimal(scoreCell);
          if (roomScore === null && !noValue(scoreCell)) {
            problems.push('寝室总分「' + text(scoreCell) + '」无法解析，已记为缺失');
          }
          if (!date) {
            skippedDates++;
            problems.push(noValue(dateCell) ? '没有有效检查日期，已跳过该行' :
              '检查日期「' + text(dateCell) + '」无效，已跳过该行');
          }
          if (problems.length) {
            const identity = JSON.stringify([rowBuilding, room, text(dateCell), date, text(scoreCell), col.beds.map(c => text(row[c]))]);
            localWarnings.push({ building: rowBuilding, room, source: location, message: problems.join('；'), identity });
          }
          if (!date) continue;
          batch.push({ building: rowBuilding, room, date, roomScore, beds, source: location });
        }
        // In the school's per-building files, the first sheet contains the official scores. Later sheets may be outdated copies.
        if (col.building < 0 && simpleBuilding.test(basename(file.name).split('_')[0]) && sheet === wb.SheetNames[0]) break;
      }
      if (!recognized) throw new Error(file.name + '：未找到有效评分表头，请检查楼栋、寝室号、床位1～4和总分／寝室得分。');
      if (unlocated) warnings.push(file.name + '：有 ' + unlocated + ' 行缺少楼栋，无法定位管理范围，已跳过。');
      if (unidentified) warnings.push(file.name + '：有 ' + unidentified + ' 行未识别出寝室号，已跳过。');
      if (omitted) warnings.push(file.name + '：已跳过 ' + omitted + ' 条未查或空白占位。');
      missingBuildings += unlocated;
      missingRooms += unidentified;
      const signature = JSON.stringify([batch.map(r => [r.building, r.room, r.date, r.roomScore, r.beds]), localWarnings.map(w => w.identity)]);
      const canonicalName = basename(file.name).replace(numberedCopy, '').toLowerCase();
      const duplicate = seen.find(old => old.signature === signature &&
        (old.canonicalName === canonicalName || sameBytes(old.buffer, file.buffer)));
      if (duplicate) { warnings.push(file.name + '：已跳过与 ' + duplicate.name + ' 相同的评分副本。'); continue; }
      if (seen.some(old => old.canonicalName === canonicalName)) warnings.push(file.name + '：发现同名或副本文件含不同记录，已分别保留，请核对场次与修订版本。');
      seen.push({ canonicalName, signature, name: file.name, buffer: file.buffer });
      for (const r of batch) records.push(r);
      for (const warning of localWarnings) rowWarnings.push(warning);
    }
    const week = decideWeek(weeks, warnings);
    // A report with zero records is valid only if all recognized score sheets are empty or contain only missed-inspection placeholders.
    const emptyInspection = !records.length && scoreSheets > 0 && !skippedDates && !missingBuildings && !missingRooms && !unknownSheets;
    if (!records.length && !emptyInspection) {
      const reasons = [];
      if (skippedDates) reasons.push(skippedDates + ' 行缺少有效检查日期');
      if (missingBuildings) reasons.push(missingBuildings + ' 行缺少楼栋');
      if (missingRooms) reasons.push(missingRooms + ' 行缺少有效寝室号');
      if (unknownSheets) reasons.push(unknownSheets + ' 张工作表无法识别');
      throw new Error('未找到本周有效原始检查记录。' + (reasons.length ? reasons.join('，') + '。' : '') +
        '请提供楼栋评分表或含四个床位的合并评分明细。');
    }
    return { week, records, warnings, rowWarnings, emptyInspection };
  }
  async function rosterSheets(files) {
    const sheets = [];
    for (const book of await spreadsheets(files)) {
      const wb = readBook(book);
      for (const name of wb.SheetNames) {
        const rows = sheetRows(wb, name);
        if (rows.some(row => row.some(v => text(v)))) {
          const ws = wb.Sheets[name];
          const start = root.XLSX.utils.decode_range(ws['!ref']).s;
          // Propagate only vertically merged cells. An ordinary blank building needs review.
          for (const {s,e} of ws['!merges'] || []) {
            if (s.c !== e.c || s.r === e.r) continue;
            const col = s.c - start.c;
            const value = rows[s.r - start.r]?.[col];
            if (!text(value)) continue;
            for (let r = s.r + 1; r <= e.r && r - start.r < rows.length; r++) rows[r-start.r][col] = value;
          }
          sheets.push({source: book.name + ' / ' + name, rows, offset: start.r, scoreSheet: !!columns(rows)});
        }
      }
    }
    if (!sheets.length) throw new Error('名单中没有可读取的数据。');
    return sheets;
  }
  root.DORM_INPUT = { readScope, readWeek, rosterSheets, building, newRoom, key, weeksIn, calendarDate, decimal, noValue, bed };
})(globalThis);
