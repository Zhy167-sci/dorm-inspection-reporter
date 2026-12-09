(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const prefix = 'cn.dorm.report.v1.';
  const registryKey = prefix + 'ranges';
  const formatsKey = prefix + 'roster-formats';
  const Ranges = window.DORM_RANGES;
  const Roster = window.DORM_ROSTER;
  const rosterUI = window.DORM_ROSTER_UI;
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
  let rosterSheets = [];
  let reportScope = null;
  let previewRegistry = '';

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
    registry = Ranges.restore(saved, '原管理学期');
    active = registry.entries.find(entry => entry.id === registry.activeId) || null;
    paintTerms(active?.term);
    paintActiveScope();
    paintScopeReview();
    $('scope-panel').open = !active;
  }

  function paintTerms(term) {
    const names = [...new Set(registry.entries.map(e => e.term).filter(Boolean))].sort();
    for (const id of ['term-options','report-term']) {
      $(id).replaceChildren(...names.map(name => new Option(name,name)));
    }
    if (term) $('report-term').value = term;
  }

  function reviewDates() {
    const term = $('scope-term').value.trim();
    const start = Number($('scope-start').value);
    const ready = candidate && term && Number.isSafeInteger(start) && start > 0;
    $('save-scope').disabled = !ready;
    if (!ready) {
      $('range-changes').textContent = '请填写生效学期和起始周。';
      return;
    }
    const prior = Ranges.effective(registry.entries, term, start);
    const diff = Ranges.changes(prior?.profile, candidate);
    const lines = [];
    if (prior?.start === start) lines.push('确认后将替换这个学期从第' + start + '周起的范围版本。');
    for (const [label, rooms] of [['新增',diff.added],['移出',diff.removed]]) {
      lines.push(label + ' ' + rooms.length + ' 间' + (rooms.length ? '：' + rooms.join('、') : ''));
    }
    $('range-changes').textContent = lines.join('\n');
  }

  function summarize(profile) {
    const buildings = new Map();
    for (const room of profile.rooms) buildings.set(room.building, (buildings.get(room.building) || 0) + 1);
    const parts = [...buildings].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-CN', {numeric: true}))
      .map(([building, count]) => building + '栋 ' + count + ' 间');
    return profile.rooms.length + ' 间寝室，分布在 ' + buildings.size + ' 栋楼。' + parts.join('、') + '。';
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
    $('scope-review-title').textContent = importingScope ? '核对范围资料' : '已保存范围的核对记录';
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
    $('scope-count').textContent = active ? active.profile.rooms.length + ' 间' : '';
    $('active-scope').textContent = active
      ? active.term + ' · 第' + active.start + '周起 · ' + summarize(active.profile) : '尚未保存管理范围。';
    const timeline = registry.entries.filter(e => e.term === active?.term && e.term).sort((a,b) => a.start-b.start);
    $('range-history').textContent = timeline.length > 1 ? '本学期范围记录：' + timeline.map(e => '第' + e.start + '周起 ' + e.profile.rooms.length + ' 间').join('，') : '';
    $('saved-skips').textContent = (active?.profile.skipped || []).join('\n');
    $('saved-skips').hidden = !$('saved-skips').textContent || importingScope;
    $('week-files').disabled = !active || importingScope;
    $('week').disabled = !active || importingScope || !$('week-files').files.length;
    $('report-term').disabled = !active || importingScope;
    $('week-hint').textContent = importingScope ? '请先确认或取消范围导入。'
      : active ? '选择学校下发的本周完整记录。同周重新导出会替换该周保存的记录。'
      : '先保存寝室范围，再选择学校本周下发的完整记录。';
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
    $('full-link').removeAttribute('href');
    $('full-link').removeAttribute('download');
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
    $('generate').disabled = !result;
    message('export-status');
  }

  function clearResult() {
    result = null;
    reportScope = null;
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

  function clearRoster() {
    rosterSheets = [];
    $('roster-sheets').replaceChildren();
    $('roster-problems').replaceChildren();
  }

  function previewScope(profile) {
    candidate = profile;
    $('scope-summary').textContent = summarize(profile);
    $('scope-preview').hidden = false;
    const review = scopeIssueMessages(profile);
    const info = [...new Set(profile.warnings || [])].filter(msg =>
      !review.includes(msg) && !msg.startsWith('未发现能确证个人归属的班级明细'));
    setWarnings('scope-warnings', [...info, ...(profile.skipped || [])]);
    paintScopeReview();
    reviewDates();
  }

  function updateRoster() {
    candidate = null;
    candidateNotes = {};
    $('scope-preview').hidden = true;
    $('save-scope').disabled = true;
    $('roster-problems').replaceChildren();
    paintScopeReview();
    try {
      const {profile, problems} = Roster.collect(rosterSheets);
      rosterUI.problems($('roster-problems'), problems, updateRoster);
      if (problems.length) { message('scope-status', '请处理下列行，再确认完整范围。'); return; }
      if (!validProfile(profile)) throw new Error(rosterSheets.every(s => s.scoreSheet)
        ? '这些文件是评分表。使用上周查寝成品时，请切换范围来源并选择文件。'
        : '选中的工作表没有可用寝室。请核对表头、住宿列和原始样例。');
      previewScope(profile);
      message('scope-status', '已读取住宿名单，请核对寝室范围和生效周。');
    } catch (error) { message('scope-status', errorText(error), true); }
  }

  async function importScope() {
    const files = Array.from($('scope-files').files);
    const token = ++scopeToken;
    clearRoster();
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
    const now = new Date();
    const spring = now.getMonth() >= 1 && now.getMonth() < 7;
    $('scope-term').value = $('report-term').value || (now.getFullYear() - (now.getMonth() === 0 ? 1 : 0)) + (spring ? '春' : '秋');
    $('scope-start').value = active ? '' : 1;
    previewRegistry = JSON.stringify(registry);
    message('scope-status', '正在读取范围文件…');
    try {
      const inputs = await readFiles(files);
      if (token !== scopeToken) return;
      if ($('scope-mode').value === 'roster') {
        const sheets = await window.DORM_INPUT.rosterSheets(inputs);
        if (token !== scopeToken) return;
        const formats = getLocal(formatsKey, {}, '名单列设置') || {};
        rosterSheets = sheets.map(sheet => Roster.setup(sheet, formats));
        rosterUI.sheets($('roster-sheets'), rosterSheets, formats, updateRoster);
        updateRoster();
        return;
      }
      const profile = await window.DORM_INPUT.readScope(inputs);
      if (token !== scopeToken) return;
      if (!validProfile(profile)) throw new Error('没有识别出可保存的寝室，请检查是否选中了上周成品。');
      const issueMessages = scopeIssueMessages(profile);
      const fingerprint = issueMessages.length ? await scopeEvidenceId(inputs) : '';
      if (token !== scopeToken) return;
      candidateEvidence = fingerprint;
      if (fingerprint) {
        const entry = active?.scopeEvidence === fingerprint ? active : null;
        if (entry) candidateNotes = getLocal(scopeNotesKey(entry.id, fingerprint), {}, '范围核对说明') || {};
      }
      previewScope(profile);
      message('scope-status', (profile.sourceWeek ? '来源周次：' + profile.sourceWeek + '。' : '') + '请确认这是您负责的范围。');
    } catch (error) {
      if (token === scopeToken) message('scope-status', '未能读取管理范围。' + errorText(error), true);
    }
  }

  function finishScopeImport() {
    scopeToken++;
    clearRoster();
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
    if (!candidate || $('save-scope').disabled) return;
    const term = $('scope-term').value.trim(), start = Number($('scope-start').value);
    const latest = Ranges.restore(getLocal(registryKey, registry, '管理范围'), '原管理学期');
    if (JSON.stringify(latest) !== previewRegistry) {
      registry = latest;
      previewRegistry = JSON.stringify(registry);
      reviewDates();
      message('scope-status', '另一窗口已更新范围，请重新核对新增和移出寝室，再确认。');
      return;
    }
    let entry = registry.entries.find(e => e.term === term && e.start === start);
    if (!entry) {
      const id = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
      entry = { id, term, start, profile: candidate };
      registry.entries.push(entry);
    } else {
      entry.profile = candidate;
    }
    active = Ranges.effective(registry.entries, term, Infinity);
    registry.activeId = active.id;
    entry.scopeEvidence = candidateEvidence;
    const rangeStored = putLocal(registryKey, registry, '管理范围');
    const notesStored = !scopeIssueMessages(candidate).length || putLocal(scopeNotesKey(entry.id, candidateEvidence), candidateNotes, '范围核对说明');
    if (rosterSheets.length && rangeStored) {
      const formats = getLocal(formatsKey, {}, '名单列设置') || {};
      for (const sheet of rosterSheets.filter(s => s.included)) formats[Roster.signature(sheet.rows[sheet.header])] = sheet.map;
      putLocal(formatsKey, formats, '名单列设置');
    }
    paintTerms(term);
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
    return prefix + reportScope.id + '.' + kind + '.' + encodeURIComponent(week);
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
      reportScope = Ranges.effective(registry.entries, $('report-term').value, Number(week.slice(1,-1)));
      if (!reportScope) throw new Error('这个学期和周次还没有生效的寝室范围。请核对报表学期、周次，或导入对应范围。');
      result = window.DORM_REPORT.prepare(reportScope.profile, weekData, week);
      reviews = getLocal(periodKey('notes', week), {}, '本周异常说明') || {};
      $('room-count').textContent = result.roomCount;
      $('checked-count').textContent = result.matchedRooms;
      $('missing-count').textContent = result.roomCount - result.matchedRooms;
      $('result-summary').textContent = reportScope.term + week + '全表共 ' + result.rows.length + ' 行，采用第' + reportScope.start + '周起的寝室范围。';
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
    const routine = items.filter(item => item.kind === 'room-absent' || item.kind === 'building-absent').length;
    const other = items.length - routine;
    $('review-details').hidden = !items.length;
    $('review-details').open = other > 0;
    $('review-caption').textContent = other ? '待核对 ' + other + ' 项 · 查看记录与备注' : '查看未查寝室或添加备注';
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

  async function generate() {
    if (!result || !active || importingScope) return;
    invalidateDownload();
    const token = exportToken;
    $('generate').disabled = true;
    message('export-status', '正在生成 Excel 全表…');
    const current = result;
    try {
      const files = await window.DORM_REPORT.exportFull(current);
      if (token !== exportToken) return;
      if (!files.full?.byteLength) throw new Error('生成的文件为空，请检查输入后重试。');
      const url = URL.createObjectURL(new Blob([files.full], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      urls.push(url);
      $('full-link').href = url;
      $('full-link').download = files.fullName;
      $('downloads').hidden = false;
      const stored = putLocal(periodKey('history', current.week), {week: current.week, rows: current.rows}, '本周范围内的历史记录');
      message('export-status', stored ? files.fullName + ' 已生成，本周记录已保存。' : '全表已生成。本周历史记录仅在本次打开期间可用。');
      $('full-link').click();
    } catch (error) {
      if (token !== exportToken) return;
      invalidateDownload();
      message('export-status', '生成失败。' + errorText(error), true);
    } finally {
      if (token === exportToken) $('generate').disabled = false;
    }
  }

  $('scope-files').addEventListener('change', importScope);
  $('scope-mode').addEventListener('change', () => { finishScopeImport(); message('scope-status'); });
  for (const id of ['scope-term','scope-start']) $(id).addEventListener('input', reviewDates);
  $('report-term').addEventListener('change', () => {
    active = Ranges.effective(registry.entries, $('report-term').value, Infinity);
    paintActiveScope(); paintScopeReview(); refreshReview();
  });
  $('cancel-scope').addEventListener('click', () => { finishScopeImport(); message('scope-status', '已取消此次导入。'); });
  $('save-scope').addEventListener('click', confirmScope);
  $('week-files').addEventListener('change', importWeek);
  $('week').addEventListener('input', refreshReview);
  $('generate').addEventListener('click', generate);
  restoreRange();
})();
