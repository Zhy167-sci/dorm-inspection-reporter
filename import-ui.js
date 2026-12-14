// 先在内存中完成整批校验。只有用户按下「确认导入」后才写入历史。
(function(root) {
  'use strict';
  const A = root.DORM_ARCHIVE, S = root.DORM_STATS;
  function setup(onCommit) {
    const $ = id => document.getElementById(id);
    const dialog = $('import-dialog'), files = $('import-files'), term = $('import-term');
    const info = $('import-info'), commit = $('commit-import'), allow = $('allow-overwrite');
    let batch = [], sequence = 0, pending = null;
    function check() {
      pending = null;
      commit.disabled = true;
      $('confirm-overwrite').hidden = true;
      info.classList.remove('error');
      if (!batch.length) return;
      try {
        const semester = term.value.trim();
        const original = A.read(semester), incoming = new Map(), replaced = [];
        let skipped = 0, failed = false;
        for (const file of batch) {
          const week = file.data?.week || Number(file.field?.value);
          const entry = {...file.data,week};
          let problem = file.error;
          if (!problem && !S.validWeek(week)) problem = '请补填周次';
          if (!problem && incoming.has(week) && !A.same(incoming.get(week),entry))
            problem = '同一周存在两份不同的全表，请重新选择';
          if (problem) {
            failed = true;
            file.note.textContent = problem;
          } else if (incoming.has(week)) {
            file.note.textContent = '本批重复，跳过';
            skipped++;
          } else {
            incoming.set(week,entry);
            const old = original.get(week);
            const duplicate = A.same(old,entry);
            if (duplicate) skipped++;
            if (old && !duplicate) replaced.push(week);
            const number = entry.rows.filter(S.valid).length;
            file.note.textContent = (entry.legacy?'旧版周均分 · ':'') + number + ' 条有效 / 共 ' + entry.rows.length
              + ' 行 · ' + (duplicate?'已归档，跳过':old?'替换已有记录':'新增');
          }
          file.note.classList.toggle('low', !!problem);
        }
        if (failed) throw new Error('请先处理上方提示。本批文件尚未写入。');
        if (!semester) throw new Error('请填写归入的学期。');
        const changes = [...incoming.values()].filter(e => !A.same(original.get(e.week),e));
        $('confirm-overwrite').hidden = !replaced.length;
        info.textContent = '将写入 '+changes.length+' 周，跳过 '+skipped+' 份重复文件。'
          + (replaced.length?'将整周替换第 '+replaced.join('、')+' 周。':'')
          + (changes.some(e=>e.legacy)?'旧表只保留周均分，每间每周按一条统计。':'');
        pending = {semester,original,changes};
        commit.disabled = !changes.length || (replaced.length > 0 && !allow.checked);
      } catch (error) {
        info.textContent = error.message;
        info.classList.add('error');
      }
    }
    function update() { allow.checked = false; check(); }
    term.oninput = update;
    allow.onchange = check;
    files.onchange = async () => {
      const token = ++sequence;
      batch = [];
      $('import-list').replaceChildren();
      update();
      info.textContent = '正在读取全表…';
      const items = [];
      for (const file of Array.from(files.files)) {
        const item = {};
        try { item.data = A.parse(file.name,await file.arrayBuffer()); }
        catch (error) { item.error = error.message; }
        if (token !== sequence) return;
        const row = document.createElement('div'), title = document.createElement('strong');
        title.textContent = file.name;
        item.note = document.createElement('span');
        row.append(title);
        if (item.data && !item.data.week) {
          item.field = document.createElement('input');
          Object.assign(item.field,{type:'number',min:'1',placeholder:'周次',oninput:update});
          item.field.setAttribute('aria-label',file.name+' 的周次');
          row.append(item.field);
        } else {
          const week = document.createElement('span');
          week.textContent = item.data?'第'+item.data.week+'周':'';
          row.append(week);
        }
        row.append(item.note);
        $('import-list').append(row);
        items.push(item);
      }
      batch = items;
      info.textContent = '';
      update();
    };
    commit.onclick = () => {
      if (!pending || commit.disabled) return;
      const {semester,original,changes} = pending;
      try { A.save(semester,original,changes); }
      catch (error) { check(); info.textContent = error.message; info.classList.add('error'); return; }
      dialog.close();
      onCommit(semester,changes);
    };
    $('cancel-import').onclick = () => dialog.close();
    dialog.onclose = () => { sequence++; batch = []; pending = null; files.value = ''; };
    return function open(semester,terms) {
      $('all-terms').replaceChildren(...terms.map(t=>new Option(t,t)));
      term.value = semester;
      $('import-list').replaceChildren();
      info.textContent = '';
      update();
      dialog.showModal();
    };
  }
  root.DORM_IMPORT = {setup};
})(globalThis);
