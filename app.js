(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const prefix = 'cn.dorm.report.v1.';
  const registryKey = prefix + 'ranges';
  const tempValues = new Map();
  const storageErrors = new Map();
  let active = null;
  let registry = { activeId: '', entries: [] };
  let candidate = null;
  let candidateEvidence = '';
  let candidateNotes = {};
  let importingScope = false;
  let scopeToken = 0;
  let fileToken = 0;
  let exportToken = 0;
  let weekData = null;
  let result = null;
  let reviews = {};
  let urls = [];

  function message(id, content = '', error = false) {
    const target = $(id);
    target.textContent = content;
    target.classList.toggle('error', error);
  }

  function showStorageProblem(key, problem) {
    if (problem) storageErrors.set(key, problem);
    else storageErrors.delete(key);
    const box = $('storage-status');
    box.textContent = [...new Set(storageErrors.values())].join(' ');
    box.hidden = storageErrors.size === 0;
  }

  function getLocal(key, fallback, label) {
    if (tempValues.has(key)) return tempValues.get(key);
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch (error) {
      showStorageProblem(key, label + '读取失败。请检查浏览器的本地存储权限。');
      return fallback;
    }
  }

  function putLocal(key, value, label) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      tempValues.delete(key);
      showStorageProblem(key, '');
      return true;
    } catch (error) {
      tempValues.set(key, value);
      showStorageProblem(key, label + '未能写入本地存储，仅在本次打开期间可用。请检查浏览器存储权限或剩余空间。');
      return false;
    }
  }

  function validProfile(profile) {
    return profile && profile.version === 1 && Array.isArray(profile.rooms)
      && profile.rooms.length > 0 && Array.isArray(profile.members);
  }

  function restoreRange() {
    const saved = getLocal(registryKey, registry, '管理范围');
    if (saved && Array.isArray(saved.entries)) {
      registry = { activeId: saved.activeId, entries: saved.entries.filter(entry =>
        entry && typeof entry.id === 'string' && validProfile(entry.profile)) };
      active = registry.entries.find(entry => entry.id === registry.activeId) || null;
    }
    paintActiveScope();
    paintScopeReview();
    $('scope-panel').open = !active;
  }

  function scopeKey(profile) {
    // 房间与有依据的人员归属定义范围。上周日期、桌面文件名和室友姓名可以变化。
    const sorted = values => values.map(value => JSON.stringify(value)).sort();
    const rooms = sorted(profile.rooms.map(r =>
      [r.building, r.room, [...(r.classes || [])].sort(), [...(r.majors || [])].sort()]));
    const members = sorted(profile.members.map(m => [m.building, m.room, m.bed, m.name, m.className]));
    return JSON.stringify([rooms, members]);
  }

  function summarize(profile) {
    const buildings = new Map();
    for (const room of profile.rooms) buildings.set(room.building, (buildings.get(room.building) || 0) + 1);
    const parts = [...buildings].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-CN', {numeric: true}))
      .map(([building, count]) => building + '栋 ' + count + ' 间');
    return profile.rooms.length + ' 间寝室，已确认 ' + profile.members.length + ' 个本班床位。' + parts.join('、') + '。';
  }

  function evidence(profile) {
    const classes = [...new Set(profile.members.map(m => m.className).filter(Boolean))].sort();
    return classes.length ? '可生成班级表和个人低分表的班级：' + classes.join('、') + '。'
      : '仅确认寝室范围，可导出全表、楼栋表和寝室低分表。生成班级表和个人低分表需要能确认学生及床位的上周班级表。';
  }

  function scopeIssueMessages(profile) {
    // 输入层的记录级问题都有房间位置；未识别的明细页也需要教师判断。
    return [...new Set(profile?.warnings || [])].filter(msg =>
      /^[^：\s]+#[^：\s]+(?:\s|：)/.test(msg) || msg.includes('未识别为范围明细页'));
  }

  async function scopeEvidenceId(inputs) {
    // 某床的两个冲突姓名可能被读取层剔除，单凭房号或相同提示不能复用旧说明。
    const digest = globalThis.crypto?.subtle;
    if (digest) {
      try {
        const parts = await Promise.all(inputs.map(async file => {
          const bytes = new Uint8Array(await digest.digest('SHA-256', file.buffer));
          return JSON.stringify([file.name, Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')]);
        }));
        const key = new Uint8Array(await digest.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts.sort()))));
        return Array.from(key, b => b.toString(16).padStart(2, '0')).join('');
      } catch (error) { /* 无法比对证据时，作为全新的模板处理。 */ }
    }
    return 'import-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function scopeNotesKey(entryId, evidenceId) {
    return prefix + entryId + '.scope-notes.' + (evidenceId || 'legacy');
  }

  function paintScopeReview() {
    const profile = importingScope ? candidate : active?.profile;
    const items = scopeIssueMessages(profile).map(msg => ({ id: msg, message: msg }));
    $('scope-review').hidden = !items.length;
    const list = $('scope-issues');
    list.replaceChildren();
    if (!items.length) return;
    $('scope-review-title').textContent = importingScope ? '核对上周成品' : '已保存范围的核对记录';
    $('scope-review-hint').textContent = importingScope
      ? '可标记已知悉或填写原因，确认范围时一并保存。'
      : '可查看或修改说明。修改后自动保存。';
    const key = importingScope ? '' : scopeNotesKey(active.id, active.scopeEvidence);
    const notes = importingScope ? candidateNotes : getLocal(key, {}, '范围核对说明');
    fillIssueList(list, items, notes || {}, '已知悉／忽略', (id, ignored, reason) => {
      if (importingScope) {
        candidateNotes = updatedNote(candidateNotes, id, ignored, reason);
      } else {
        invalidateDownload();
        putLocal(key, updatedNote(getLocal(key, {}, '范围核对说明'), id, ignored, reason), '范围核对说明');
      }
    });
  }

  function paintActiveScope() {
    $('active-scope').textContent = active
      ? '当前范围' + ' · ' + summarize(active.profile) : '尚未保存管理范围。';
    $('week-files').disabled = !active || importingScope;
    $('week').disabled = !active || importingScope || !$('week-files').files.length;
    $('week-hint').textContent = importingScope ? '请先确认或取消上周成品的导入。'
      : active ? '当前管理 ' + active.profile.rooms.length + ' 间寝室。可一次选择多栋楼的文件。'
      : '保存管理范围后，选择学校本周的逐次查寝明细或楼栋原包。';
  }

  function setWarnings(id, items) {
    const list = $(id);
    list.replaceChildren();
    for (const item of items || []) {
      const li = document.createElement('li');
      li.textContent = String(item);
      list.appendChild(li);
    }
    list.hidden = !list.childElementCount;
  }

  function invalidateDownload() {
    exportToken++;
    $('downloads').hidden = true;
    for (const id of ['full-link', 'zip-link']) {
      $(id).removeAttribute('href');
      $(id).removeAttribute('download');
    }
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
    $('generate').disabled = !result;
    message('export-status');
  }

  function clearResult() {
    result = null;
    reviews = {};
    invalidateDownload();
    $('review').hidden = true;
    $('issues').replaceChildren();
    $('result-summary').textContent = '';
  }

  function clearWeek() {
    fileToken++;
    weekData = null;
    clearResult();
    $('week-files').value = '';
    $('week').value = '';
    $('week').disabled = true;
    message('week-status');
    setWarnings('week-warnings', []);
  }

  async function readFiles(files) {
    return Promise.all(files.map(async file => ({
      name: file.name, buffer: new Uint8Array(await file.arrayBuffer())
    })));
  }

  function errorText(error) {
    return error && error.message ? error.message : String(error);
  }

  async function importScope() {
    const files = Array.from($('scope-files').files);
    const token = ++scopeToken;
    clearWeek();
    candidate = null;
    candidateEvidence = '';
    candidateNotes = {};
    importingScope = files.length > 0;
    $('scope-preview').hidden = true;
    $('scope-actions').hidden = !importingScope;
    $('save-scope').disabled = true;
    paintActiveScope();
    paintScopeReview();
    if (!files.length) { message('scope-status'); return; }
    message('scope-status', '正在识别 ' + files.length + ' 个上周成品文件…');
    try {
      const inputs = await readFiles(files);
      if (token !== scopeToken) return;
      const profile = await window.DORM_INPUT.readScope(inputs);
      if (token !== scopeToken) return;
      if (!validProfile(profile)) throw new Error('没有识别出可保存的寝室，请检查是否选中了上周成品。');
      const issueMessages = scopeIssueMessages(profile);
      const fingerprint = issueMessages.length ? await scopeEvidenceId(inputs) : '';
      if (token !== scopeToken) return;
      candidate = profile;
      candidateEvidence = fingerprint;
      if (fingerprint) {
        const key = scopeKey(profile);
        const entry = registry.entries.find(e => e && validProfile(e.profile) && scopeKey(e.profile) === key);
        if (entry) candidateNotes = getLocal(scopeNotesKey(entry.id, fingerprint), {}, '范围核对说明') || {};
      }
      $('scope-summary').textContent = summarize(profile);
      $('scope-evidence').textContent = evidence(profile);
      const info = [...new Set(profile.warnings || [])].filter(msg =>
        !issueMessages.includes(msg) && !msg.startsWith('未发现能确证个人归属的班级明细'));
      setWarnings('scope-warnings', info.map(msg => msg.startsWith('未标注周次') ? '上周成品未标注周次。' : msg));
      paintScopeReview();
      $('scope-preview').hidden = false;
      $('save-scope').disabled = false;
      message('scope-status', (profile.sourceWeek ? '来源周次：' + profile.sourceWeek + '。' : '') + '请确认这是您负责的范围。');
    } catch (error) {
      if (token === scopeToken) message('scope-status', '未能读取管理范围。' + errorText(error), true);
    }
  }

  function finishScopeImport() {
    scopeToken++;
    importingScope = false;
    candidate = null;
    candidateNotes = {};
    candidateEvidence = '';
    $('scope-files').value = '';
    $('scope-preview').hidden = true;
    $('scope-actions').hidden = true;
    paintActiveScope();
    paintScopeReview();
  }

  function confirmScope() {
    if (!candidate) return;
    const key = scopeKey(candidate);
    // 重新读取索引，保留其他页面先保存的范围。
    const latest = getLocal(registryKey, registry, '管理范围');
    if (latest && Array.isArray(latest.entries)) registry = latest;
    let entry = registry.entries.find(e => e && validProfile(e.profile) && scopeKey(e.profile) === key);
    if (!entry) {
      const id = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
      entry = { id, profile: candidate };
      registry.entries.push(entry);
    } else {
      entry.profile = candidate;
    }
    registry.activeId = entry.id;
    entry.scopeEvidence = candidateEvidence;
    active = entry;
    const rangeStored = putLocal(registryKey, registry, '管理范围');
    const notesStored = !candidateEvidence || putLocal(scopeNotesKey(entry.id, candidateEvidence), candidateNotes, '范围核对说明');
    const stored = rangeStored && notesStored;
    finishScopeImport();
    message('scope-status', stored ? '已保存管理范围。' : '已确认本次使用的范围。部分数据未能写入浏览器，请查看存储提示。', !stored);
    $('scope-panel').open = !stored;
    $('week-files').focus();
  }

  function normalizeWeek(value) {
    const match = String(value || '').normalize('NFKC').trim().match(/^(?:第\s*)?(\d+)\s*(?:周)?$/);
    if (!match) return '';
    const number = Number(match[1]);
    return Number.isSafeInteger(number) && number > 0 ? '第' + number + '周' : '';
  }

  async function importWeek() {
    const token = ++fileToken;
    const files = Array.from($('week-files').files);
    clearResult();
    weekData = null;
    // 每次选择一批学校文件都重新识别周次，教师的手动修订只作用于当前这批。
    $('week').value = '';
    paintActiveScope();
    setWarnings('week-warnings', []);
    if (!active || importingScope || !files.length) { message('week-status'); return; }
    message('week-status', '正在读取 ' + files.length + ' 个本周学校文件…');
    try {
      const inputs = await readFiles(files);
      if (token !== fileToken) return;
      const data = await window.DORM_INPUT.readWeek(inputs);
      if (token !== fileToken) return;
      if (!data || !Array.isArray(data.records) || !data.records.length)
        throw new Error('没有识别出逐次查寝记录。请检查文件、表头及检查日期。');
      weekData = data;
      const detected = normalizeWeek(data.week);
      if (!$('week').value.trim() && detected) {
        $('week').value = detected;
      }
      refreshReview();
    } catch (error) {
      if (token === fileToken) message('week-status', '未能读取本周查寝文件。' + errorText(error), true);
    }
  }

  function periodKey(kind, week) {
    return prefix + active.id + '.' + kind + '.' + encodeURIComponent(week);
  }

  function refreshReview() {
    clearResult();
    if (!weekData || !active || importingScope) return;
    const week = normalizeWeek($('week').value);
    const detected = normalizeWeek(weekData.week);
    // 已有周次时，prepare 把导入提示纳入可记录原因的核对清单。
    const warnings = week ? [] : [...(weekData.warnings || [])];
    if (week && detected && week !== detected) warnings.push('文件识别为' + detected + '，本次将按所填写的' + week + '出表。请核对周次。');
    setWarnings('week-warnings', warnings);
    if (!week) { message('week-status', '已读取本周学校文件。请填写有效周次，例如“第15周”。'); return; }
    try {
      result = window.DORM_REPORT.prepare(active.profile, weekData, week);
      reviews = getLocal(periodKey('notes', week), {}, '本周异常说明') || {};
      const count = (result.issues || []).length;
      $('result-summary').textContent = week + ' · 找到 ' + result.matchedRooms + ' / ' + result.roomCount
        + ' 间管理寝室的检查记录，共 ' + result.rows.length + ' 行，' + count + ' 条异常。';
      renderIssues();
      $('review').hidden = false;
      $('generate').disabled = false;
      message('week-status', '');
    } catch (error) {
      clearResult();
      setWarnings('week-warnings', [...(weekData.warnings || []), ...warnings]);
      message('week-status', '核对本周范围时遇到问题。' + errorText(error), true);
    }
  }

  function saveIssue(id, ignored, reason) {
    if (!result) return;
    invalidateDownload();
    const key = periodKey('notes', result.week);
    const latest = getLocal(key, {}, '本周异常说明') || {};
    reviews = updatedNote(latest, id, ignored, reason);
    putLocal(key, reviews, '本周异常说明');
  }

  function updatedNote(previous, id, ignored, reason) {
    const updated = { ...previous, [id]: { ignored, reason } };
    if (!ignored && !reason) delete updated[id];
    return updated;
  }

  function renderIssues() {
    const items = result.issues || [];
    $('issues-hint').hidden = !items.length;
    fillIssueList($('issues'), items, reviews, '仅本周忽略', saveIssue);
  }

  function fillIssueList(list, items, notes, ignoreCaption, onEdit) {
    for (const issue of items) {
      const row = document.createElement('li');
      row.className = 'issue';
      const description = document.createElement('p');
      description.textContent = issue.message;
      const fields = document.createElement('div');
      fields.className = 'issue-fields';
      const ignored = document.createElement('input');
      ignored.type = 'checkbox';
      ignored.checked = !!notes[issue.id]?.ignored;
      const reason = document.createElement('input');
      reason.type = 'text';
      reason.value = notes[issue.id]?.reason || '';
      const ignoreLabel = document.createElement('label');
      ignoreLabel.append(ignored, ignoreCaption);
      const reasonLabel = document.createElement('label');
      reasonLabel.append('原因（选填）', reason);
      const save = () => onEdit(issue.id, ignored.checked, reason.value);
      ignored.addEventListener('change', save);
      reason.addEventListener('input', save);
      fields.append(ignoreLabel, reasonLabel);
      row.append(description, fields);
      list.appendChild(row);
    }
  }

  function loadHistory() {
    const start = prefix + active.id + '.history.';
    const keys = new Set([...tempValues.keys()].filter(key => key.startsWith(start)));
    try {
      const store = window.localStorage;
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && key.startsWith(start)) keys.add(key);
      }
    } catch (error) {
      showStorageProblem(start, '无法加载以前保存的周记录，本次总表只包含当前可读取的周次。');
    }
    return [...keys].map(key => getLocal(key, null, '历史周记录'))
      .filter(item => item && typeof item.week === 'string' && Array.isArray(item.rows))
      .sort((a,b) => a.week.localeCompare(b.week,'zh-CN',{numeric:true}));
  }

  async function generate() {
    if (!result || !active || importingScope) return;
    invalidateDownload();
    const token = exportToken;
    $('generate').disabled = true;
    message('export-status', '正在生成可下载的 Excel 全表和分类包…');
    const current = { ...result, issues: (result.issues || []).map(issue => ({
      ...issue, ignored: !!reviews[issue.id]?.ignored, reason: reviews[issue.id]?.reason || ''
    })) };
    try {
      const files = await window.DORM_REPORT.exportFiles(active.profile, current, loadHistory());
      if (token !== exportToken) return;
      if (!files.full?.byteLength || !files.zip?.byteLength) throw new Error('生成的文件为空，请检查输入后重试。');
      for (const [id, bytes, name, mime] of [
        ['full-link', files.full, files.fullName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        ['zip-link', files.zip, files.zipName, 'application/zip']
      ]) {
        const url = URL.createObjectURL(new Blob([bytes], {type: mime}));
        urls.push(url);
        $(id).href = url;
        $(id).download = name;
      }
      $('downloads').hidden = false;
      const stored = putLocal(periodKey('history', current.week), {week: current.week, rows: current.rows}, '本周范围内的历史记录');
      message('export-status', stored ? '报表已生成，本周记录已保存，可分别下载。' : '报表已生成，可分别下载。本周历史记录仅在本次打开期间可用。');
    } catch (error) {
      if (token !== exportToken) return;
      invalidateDownload();
      message('export-status', '生成失败。' + errorText(error), true);
    } finally {
      if (token === exportToken) $('generate').disabled = false;
    }
  }

  $('scope-files').addEventListener('change', importScope);
  $('cancel-scope').addEventListener('click', () => { finishScopeImport(); message('scope-status', '已取消此次导入。'); });
  $('save-scope').addEventListener('click', confirmScope);
  $('week-files').addEventListener('change', importWeek);
  $('week').addEventListener('input', refreshReview);
  $('generate').addEventListener('click', generate);
  restoreRange();
})();
