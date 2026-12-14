// 筛查页和周报页只共享只读快照。筛选、排序不会改变导出的原始周报。
(function(root) {
  'use strict';
  const S = root.DORM_STATS, A = root.DORM_ARCHIVE;
  const $ = id => document.getElementById(id);
  const limitKey = 'cn.dorm.filter.limit';
  const captions = {weekly:'本周低分筛查',history:'历史低分统计',detail:'寝室档案'};
  const num = value => value == null ? '—' : String(Number(value.toFixed(2)));
  const pct = value => value == null ? '—' : (value*100).toFixed(2)+'%';
  const asWeek = n => '第'+n+'周';
  const show = (id,visible) => { $(id).hidden = !visible; };
  const set = (id,value) => { $(id).textContent = value; };
  function element(tag,content,cls) {
    const el = document.createElement(tag);
    if (content !== undefined) el.textContent = content;
    if (cls) el.className = cls;
    return el;
  }
  function options(id, pairs, selected) {
    const box = $(id), preferred = String(selected ?? box.value);
    box.replaceChildren(...pairs.map(([v,label]) => new Option(label,v)));
    if (pairs.some(([v]) => String(v) === preferred)) box.value = preferred;
  }
  function status(text='',error=false) {
    set('filter-message',text);
    $('filter-message').classList.toggle('error',error);
  }
  function metrics(items) {
    const box = $('filter-metrics');
    box.replaceChildren();
    for (const [name,value,accent] of items) {
      const item = element('div',undefined,accent?'accent':'');
      item.append(element('dt',name),element('dd',value));
      box.append(item);
    }
  }
  let saveNative, getPreview, view = 'work', term = '', live = null, stored = new Map(), weeks = [];
  let includeLive = true, output = null, selectedRoom = '';
  function semesterNames() {
    let list = [];
    try { list = A.terms(); } catch (_) { status('无法读取本机历史，请检查浏览器的存储权限。',true); }
    return [...new Set([live?.term,...list,...Array.from($('report-term').options,o => o.value)].filter(Boolean))];
  }
  function load(semester, preferredWeek) {
    const names = semesterNames();
    term = names.includes(semester) ? semester : names[0] || '';
    options('filter-term',names.map(t=>[t,t]),term);
    try { stored = A.read(term); }
    catch (error) { stored = new Map(); status('读取历史失败。'+error.message,true); }
    refresh(preferredWeek,true);
  }
  function refresh(preferredWeek,reset) {
    const current = live?.term === term ? live.item : null;
    const old = current && stored.get(current.week);
    const different = current && !A.same(old,current);
    const available = new Map(stored);
    if (different && (includeLive || !old)) available.set(current.week,current);
    weeks = [...available.values()].sort((a,b)=>a.week-b.week);
    show('archive-preview',!!different);
    const note = $('preview-description');
    note.replaceChildren();
    note.hidden = !different;
    if (different) {
      set('archive-preview','归档'+asWeek(current.week)+'预览');
      note.append(asWeek(current.week)+' · ');
      if (old) {
        const button = element('button',includeLive?'改看已归档数据':'改看当前预览','secondary');
        button.onclick = () => { includeLive = !includeLive; refresh(current.week,false); };
        note.append(includeLive?'当前采用未归档预览，原归档保持不变。':'当前采用归档，周报预览有不同内容。',button);
      } else note.append('当前预览已参与统计，尚未归档。换表前请归档或下载全表。');
    }
    show('empty-archive',!weeks.length);
    show('analysis-controls',!!weeks.length);
    show('analysis-results',!!weeks.length);
    if (!weeks.length) return;
    const latest = weeks.at(-1).week;
    options('filter-week',weeks.slice().reverse().map(w=>[w.week,asWeek(w.week)+(w===current?' · 预览':'')]),preferredWeek || latest);
    if (reset) {
      $('from-week').value = 1;
      $('to-week').value = latest;
      clearSearch();
    }
    render();
  }
  function clearSearch() {
    $('filter-building').value = '';
    $('filter-room').value = '';
    $('min-times').value = 1;
    selectedRoom = '';
  }
  function navigate(next,roomKey) {
    const entering = view === 'work';
    const fromWeekly = view === 'weekly';
    view = next;
    document.querySelectorAll('#analysis-nav button').forEach(b=>{
      if (b.dataset.tab === view) b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    });
    show('workspace',view==='work');
    show('analysis',view!=='work');
    window.scrollTo(0,0);
    if (view==='work') return;
    const weekly = view === 'weekly', detail = view === 'detail';
    set('analysis-title',captions[view]);
    show('pick-week',weekly);
    show('from-field',!weekly);
    show('to-field',!weekly);
    show('sort-field',!detail);
    show('choose-room',detail);
    show('min-field',view==='history');
    options('filter-sort',weekly ? [['asc','得分从低到高'],['desc','得分从高到低'],['room','楼栋与房号']]
      : [['lows','低分次数优先'],['rate','低分率优先'],['min','最低分优先'],['room','楼栋与房号']]);
    if (entering) {
      status();
      const p = getPreview();
      live = p && {term:p.term,item:S.snapshot(p.report)};
      includeLive = true;
      load(live?.term || term || $('report-term').value,live?.item.week);
    } else {
      if (roomKey) {
        selectedRoom = roomKey;
        $('filter-room').value = '';
        $('filter-building').value = '';
        // 从周报点入时展示全学期，从统计表点入则沿用用户选定的周次。
        if (fromWeekly) {
          $('from-week').value = 1;
          $('to-week').value = weeks.at(-1).week;
        }
      }
      render();
    }
  }
  function table(title,headers,rows,help,filename) {
    set('table-title',title);
    set('filter-help',help);
    const head = element('tr');
    for (const name of headers) head.append(element('th',name));
    $('filter-head').replaceChildren(head);
    const body = document.createDocumentFragment();
    for (const {values,key,highlight} of rows) {
      const tr = element('tr');
      values.forEach((v,i) => {
        const td = element('td',v,highlight===i?'low':'');
        if (i===0 && key) {
          const link = element('button',v,'room-link');
          link.onclick = () => navigate('detail',key);
          link.title = '查看 '+v+' 的寝室档案';
          td.replaceChildren(link);
        }
        tr.append(td);
      });
      body.append(tr);
    }
    if (!rows.length) {
      const tr = element('tr'), td = element('td','没有符合当前条件的记录','no-match');
      td.colSpan = headers.length;
      tr.append(td); body.append(tr);
    }
    $('filter-body').replaceChildren(body);
    $('filter-table').scrollTop = 0;
    $('export-filter').disabled = !rows.length;
    output = {title:term+' · '+filename,headers,body:rows.map(r=>r.values)};
  }
  function weeklyView(rooms,limit,week) {
    const checked = rooms.filter(r=>r.count>0).length;
    const count = rooms.filter(r=>r.lows>0).length;
    const records = rooms.flatMap(r=>r.rows.filter(row=>S.low(row,limit)));
    const sort = $('filter-sort').value;
    records.sort((a,b)=>(sort==='room'?0:sort==='desc'?b.score-a.score:a.score-b.score)||S.order(a,b));
    metrics([['筛选范围',rooms.length+' 间'],['总分有效',checked+' 间'],['低分寝室',count+' 间',true],
      ['低分寝室占比',pct(checked?count/checked:null)],['无有效总分',rooms.length-checked+' 间']]);
    table(asWeek(week)+' · 低于 '+limit+' 分的记录（'+records.length+' 条）',
      ['寝室','班级','检查日期','总分','距标准线','1 床','2 床','3 床','4 床'],
      records.map(r=>({key:S.id(r),highlight:3,values:[S.label(r),r.cls||'—',r.legacy?'旧表周均分':r.date,
        r.score,Number((limit-r.score).toFixed(10)),...r.beds.map(b=>b??'—')]})),
      '同寝室多次低分逐条列出，占比按总分有效的寝室去重计算。点击寝室号查看历史。',
      asWeek(week)+'低分筛查 · 低于'+limit+'分');
  }
  function historyView(rooms,limit,period) {
    const min = $('min-times').valueAsNumber;
    const list = rooms.filter(r=>r.lows>=min);
    const sort = $('filter-sort').value;
    const compare = {room:S.order,lows:(a,b)=>b.lows-a.lows,rate:(a,b)=>(b.rate??-1)-(a.rate??-1),
      min:(a,b)=>(a.min??Infinity)-(b.min??Infinity)}[sort];
    list.sort((a,b)=>compare(a,b)||S.order(a,b));
    const sum = field => rooms.reduce((n,r)=>n+r[field],0);
    metrics([['范围内寝室',rooms.length+' 间'],['有效记录',sum('count')+' 条'],['低分记录',sum('lows')+' 条',true],
      ['有低分的寝室',rooms.filter(r=>r.lows).length+' 间'],['符合次数要求',list.length+' 间',true]]);
    table('低于 '+limit+' 分至少 '+min+' 次（'+list.length+' 间）',
      ['寝室','有效记录','低分次数','低分周数','低分率','平均分','最低分'],
      list.map(r=>({key:r.key,highlight:r.lows?2:-1,values:[S.label(r),r.count,r.lows,r.lowWeeks,pct(r.rate),
        r.average===null?'—':Number(num(r.average)),r.min??'—']})),
      '点击寝室号查看逐次成绩。低分率按有效记录计算，缺查和缺分不计。最低次数设为 0 可查看所有寝室。',
      period+'低分统计 · 低于'+limit+'分至少'+min+'次');
  }
  function detailView(rooms,limit,period) {
    options('room-list',rooms.map(r=>[r.key,S.label(r)]),selectedRoom);
    const room = rooms.find(r=>r.key===$('room-list').value);
    show('trend',!!room);
    if (!room) {
      metrics([]);
      table('寝室档案',['寝室'],[],'请调整楼栋、房号或周次范围。','');
      return;
    }
    selectedRoom = room.key;
    metrics([['有效记录',room.count+' 条'],['低于 '+limit+' 分',room.lows+' 次',true],
      ['低分周数',room.lowWeeks+' 周'],['低分率',pct(room.rate)],['平均 / 最低',num(room.average)+' / '+num(room.min)]]);
    set('trend-title',S.label(room)+' · 历次成绩');
    root.DORM_CHART.plot($('plot'),room.rows,limit);
    $('bands').replaceChildren(...[90,85,80,70,60].map(n=>element('span','低于 '+n+' 分　'+room.rows.filter(r=>S.low(r,n)).length+' 次')));
    table('逐次检查明细',['周次','检查日期','班级','1 床','2 床','3 床','4 床','总分','状态'],
      room.rows.map(r=>({highlight:S.low(r,limit)?7:-1,values:[asWeek(r.week),r.legacy?'旧表周均分':r.date,r.cls||'—',
        ...r.beds.map(b=>b??'—'),r.score??'—',!S.valid(r)?(r.date==='—'?'未查到':'总分缺失'):S.low(r,limit)?'低分':'达标']})),
      '按寝室位置追踪，人员调整后仍统计同一房间。图中断线表示周次不连续或缺少总分。各分数线的次数可重叠。',
      S.label(room)+' · '+period+'寝室档案 · 标准'+limit+'分');
  }
  function render() {
    if (view==='work' || !weeks.length) return;
    const weekly = view==='weekly';
    const limit = $('limit').valueAsNumber, min = $('min-times').valueAsNumber;
    const start = weekly?Number($('filter-week').value):$('from-week').valueAsNumber;
    const end = weekly?start:$('to-week').valueAsNumber;
    const problem = !(limit>=0 && limit<=100)?'请填写 0 到 100 之间的标准分，可用小数。'
      : !S.validWeek(start) || !S.validWeek(end) || start>end?'请输入正确的起止周次，起始周不能大于截至周。'
      : view==='history' && (!Number.isSafeInteger(min) || min<0)?'最低次数应为非负整数。':'';
    show('valid-results',!problem);
    show('invalid-filter',!!problem);
    set('invalid-filter',problem);
    set('coverage','');
    for (const b of $('presets').children) b.setAttribute('aria-pressed',String(Number(b.textContent)===limit));
    if (problem) return;
    const range = weeks.filter(w=>w.week>=start && w.week<=end);
    const numbers = range.map(w=>w.week);
    const gaps = S.gaps(numbers,start,end);
    const legacy = range.filter(w=>w.legacy).map(w=>w.week);
    set('coverage',(weekly?'':('已收录 '+range.length+' / '+(end-start+1)+' 周。'+(gaps?'未收录第 '+gaps+' 周。':'')))
      +(legacy.length?'第 '+legacy.join('、')+' 周为旧版周均分，每间每周按一条统计。':'')
      +'仅统计严格低于标准线的有效总分，0 分计入，缺分不计。');
    const grouped = S.group(range,limit);
    const buildings = [...new Set(grouped.map(r=>r.bld))];
    options('filter-building',[['','全部楼栋'],...buildings.map(b=>[b,b])]);
    const building = $('filter-building').value;
    const query = root.CORE.toText($('filter-room').value).replace(/\s/g,'').toUpperCase().replace(/[－—–_]/g,'-');
    const rooms = grouped.filter(r=>(!building || building===r.bld) && (query.includes('-') ? S.label(r).includes(query) : r.room.includes(query)));
    const period = '第'+start+'–'+end+'周';
    show('trend',view==='detail');
    if (weekly) weeklyView(rooms,limit,start);
    else if (view==='history') historyView(rooms,limit,period);
    else detailView(rooms,limit,period);
  }

  async function download() {
    if (!output?.body.length) return;
    const data = output;
    try {
      const book = new root.ExcelJS.Workbook();
      const sheet = book.addWorksheet(captions[view]);
      root.WRITER.writeTable(sheet,{...data,widths:data.headers.map((_,i)=>i<3?22:15),landscape:true});
      sheet.autoFilter = {from:{row:2,column:1},to:{row:data.body.length+2,column:data.headers.length}};
      const buffer = await book.xlsx.writeBuffer();
      const name = data.title.replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';
      if (saveNative) {
        status('请选择保存位置。');
        status(await saveNative(name,buffer));
        return;
      }
      const url = URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a = element('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch (error) { status('导出失败。'+error.message,true); }
  }

  function archive(semester,item) {
    const original = A.read(semester);
    const old = original.get(item.week);
    if (A.same(old,item)) return '本周内容已归档，未重复累计。';
    if (old && !root.confirm(semester+' '+asWeek(item.week)+' 已有 '+old.rows.length+' 行，是否用本次的 '+item.rows.length+' 行整周替换？取消将保留原归档。'))
      return '已保留原归档，本次预览未写入历史。';
    A.save(semester,original,[item]);
    return '已归档 '+semester+' '+asWeek(item.week)+'。';
  }
  // 网页能确认 Excel 已生成并发起下载，无法知道用户最终是否保存到磁盘。
  function archiveDownload(semester,report) {
    try { $('export-status').textContent += ' '+archive(semester,S.snapshot(report)); }
    catch (error) { $('export-status').textContent += ' 历史归档失败。'+error.message; }
  }
  function start(preview,native) {
    saveNative = native;
    if (native) set('storage-description','周报保存成功后自动归档，也可手动归档。数据仅保存在本机，请保留原始 Excel。');
    getPreview = preview;
    const open = root.DORM_IMPORT.setup((semester,items)=>{
      includeLive = false;
      load(semester,Math.max(...items.map(e=>e.week)));
      status('已归档 '+semester+' 的 '+items.length+' 周全表。');
    });
    $('open-import').onclick = $('import-empty').onclick = () => {
      const today = new Date(), spring = today.getMonth()<=6 && today.getMonth()>=1;
      open(term || String(today.getFullYear()-(today.getMonth()===0?1:0))+(spring?'春':'秋'),semesterNames());
    };
    $('archive-preview').onclick = () => {
      if (live?.term!==term) return;
      try {
        status(archive(term,live.item));
        stored = A.read(term);
        refresh(Number($('filter-week').value),false);
      } catch (error) { status('归档失败。'+error.message,true); }
    };
    document.querySelectorAll('#analysis-nav button').forEach(b=>b.onclick=()=>navigate(b.dataset.tab));
    $('inspect-week').onclick = () => navigate('weekly');
    $('go-work').onclick = () => navigate('work');
    $('filter-term').onchange = () => { status(); includeLive=true; load($('filter-term').value); };
    $('filter-week').onchange = () => { clearSearch(); render(); };
    $('room-list').onchange = () => { selectedRoom=$('room-list').value; render(); };
    for (const id of ['from-week','to-week','filter-room','min-times']) $(id).oninput = render;
    for (const id of ['filter-building','filter-sort']) $(id).onchange = render;
    try {
      const value = localStorage.getItem(limitKey);
      if (value && Number(value)>=0 && Number(value)<=100) $('limit').value = value;
    } catch (_) { /* 存储不可用时仍可查询本周 */ }
    $('limit').oninput = () => {
      const n = $('limit').valueAsNumber;
      if (n>=0 && n<=100) {
        try { localStorage.setItem(limitKey,String(n)); }
        catch (_) { status('浏览器无法记住标准分，本次仍可筛选。',true); }
      }
      render();
    };
    for (const button of $('presets').children) button.onclick=()=>{
      $('limit').value = button.textContent;
      $('limit').oninput();
    };
    $('clear-filter').onclick = () => {
      clearSearch();
      $('filter-sort').selectedIndex=0;
      $('from-week').value=1;
      $('to-week').value=weeks.at(-1).week;
      $('limit').value=85;
      $('limit').oninput();
    };
    $('export-filter').onclick = download;
  }
  root.DORM_FILTER = {start,archiveDownload,archive};
})(globalThis);
