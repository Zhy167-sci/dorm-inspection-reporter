// 使用原生 SVG 画图，离线打开也可交互。缺查和未导入的周次断开连线。
(function(root) {
  'use strict';
  function plot(box, rows, limit) {
    box.replaceChildren();
    const S = root.DORM_STATS;
    const scores = rows.filter(S.valid).map(r => r.score);
    if (!scores.length) {
      box.textContent = '这段时间没有有效总分。';
      return;
    }
    const width = Math.max(680, 120 + rows.length*68);
    const min = Math.floor(Math.min(...scores,limit)/10)*10;
    const max = Math.max(min+10,Math.ceil(Math.max(...scores,limit)/10)*10);
    const y = v => 178 - (v-min)*148/(max-min);
    const x = i => rows.length === 1 ? width/2 : 58 + (width-158)*i/(rows.length-1);
    function svg(parent,tag,props,caption) {
      const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
      for (const [key,value] of Object.entries(props)) node.setAttribute(key,value);
      if (caption !== undefined) node.textContent = caption;
      parent.append(node);
      return node;
    }
    const canvas = svg(box,'svg',{viewBox:'0 0 '+width+' 218',role:'group','aria-label':'各次寝室成绩'});
    canvas.style.minWidth = width+'px';
    const line = (x1,y1,x2,y2,stroke,extra={}) => svg(canvas,'line',{x1,y1,x2,y2,stroke,...extra});
    const label = (a,b,value,fill='#64796c') => svg(canvas,'text',{x:a,y:b,fill,'text-anchor':'middle'},value);
    for (let i=0;i<=4;i++) {
      const v = min+(max-min)*i/4;
      line(42,y(v),width-74,y(v),'#dfe9df');
      label(21,y(v)+4,v);
    }
    line(42,y(limit),width-74,y(limit),'#ab661d',{'stroke-dasharray':'6 4','stroke-width':1.5});
    label(width-38,y(limit)+4,limit+' 分','#8b520e');
    rows.forEach((r,i) => {
      const last = rows[i-1];
      if (last && S.valid(last) && S.valid(r) && r.week-last.week <= 1)
        line(x(i-1),y(last.score),x(i),y(r.score),'#51937b',{'stroke-width':2.5});
    });
    rows.forEach((r,i) => {
      const a = x(i);
      label(a,204,'第'+r.week+'周');
      if (!S.valid(r)) { label(a,164,'缺分'); return; }
      const b = y(r.score), below = S.low(r,limit), fill = below ? '#b54029' : '#14694e';
      const title = ['第'+r.week+'周',r.legacy?'旧表周均分':r.date,r.score+' 分',below?'低分':'达标'].join(' · ');
      const group = svg(canvas,'g',{tabindex:0,'aria-label':title,role:'img'});
      svg(group,'title',{},title);
      svg(group,'circle',{cx:a,cy:b,r:12,fill:'transparent'});
      if (below) svg(group,'rect',{x:a-5,y:b-5,width:10,height:10,transform:'rotate(45 '+a+' '+b+')',fill});
      else svg(group,'circle',{cx:a,cy:b,r:5,fill});
      label(a,b-12,r.score,fill).style.pointerEvents='none';
    });
  }
  root.DORM_CHART = {plot};
})(globalThis);
