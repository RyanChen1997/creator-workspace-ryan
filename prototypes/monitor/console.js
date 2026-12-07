'use strict';
const $ = selector => document.querySelector(selector);
const fmt = n => n.toLocaleString('en-US');
const signed = n => (n >= 0 ? '+' : '−') + fmt(Math.abs(n));
const id = i => String(i + 1).padStart(2, '0');
const periods = [7, 15, 30];
const channels = [
  ['B 站','BILIBILI','#83c7ec',46820,1042,2580,4860],
  ['小红书','REDNOTE','#ee8e94',32450,824,1620,3470],
  ['抖音','DOUYIN','#a0dcd5',24760,653,1416,2910],
  ['视频号','CHANNELS','#eeb379',10380,236,587,1140],
  ['公众号','WECHAT','#9cc68a',8560,142,368,708],
  ['X','X','#c1c7cb',3210,-18,56,148],
  ['YouTube','YOUTUBE','#e97f71',2460,95,221,462]
];
// All graphs and readouts share the same 31 daily snapshots, including the baseline.
function series(row, k) {
  const anchors = [[0,row[3]-row[6]],[15,row[3]-row[5]],[23,row[3]-row[4]],[30,row[3]]];
  return Array.from({length:31}, (_, day) => {
    const a = anchors.findIndex(p => p[0] >= day);
    if (anchors[a][0] === day) return anchors[a][1];
    const [s,v] = anchors[a-1], [e,w] = anchors[a], t = (day-s)/(e-s);
    const texture = Math.sin(t*Math.PI)*(0.155*Math.sin(day*1.17+k*.44)+0.084*Math.cos(day*2.65+k*.73));
    return Math.round(v + (w-v)*(t + texture));
  });
}
const histories = channels.map(series);
const totals = histories[0].map((_,i) => histories.reduce((s,h) => s+h[i],0));
const gain = (arr,d) => arr[30]-arr[30-d];
const works = [
  {title:'给口播剪掉重复句',type:'口播剪辑',duration:'03:42',date:'2026.06.28',segments:[['00:00','先听这两遍','“今天来讲一下剪辑。”同一句开场，我录了两遍。先别急着删，听哪一遍最自然。'],['00:24','把重复句标出来','把字幕摊在时间线上，用同一个颜色标出意思相同的句子。只留语气完整的一句，前后各留半拍。'],['02:31','闭上眼睛检查剪点','最后不看画面，只听一遍。听不出中间断过，再回到画面上处理跳切。']],copy:[['B 站','口播里的重复句，我这样做取舍','从两遍开场里选一句，再沿着呼吸点把剪点接好。','口播剪辑'],['小红书','剪口播，先别删掉第一遍','我把两遍录音并排听，只留说得最自然的一遍。','剪辑笔记']]},
  {title:'我怎样整理七个平台的封面',type:'封面系统',duration:'04:16',date:'2026.06.24',segments:[['00:00','先看裁掉的地方','同一张封面，到了竖版预览里，标题的最后两个字没了。先把七个平台的裁切框放在一起。'],['00:48','定一个安全区域','主标题和人物都往交集里放。角落的期数和装饰线不用跟着缩，竖版另排一次。'],['03:08','按比例归档','导出时把画幅写进文件名。下次换平台，从同一份作品的封面目录里拿。']],copy:[['B 站','七个平台的封面，哪些元素能共用？','用同一组裁切框检查标题、人物和角标，再决定哪些画幅需要重排。','封面设计'],['小红书','我的多平台封面整理方法','先统一命名，再按比例分别排版，发布前看一眼小图预览。','封面排版']]},
  {title:'把一篇长文改成三条短片',type:'内容改编',duration:'05:08',date:'2026.06.19',segments:[['00:00','不要直接切成三段','一篇长文有起承转合，但第三条短片的观众不一定看过第一条。每条都需要自己的开头。'],['01:06','每条只回答一个问题','挑出最常被问的三个问题，分别配上一个例子。把必要的背景压到一句话里。'],['04:12','打乱顺序试听','先放第二条，再放第一条。如果都能独立听懂，这次拆分就完成了。']],copy:[['B 站','把长文拆成能独立观看的三条短片','不靠上一集补背景，三个问题各用一个例子回答。','短片脚本'],['小红书','一篇长文，怎么剪出三条短片','不按字数平分。先找出三个问题，让每条短片都有自己的结尾。','内容改编']]}
];
const tabs = ['脚本','封面','平台文案'];
let days=30, selected=-1, tab=0, platform=0;
function menu(open) { document.body.classList.toggle('menu-open',open); $('.menu').setAttribute('aria-expanded',open); }
function expand(open) { $('#works').setAttribute('aria-expanded',open); $('#programs').hidden=!open; }
function drawNav() {
  $('#programs').innerHTML=works.map((w,i)=>`<button data-work="${i}" class="program ${selected===i?'on':''}" ${selected===i?'aria-current="page"':''}><img src="covers/${id(i)}.svg" width="48" height="35" alt=""><span><small>PGM / ${id(i)}</small><b>${w.title}</b></span></button>`).join('');
  $('#overview').classList.toggle('current',selected<0);
  if(selected<0) $('#overview').setAttribute('aria-current','page'); else $('#overview').removeAttribute('aria-current');
}
function heading(title,kicker,meta){ return `<header class="pagehead"><div><small class="kicker">${kicker}</small><h1>${title}</h1></div><span class="stamp">${meta}</span></header>`; }
function mini(arr,colour){const min=Math.min(...arr),span=Math.max(...arr)-min;return `<svg class="spark" aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none"><path d="${arr.map((v,i)=>(i?'L':'M')+(1+i*98/30).toFixed(1)+' '+(21-(v-min)/Math.max(1,span)*18).toFixed(1)).join(' ')}" fill="none" stroke="${colour}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;}
const dateLabel=i=>i===0?'05/31':`06/${String(i).padStart(2,'0')}`;
function chart(){
  const a=totals.slice(-(days+1)), lo=Math.floor(Math.min(...a)/1000)*1000, hi=Math.ceil(Math.max(...a)/1000)*1000;
  const pts=a.map((v,i)=>[1+i/days*597,95-(v-lo)/(hi-lo)*90]);
  const path=pts.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' '),last=pts.at(-1);
  return `<div class="chart" role="group" aria-label="最近 ${days} 天总粉丝从 ${fmt(a[0])} 增至 ${fmt(a.at(-1))}"><div class="yaxis"><span>${fmt(hi)}</span><span>${fmt(lo)}</span></div><div class="plot"><svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#66debb" stop-opacity=".29"/><stop offset="1" stop-color="#66debb" stop-opacity=".02"/></linearGradient><pattern id="stripes" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 0V6" stroke="#8ae8c6" stroke-opacity=".17" stroke-width="1"/></pattern></defs><path d="${path}L598 100H1Z" fill="url(#fill)"/><path d="${path}L598 100H1Z" fill="url(#stripes)"/><path d="${path}" fill="none" stroke="#77e6c6" stroke-width="2.4" vector-effect="non-scaling-stroke"/></svg><span class="endpoint" style="top:${last[1]}%"></span><span class="probe" hidden><output></output></span><input id="snapshot-day" type="range" min="0" max="${days}" value="${days}" aria-valuetext="06/30，${fmt(totals[30])} 人"></div><div class="xaxis">${[0,.25,.5,.75,1].map(f=>`<span>${dateLabel(30-days+Math.round(f*days))}</span>`).join('')}</div></div>`;
}
function overview(){
 return heading('粉丝总览','MONITOR 01 / AUDIENCE','<i class="led amber"></i> 演示快照 <em>/</em> <b>2026.06.30</b>')+`
 <section class="monitor" aria-label="粉丝汇总"><div class="scope"><div class="scopehead"><span class="scope-label"><i class="scope-icon"></i> 全平台粉丝总数</span><div class="switches" aria-label="趋势时间范围">${periods.map(d=>`<button data-days="${d}" aria-pressed="${days===d}">${d}天</button>`).join('')}</div></div><div class="bigread">${fmt(totals[30])}<span>人</span></div><label class="graphlabel" for="snapshot-day"><i></i> 粉丝总量趋势 <em>/ ${days}D</em><span>逐日查看</span></label>${chart()}</div><div class="gains"><div class="racktitle"><i class="led"></i> 净增读数 <small>DELTA</small></div>${periods.map((d,i)=>`<div class="gain"><span>近 ${d} 天净增</span><strong>${signed(gain(totals,d))}</strong><i aria-hidden="true">0${i+1}</i></div>`).join('')}</div></section>
 <section class="matrix"><div class="sectionhead"><div><i class="rails"></i><h2>平台明细</h2><small>CHANNEL MATRIX</small></div><span class="count">07 <em>/</em> 通道</span></div><div class="tablewrap" role="region" aria-label="七个平台的粉丝数与净增" tabindex="0"><table><thead><tr><th>平台 / CH</th><th>粉丝数</th>${periods.map(d=>`<th>${d} 天净增</th>`).join('')}<th>30 天走势</th></tr></thead><tbody>${channels.map((c,i)=>`<tr><th><div class="channel"><small>${id(i)}</small><i style="background:${c[2]}"></i><b>${c[0]}</b></div></th><td>${fmt(c[3])}</td>${periods.map(d=>`<td class="${gain(histories[i],d)<0?'negative':'positive'}">${signed(gain(histories[i],d))}</td>`).join('')}<td>${mini(histories[i],c[2])}</td></tr>`).join('')}</tbody></table></div></section>
 <footer class="footnote"><span>统计口径：账号粉丝加总，不跨平台去重；净增已扣除取关。</span><small>END OF SNAPSHOT <b>▰▰▰</b></small></footer>`;
}
function work(){
 const w=works[selected],num=id(selected),copy=w.copy[platform];
 const content=tab===0?`<div class="filebar"><b>口播脚本.md</b><span>本地源稿 · ${w.duration}</span></div><div class="script">${w.segments.map(([t,h,p],i)=>`<article><small>${t}</small><div><h3>${h}</h3><p>${p}</p></div><i>${id(i)}</i></article>`).join('')}</div>`:tab===1?`<div class="filebar"><b>横版封面</b><span>16:9 · 本地源封面</span></div><div class="coverstage"><img src="covers/${num}.svg" alt="${w.title}的横版图形封面"></div>`:`<div class="filebar"><b>平台文案 / ${copy[0]}.md</b><span>本地草稿</span></div><div class="copybody"><div class="copybuttons">${w.copy.map(([n],i)=>`<button data-platform="${i}" aria-pressed="${i===platform}">${n}</button>`).join('')}</div><dl><dt>标题</dt><dd>${copy[1]}</dd><dt>简介</dt><dd>${copy[2]}</dd><dt>标签</dt><dd class="tag"># ${copy[3]}</dd></dl></div>`;
 return heading(w.title,`PROGRAM ${num} / 作品档案`,`<i class="led amber"></i> 演示档案`)+`<div class="projectbar"><img src="covers/${num}.svg" alt=""><div><small>节目编号</small><b>PGM—${num}</b></div><div><small>分类</small><b>${w.type}</b></div><div><small>成片时长</small><b>${w.duration}</b></div><div><small>源稿日期</small><b>${w.date}</b></div></div><div class="tabs" aria-label="档案内容">${tabs.map((t,i)=>`<button data-tab="${i}" aria-pressed="${i===tab}"><small>0${i+1}</small>${t}</button>`).join('')}</div><section class="document" aria-label="${tabs[tab]}">${content}</section><footer class="footnote">本地作品档案 · 演示内容仅供查看，不进行同步或发布。</footer>`;
}
function render(){ $('#main').innerHTML=selected<0?overview():work(); $('#crumb').textContent=selected<0?'总览':`作品 / PGM ${id(selected)}`; document.title=`监看台 · ${selected<0?'总览':works[selected].title}`; }
function navigate(index){ selected=index;tab=0;platform=0;menu(false);drawNav();render();window.scrollTo(0,0);$('#main').focus({preventScroll:true}); }
$('.menu').onclick=()=>menu(!document.body.classList.contains('menu-open'));
$('#overview').onclick=()=>navigate(-1); $('#works').onclick=()=>expand($('#works').getAttribute('aria-expanded')!=='true');
$('#programs').onclick=e=>{const b=e.target.closest('[data-work]'); if(b)navigate(+b.dataset.work);};
$('#main').onclick=e=>{const b=e.target.closest('button'); if(!b)return; const key=Object.keys(b.dataset)[0];if(key==='days')days=+b.dataset.days;else if(key==='tab')tab=+b.dataset.tab;else if(key==='platform')platform=+b.dataset.platform;else return; render(); $('#main').querySelector(`[data-${key}="${b.dataset[key]}"]`).focus({preventScroll:true});};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('menu-open')){menu(false);$('.menu').focus();}});
function inspectPoint(plot, n){
 const input=plot.querySelector('input'),probe=plot.querySelector('.probe');
 const v=totals[30-days+n],label=`${dateLabel(30-days+n)} · ${fmt(v)} 人`;
 input.value=n; input.setAttribute('aria-valuetext',label); probe.hidden=false;
 probe.style.left=`${100*n/days}%`; probe.classList.toggle('flipped',n>days/2);
 probe.querySelector('output').textContent=label;
}
$('#main').addEventListener('pointermove', e=>{
 const plot=e.target.closest('.plot'); if(!plot || e.pointerType==='touch')return;
 const rect=plot.getBoundingClientRect(); inspectPoint(plot,Math.max(0,Math.min(days,Math.round((e.clientX-rect.left)/rect.width*days))));
});
for(const name of ['focusin','input']) $('#main').addEventListener(name,e=>{
 if(e.target.matches('.plot input'))inspectPoint(e.target.parentElement,+e.target.value);
});
for(const name of ['focusout','pointerout']) $('#main').addEventListener(name,e=>{
 const plot=e.target.closest('.plot'); if(plot && !plot.contains(e.relatedTarget) && (name==='focusout'||!plot.contains(document.activeElement)))plot.querySelector('.probe').hidden=true;
});
drawNav();render();
