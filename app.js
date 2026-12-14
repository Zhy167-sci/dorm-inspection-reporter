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
  let downloadUrl = '';
  let generating = false;
  let pendingSave = null;
  const desktop = window.location.origin === 'https://dorm-report.example' && window.chrome?.webview;
  const sessionDownloads = new Map();
  let rosterSheets = [];
  let reportScope = null;
  let previewRegistry = '';
  let previewPage = 0;

  function message(id, content = '', error = false) {
    const target = $(id);
    target.textContent = content;
    target.classList.toggle('error', error);
    if (id === 'week-status') paintSidebar();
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
    paintRecentExports();
    $('scope-panel').open = !active;
  }

  function paintTerms(term) {
    const names = [...new Set(registry.entries.map(e => e.term).filter(Boolean))].sort();
    for (const id of ['term-options','report-term']) {
      $(id).replaceChildren(...names.map(name => new Option(name,name)));
    }
    if (!names.length) $('report-term').add(new Option('请选择学期',''));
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
    // Every record-level import issue identifies a room. Teachers also need to review unrecognized detail sheets.
    return [...new Set(profile?.warnings || [])].filter(msg =>
      /^[^：\s]+#[^：\s]+(?:\s|：)/.test(msg) || msg.includes('未识别为范围明细页'));
  }

  async function scopeEvidenceId(inputs) {
    // The importer may discard conflicting names for the same bed. A matching room number or warning alone cannot justify reusing an earlier explanation.
    const digest = globalThis.crypto?.subtle;
    if (digest) {
      try {
        const parts = await Promise.all(inputs.map(async file => {
          const bytes = new Uint8Array(await digest.digest('SHA-256', file.buffer));
          return JSON.stringify([file.name, Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')]);
        }));
        const key = new Uint8Array(await digest.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts.sort()))));
        return Array.from(key, b => b.toString(16).padStart(2, '0')).join('');
      } catch (error) { /* Treat the template as new if the evidence cannot be compared. */ }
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
    $('workspace').dataset.stage = importingScope ? 'draft' : active ? 'weekly' : 'setup';
    $('scope-title').textContent = importingScope ? '核对范围草稿' : active ? '管理范围' : '建立管理范围';
    $('scope-count').textContent = active ? active.term + ' · 最新范围自第' + active.start + '周起 · ' + active.profile.rooms.length + ' 间' : '';
    $('active-scope').textContent = active
      ? active.term + ' · 第' + active.start + '周起 · ' + summarize(active.profile) : '尚未保存管理范围。';
    const timeline = registry.entries.filter(e => e.term === active?.term && e.term).sort((a,b) => a.start-b.start);
    $('range-history').textContent = timeline.length > 1 ? '本学期范围记录：' + timeline.map(e => '第' + e.start + '周起 ' + e.profile.rooms.length + ' 间').join('，') : '';
    $('saved-skips').textContent = (active?.profile.skipped || []).join('\n');
    $('saved-skips').hidden = !$('saved-skips').textContent || importingScope;
    $('week-files').disabled = !active || importingScope;
    $('week').disabled = !active || importingScope || !$('week-files').files.length;
    $('report-term').disabled = !active || importingScope;
    $('review').hidden = !result || importingScope;
    $('week-hint').textContent = importingScope ? ($('week-files').files.length
      ? '保留了当前选择的学校文件。确认或取消范围草稿后可继续。'
      : '确认或取消范围草稿后，可继续导入学校周表。')
      : active ? '点击或拖入整周 Excel、ZIP，核对学期和周次后即可保存。'
      : '请先用住宿名单或上周查寝成品建立管理范围。';
    paintSidebar();
  }

  function paintUploadSource() {
    const roster = $('scope-mode').value === 'roster';
    $('scope-upload-title').textContent = roster ? '选择你负责的学生住宿名单' : '选择你负责的上周查寝成品';
    $('scope-upload-help').textContent = roster
      ? '点击或拖入 Excel、ZIP。多份住宿名单须对应同一生效周。'
      : '点击或拖入你负责的查寝全表或班级明细，可用 Excel 或 ZIP。';
  }

  function uploadSelection(kind) {
    const names = Array.from($(kind + '-files').files, file => file.name);
    $(kind + '-upload-selection').textContent = names.join('、');
  }

  function bindDropzone(kind) {
    const zone = $(kind + '-dropzone'), input = $(kind + '-files');
    let depth = 0;
    function handleDrag(event) {
      const transfer = event.dataTransfer;
      if (!transfer || !Array.from(transfer.types).includes('Files')) return;
      event.preventDefault();
      transfer.dropEffect = input.disabled ? 'none' : 'copy';
      if (event.type === 'dragenter') depth++;
      if (event.type === 'dragleave') depth = Math.max(0, depth - 1);
      if (event.type === 'drop') {
        depth = 0;
        if (!input.disabled && transfer.files.length) {
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', {bubbles: true}));
        }
      }
      if (!input.disabled && (depth || event.type === 'dragover')) zone.dataset.dragging = 'true';
      else delete zone.dataset.dragging;
    }
    for (const type of ['dragenter','dragover','dragleave','drop']) zone.addEventListener(type, handleDrag);
  }

  function paintSidebar() {
    const week = normalizeWeek($('week').value);
    const term = $('report-term').value;
    const scope = week ? Ranges.effective(registry.entries, term, Number(week.slice(1,-1))) : active;
    $('side-scope').textContent = scope ? scope.term + ' · ' + (week ? '' : '最新范围自') + '第' + scope.start + '周起'
      : active ? term + ' · 该周尚无生效范围' : '未建立';
    $('side-rooms').textContent = scope ? scope.profile.rooms.length + ' 间' : '—';
    $('side-week').textContent = week || '—';
    $('side-rows').textContent = result ? result.rows.length + ' 行' : '—';
    $('generate').disabled = !result || importingScope || generating || !!pendingSave;

    const detected = normalizeWeek(weekData?.week);
    const mismatch = !!(week && detected && week !== detected);
    let hint = '';
    if (importingScope) hint = '请先确认或取消本次范围草稿。';
    else if (!active) hint = '建立管理范围后可导入学校周表。';
    else if (!weekData) {
      if ($('week-status').classList.contains('error')) hint = '学校周表读取失败，请检查并重新选择文件。';
      else hint = $('week-files').files.length ? '正在读取学校周表…' : '请导入学校周表。';
    } else if (!week) hint = '请填写有效的报表周次。';
    else if (!scope) hint = '该周尚无生效范围，请核对报表学期和周次。';
    else if (mismatch) hint = '文件识别为' + detected + '，本次按手填的' + week + '出表。';
    else if (!result && $('week-status').classList.contains('error')) hint = '请先处理学校周表的核对问题。';
    const box = $('save-hint');
    box.textContent = hint;
    box.hidden = !hint;
    box.dataset.warning = String(!importingScope && (mismatch || (!!week && !scope && !!active) || $('week-status').classList.contains('error')));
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
    generating = false;
    $('downloads').hidden = true;
    $('full-link').removeAttribute('href');
    $('full-link').removeAttribute('download');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = '';
    paintSidebar();
    message('export-status');
  }

  function clearResult() {
    result = null;
    reportScope = null;
    reviews = {};
    invalidateDownload();
    $('review').hidden = true;
    $('issues').replaceChildren();
    $('missing-issues').replaceChildren();
    $('preview-rows').replaceChildren();
    $('result-summary').textContent = '';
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
        ? '这些文件是评分表。如需用上周查寝成品建范围，请切换「范围来源」，系统会重新识别已选文件。'
        : '选中的工作表没有可用寝室。请核对表头、住宿列和原始样例。');
      previewScope(profile);
      message('scope-status', '已读取住宿名单，请核对寝室范围和生效周。');
    } catch (error) { message('scope-status', errorText(error), true); }
  }

  async function importScope() {
    paintUploadSource();
    uploadSelection('scope');
    const files = Array.from($('scope-files').files);
    if (!files.length) {
      if (importingScope) finishScopeImport();
      message('scope-status');
      return;
    }
    const token = ++scopeToken;
    const wasDraft = importingScope;
    clearRoster();
    candidate = null;
    candidateEvidence = '';
    candidateNotes = {};
    importingScope = true;
    $('scope-preview').hidden = true;
    $('scope-actions').hidden = false;
    $('save-scope').disabled = true;
    paintActiveScope();
    paintScopeReview();
    if (!wasDraft) {
      const now = new Date();
      const spring = now.getMonth() >= 1 && now.getMonth() < 7;
      $('scope-term').value = $('report-term').value || (now.getFullYear() - (now.getMonth() === 0 ? 1 : 0)) + (spring ? '春' : '秋');
      $('scope-start').value = active ? '' : 1;
      invalidateDownload();
    }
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
      if (token !== scopeToken) return;
      let hint = errorText(error);
      if ($('scope-mode').value === 'report' && hint.includes('无法识别为上周查寝')) {
        hint += '若选的是学生住宿名单，切换「范围来源」即可重新识别这个文件。';
      }
      message('scope-status', '未能读取管理范围。' + hint, true);
    }
  }

  function finishScopeImport(rematch = false) {
    scopeToken++;
    clearRoster();
    importingScope = false;
    candidate = null;
    candidateNotes = {};
    candidateEvidence = '';
    $('scope-files').value = '';
    uploadSelection('scope');
    $('scope-preview').hidden = true;
    $('scope-actions').hidden = true;
    paintActiveScope();
    paintScopeReview();
    if (weekData && (rematch || !result)) refreshReview();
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
    // Track the report term separately so saving a draft for another term keeps the current weekly report open.
    const reportTerm = $('week-files').files.length ? $('report-term').value : term;
    paintTerms(reportTerm);
    active = Ranges.effective(registry.entries, reportTerm, Infinity);
    const stored = rangeStored && notesStored;
    finishScopeImport(true);
    paintRecentExports();
    message('scope-status', stored ? '已保存管理范围。' : '已确认本次使用的范围。部分数据未能写入浏览器，请查看存储提示。', !stored);
    $('scope-panel').open = !stored;
    $(result ? 'result-title' : 'week-files').focus();
  }

  function normalizeWeek(value) {
    const match = String(value || '').normalize('NFKC').trim().match(/^(?:第\s*)?(\d+)\s*(?:周)?$/);
    if (!match) return '';
    const number = Number(match[1]);
    return Number.isSafeInteger(number) && number > 0 ? '第' + number + '周' : '';
  }

  async function importWeek() {
    uploadSelection('week');
    const token = ++fileToken;
    const files = Array.from($('week-files').files);
    clearResult();
    weekData = null;
    // Detect the week for each new batch. A teacher's manual correction applies only to that batch.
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
      if (!Array.isArray(data?.records) || (!data.records.length && data.emptyInspection !== true))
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

  function desktopHistory(term) {
    const entries = new Map(registry.entries.filter(entry => entry.term === term).map(entry => [entry.id, entry]));
    const keys = new Set(tempValues.keys());
    let storage;
    try {
      storage = window.localStorage;
      for (let i = 0; i < storage.length; i++) keys.add(storage.key(i));
      showStorageProblem('recent-exports', '');
    } catch (error) {
      showStorageProblem('recent-exports', '周报历史暂时无法读取，请检查本地存储权限。');
    }
    const records = [];
    for (const key of keys) {
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const match = /^(.+)\.history\.([^.]*)$/.exec(key.slice(prefix.length));
      const scope = match && entries.get(match[1]);
      if (!scope) continue;
      try {
        const entry = tempValues.has(key) ? tempValues.get(key) : JSON.parse(storage.getItem(key));
        if (!entry || typeof entry.week !== 'string' || !entry.week || normalizeWeek(entry.week) !== entry.week ||
            encodeURIComponent(entry.week) !== match[2] || !Array.isArray(entry.rows) || !entry.rows.length ||
            !entry.rows.every(row => row && row.bld && row.room && Array.isArray(row.beds) && row.beds.length === 4)) continue;
        // 旧版历史未保存写盘时间，有些版本在打开另存为窗口前就写了历史。
        if (entry.savedAt !== undefined && (!Number.isSafeInteger(entry.savedAt) || entry.savedAt <= 0 || entry.savedAt > 8640000000000000)) continue;
        const at = entry.savedAt ?? 0;
        records.push({term, week: entry.week, start: scope.start, rows: entry.rows.length, at, report: entry,
          status: at ? '已保存' : '旧版周报记录'});
      } catch (error) { /* 忽略损坏的单条历史，保留其他可读记录。 */ }
    }
    return records;
  }

  function paintRecentExports() {
    const term = $('report-term').value;
    const list = $('recent-exports'), empty = $('recent-empty');
    const records = !term ? [] : desktop ? desktopHistory(term)
      : [...sessionDownloads.values()].filter(item => item.term === term);
    records.sort((a,b) => b.at - a.at || Number(b.week.slice(1,-1)) - Number(a.week.slice(1,-1)) || b.start - a.start);
    list.replaceChildren();
    for (const item of records.slice(0,5)) {
      const li = document.createElement('li'), title = document.createElement('strong'), detail = document.createElement('span');
      title.textContent = item.term + ' · ' + item.week;
      const when = item.at ? new Date(item.at).toLocaleString('zh-CN', {year:'numeric',month:'numeric',day:'numeric',
        hour:'2-digit',minute:'2-digit',hour12:false}) : '保存时间未记录';
      detail.textContent = item.status + ' · ' + item.rows + ' 行 · ' + when;
      li.title = '采用第' + item.start + '周起生效的范围';
      li.append(title, detail);
      list.append(li);
    }
    list.hidden = !records.length;
    empty.hidden = !!records.length;
    $('recent-empty-text').textContent = !term ? '暂无生成记录' : term + (desktop ? ' · 暂无周报记录' : ' · 本次打开尚未发起下载');
  }

  function recordBrowserDownload() {
    if (!downloadUrl || !result || !reportScope || importingScope) return;
    sessionDownloads.set(periodKey('history', result.week), {term: reportScope.term, week: result.week, start: reportScope.start,
      rows: result.rows.length, at: Date.now(), status: '已发起下载'});
    paintRecentExports();
    message('export-status', $('full-link').download + ' 已发起下载，请在浏览器下载列表中确认保存结果。');
  }

  function refreshReview() {
    clearResult();
    if (!weekData || !active || importingScope) return;
    const week = normalizeWeek($('week').value);
    const detected = normalizeWeek(weekData.week);
    // Once a week is set, prepare adds import warnings to the checklist where teachers can record explanations.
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
      $('row-count').textContent = result.rows.length;
      $('result-summary').textContent = reportScope.term + ' · 报表' + week + ' · 采用第' + reportScope.start + '周起生效的范围';
      resetTablePreview();
      renderIssues();
      $('review').hidden = false;
      message('week-status', '');
    } catch (error) {
      clearResult();
      setWarnings('week-warnings', [...(weekData.warnings || []), ...warnings]);
      message('week-status', '核对本周范围时遇到问题。' + errorText(error), true);
    }
  }

  function resetTablePreview() {
    const buildings = [...new Set(result.rows.map(row => row.bld))];
    $('preview-building').replaceChildren(new Option('全部楼栋', ''), ...buildings.map(b => new Option(b, b)));
    $('preview-room').value = '';
    previewPage = 0;
    paintTablePreview();
  }

  function paintTablePreview() {
    if (!result || !$('preview-details').open) return;
    const building = $('preview-building').value;
    const search = $('preview-room').value.trim().normalize('NFKC').toUpperCase();
    const pageSize = 50;
    const start = previewPage * pageSize;
    const fragment = document.createDocumentFragment();
    let count = 0;
    result.rows.forEach((row, index) => {
      if ((building && row.bld !== building) || !String(row.room).normalize('NFKC').toUpperCase().includes(search)) return;
      const position = count++;
      if (position < start || position >= start + pageSize) return;
      const tr = document.createElement('tr');
      for (const value of window.WRITER.fullRowValues(row, index)) tr.insertCell().textContent = value ?? '';
      fragment.append(tr);
    });
    $('preview-rows').replaceChildren(fragment);
    $('preview-scroll').hidden = !count;
    $('preview-scroll').scrollTop = 0;
    $('preview-pages').hidden = count <= pageSize;
    $('preview-prev').disabled = previewPage === 0;
    $('preview-next').disabled = start + pageSize >= count;
    $('preview-count').textContent = count ? '显示第 ' + (start + 1) + '–' + Math.min(start + pageSize, count) + ' 行，匹配 ' + count + ' 行。'
      : '没有匹配的寝室。请调整楼栋或房号。';
  }

  function saveIssue(id, ignored, reason) {
    if (!result) return;
    invalidateDownload();
    const key = periodKey('notes', result.week);
    const latest = getLocal(key, {}, '本周异常说明') || {};
    reviews = updatedNote(latest, id, ignored, reason);
    putLocal(key, reviews, '本周异常说明');
    updateReviewCaption();
  }

  function updatedNote(previous, id, ignored, reason) {
    const updated = { ...previous, [id]: { ignored, reason } };
    if (!ignored && !reason) delete updated[id];
    return updated;
  }

  function routineAbsence(item) {
    return item.kind === 'room-absent' || item.kind === 'building-absent';
  }

  function updateReviewCaption() {
    const pending = result.issues.filter(item => !routineAbsence(item) && !reviews[item.id]?.ignored).length;
    $('review-caption').textContent = pending ? '待核对 ' + pending + ' 项' : '本周核对记录（已全部知悉）';
  }

  function renderIssues() {
    const routine = result.issues.filter(routineAbsence);
    const other = result.issues.filter(item => !routineAbsence(item));
    $('review-details').hidden = !other.length;
    $('review-details').open = other.some(item => !reviews[item.id]?.ignored);
    updateReviewCaption();
    $('missing-details').hidden = !routine.length;
    $('missing-details').open = false;
    $('missing-caption').textContent = '缺查记录与备注（' + routine.length + ' 项）';
    fillIssueList($('issues'), other, reviews, '已知悉', saveIssue);
    fillIssueList($('missing-issues'), routine, reviews, '已知悉', saveIssue);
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

  function finishDesktopSave(event) {
    const reply = event.data;
    const saving = pendingSave;
    if (!saving || reply?.type !== 'excel-saved' || reply.id !== saving.id) return;
    pendingSave = null;
    let status;
    let failed = false;
    if (reply.status === 'saved') {
      const stored = putLocal(saving.historyKey, {...saving.history, savedAt: Date.now()}, '本周范围内的历史记录');
      paintRecentExports();
      status = '已保存到 ' + reply.path + (stored ? '。' : '。周报历史仅在本次打开期间可用。');
      try { status += ' ' + window.DORM_FILTER.archive(saving.term,window.DORM_STATS.snapshot(saving.history)); }
      catch (error) { status += ' 筛查归档失败。' + error.message; }
    } else if (reply.status === 'cancelled') {
      status = '已取消保存。需要时可再次保存 Excel 全表。';
    } else {
      status = '保存失败。' + (reply.error || '请检查目标位置，再次保存 Excel 全表。');
      failed = true;
    }
    paintSidebar();
    if (saving.token === exportToken) message('export-status', status, failed);
  }

  function excelBase64(bytes) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(new Blob([bytes]));
    });
  }

  async function generate() {
    if (!result || !active || importingScope || pendingSave || $('generate').disabled) return;
    invalidateDownload();
    const token = exportToken;
    generating = true;
    paintSidebar();
    message('export-status', '正在生成 Excel 全表…');
    const current = result;
    const currentTerm = reportScope.term;
    const historyKey = periodKey('history', current.week);
    try {
      const files = await window.DORM_REPORT.exportFull(current);
      if (token !== exportToken) return;
      if (!files.full?.byteLength) throw new Error('生成的文件为空，请检查输入后重试。');
      if (desktop) {
        const base64 = await excelBase64(files.full);
        if (token !== exportToken) return;
        const id = crypto.randomUUID();
        pendingSave = { id, token, term: currentTerm, historyKey, history: {week: current.week, rows: current.rows} };
        message('export-status', 'Excel 全表已生成，请选择保存位置。');
        desktop.postMessage({ type: 'save-excel', id, name: files.fullName, base64 });
        return;
      }
      downloadUrl = URL.createObjectURL(new Blob([files.full], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      $('full-link').href = downloadUrl;
      $('full-link').download = files.fullName;
      $('downloads').hidden = false;
      $('full-link').click();
      window.DORM_FILTER.archiveDownload(currentTerm, current);
    } catch (error) {
      if (token !== exportToken) return;
      pendingSave = null;
      invalidateDownload();
      message('export-status', '生成失败。' + errorText(error), true);
    } finally {
      if (token === exportToken) {
        generating = false;
        paintSidebar();
      }
    }
  }

  $('scope-files').addEventListener('change', importScope);
  $('scope-mode').addEventListener('change', importScope);
  for (const id of ['scope-term','scope-start']) $(id).addEventListener('input', reviewDates);
  $('report-term').addEventListener('change', () => {
    active = Ranges.effective(registry.entries, $('report-term').value, Infinity);
    paintActiveScope(); paintScopeReview(); refreshReview(); paintRecentExports();
  });
  $('cancel-scope').addEventListener('click', () => {
    finishScopeImport();
    message('scope-status', '已取消此次导入。');
    if (active) $('scope-panel').open = false;
    $(result ? 'result-title' : active ? 'week-files' : 'scope-files').focus();
  });
  $('save-scope').addEventListener('click', confirmScope);
  $('week-files').addEventListener('change', importWeek);
  $('week').addEventListener('input', refreshReview);
  for (const name of window.WRITER.fullHeaders) {
    const th = document.createElement('th');
    th.scope = 'col'; th.textContent = name;
    $('preview-head').append(th);
  }
  $('preview-details').addEventListener('toggle', paintTablePreview);
  for (const [id, event] of [['preview-building','change'], ['preview-room','input']]) {
    $(id).addEventListener(event, () => { previewPage = 0; paintTablePreview(); });
  }
  $('preview-prev').addEventListener('click', () => { previewPage--; paintTablePreview(); });
  $('preview-next').addEventListener('click', () => { previewPage++; paintTablePreview(); });
  $('generate').addEventListener('click', event => { if (event.detail <= 1) generate(); });
  $('full-link').addEventListener('click', event => {
    if (event.detail > 1) event.preventDefault();
    else recordBrowserDownload();
  });
  // 筛选工作簿复用原生保存窗口，但不更新全表历史。
  async function saveFiltered(name, bytes) {
    const id = crypto.randomUUID();
    const base64 = await excelBase64(bytes);
    return new Promise((resolve,reject) => {
      function finish(event) {
        const reply = event.data;
        if (reply?.type !== 'excel-saved' || reply.id !== id) return;
        desktop.removeEventListener('message',finish);
        if (reply.status === 'failed') reject(new Error(reply.error || '无法写入工作簿。'));
        else resolve(reply.status === 'saved' ? '已保存到 '+reply.path : '已取消保存。');
      }
      desktop.addEventListener('message',finish);
      try { desktop.postMessage({ type:'save-excel',id,name,base64 }); }
      catch (error) { desktop.removeEventListener('message',finish); reject(error); }
    });
  }

  // 旧桌面版的记录以名单版本为键。同学期同周优先用最后成功写盘的那一份。
  function importPreviousWeeks() {
    for (const term of new Set(registry.entries.map(e=>e.term).filter(Boolean))) {
      try {
        const previous = window.DORM_ARCHIVE.read(term), missing = new Map();
        const reports = desktopHistory(term).filter(r=>r.at).sort((a,b)=>b.at-a.at);
        for (const record of reports) {
          const week = window.DORM_STATS.weekNumber(record.week);
          if (previous.has(week) || missing.has(week)) continue;
          if (!record.report.rows.every(r=>r.roomScore===null || Number.isFinite(r.roomScore))) continue;
          missing.set(week,window.DORM_STATS.snapshot(record.report));
        }
        if (missing.size) window.DORM_ARCHIVE.save(term,previous,[...missing.values()]);
      } catch (error) {
        showStorageProblem('migration','部分旧周报未能纳入筛查。请保留原文件并从「历史统计」导入。'+error.message);
      }
    }
  }
  if (desktop) desktop.addEventListener('message', finishDesktopSave);
  if (desktop) window.addEventListener('storage', event => {
    if (event.key === null || (event.key.startsWith(prefix) && event.key.includes('.history.'))) paintRecentExports();
  });
  paintUploadSource();
  for (const kind of ['scope','week']) { bindDropzone(kind); uploadSelection(kind); }
  restoreRange();
  if (desktop) importPreviousWeeks();
  // 只把当前可用的周报预览交给筛查模块，切换名单期间不使用上一份结果。
  window.DORM_FILTER.start(() => result && reportScope && !importingScope
    ? { term: reportScope.term, report: result } : null, desktop ? saveFiltered : null);
})();
