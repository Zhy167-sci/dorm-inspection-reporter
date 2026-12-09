(function(root) {
  'use strict';
  const R = root.DORM_ROSTER;
  const el = (tag, value) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  };
  function field(parent, title, control) {
    const label = el('label', title);
    label.append(control);
    parent.append(label);
    return control;
  }

  function sheets(container, list, formats, update) {
    container.replaceChildren();
    for (const sheet of list) {
      const panel = el('details');
      panel.className = 'roster-sheet';
      panel.open = sheet.map.room < 0;
      const title = el('summary');
      const inner = el('div');
      inner.className = 'inner';
      const draw = focusField => {
        inner.replaceChildren();
        if (sheet.scoreSheet) {
          title.textContent = sheet.source + ' · 评分页';
          inner.textContent = '如需用上周交付的查寝全表设置范围，请在范围来源选择「上周查寝成品」。';
          return;
        }
        title.textContent = sheet.source + (sheet.included ? ' · 核对列与原始样例' : ' · 已排除');
        const include = el('input');
        include.type = 'checkbox';
        include.checked = sheet.included;
        field(inner, '纳入这张工作表 ', include);
        include.onchange = () => { sheet.included = include.checked; draw('include'); update(); };
        if (focusField === 'include') include.focus();
        if (!sheet.included) return;
        const fields = el('div');
        fields.className = 'fields';
        inner.append(fields);
        const header = field(fields, '表头所在行', el('input'));
        header.type = 'number';
        header.min = sheet.offset + 1;
        header.max = sheet.offset + sheet.rows.length;
        header.value = sheet.offset + sheet.header + 1;
        header.onchange = () => {
          const idx = Number(header.value) - sheet.offset - 1;
          if (Number.isInteger(idx) && idx >= 0 && idx < sheet.rows.length) R.configure(sheet, idx, formats);
          draw('header'); update();
        };
        if (focusField === 'header') header.focus();
        const headings = sheet.rows[sheet.header];
        for (const [key, caption] of Object.entries(R.titles)) {
          const select = field(fields, caption, el('select'));
          select.add(new Option(key === 'room' ? '请选择' : '未提供', '-1'));
          headings.forEach((v,i) => select.add(new Option((i+1) + ' · ' + (v || '无列名'), i)));
          select.value = sheet.map[key];
          select.onchange = () => { sheet.map[key] = Number(select.value); sheet.fixes.clear(); update(); };
        }
        const sample = el('div');
        sample.className = 'sample';
        const table = el('table');
        sheet.rows.slice(sheet.header, sheet.header + 4).forEach((row,i) => {
          const tr = table.insertRow();
          for (const cell of row) tr.append(el(i ? 'td' : 'th', cell));
        });
        sample.tabIndex = 0;
        sample.setAttribute('role','region');
        sample.setAttribute('aria-label', sheet.source + ' 原始样例');
        sample.append(table); inner.append(sample);
        const reset = el('button', '重置本表的逐行修正');
        reset.type = 'button'; reset.className = 'secondary';
        reset.onclick = () => { sheet.fixes.clear(); update(); };
        inner.append(reset);
      };
      draw(); panel.append(title,inner); container.append(panel);
    }
  }

  function problems(container, items, update) {
    container.replaceChildren();
    if (!items.length) return;
    container.append(el('p', '有 ' + items.length + ' 行不能确定寝室。请补全楼栋和房号，或勾选忽略后应用。'));
    const list = el('ul');
    list.className = 'issue-list';
    const edits = [];
    for (const item of items) {
      const row = el('li'); row.className = 'issue';
      row.append(el('p', [item.where,item.person,item.block,item.raw].filter(Boolean).join(' · ')));
      const fields = el('div'); fields.className = 'fields';
      const correction = item.sheet.fixes.get(item.i);
      const bld = field(fields, '楼栋', el('input')), room = field(fields, '寝室号', el('input'));
      bld.type = room.type = 'text';
      bld.value = correction?.building ?? item.block;
      room.value = correction?.room ?? item.raw;
      const skip = field(fields, '忽略此行', el('input')); skip.type = 'checkbox';
      const reason = field(fields, '原因（选填）', el('input')); reason.type = 'text';
      edits.push(() => item.sheet.fixes.set(item.i, {building:bld.value,room:room.value,skip:skip.checked,reason:reason.value.trim()}));
      row.append(fields); list.append(row);
    }
    const apply = el('button', '应用逐行处理');
    apply.type = 'button';
    apply.onclick = () => { edits.forEach(save => save()); update(); };
    container.append(list,apply);
  }
  root.DORM_ROSTER_UI = {sheets, problems};
})(globalThis);
