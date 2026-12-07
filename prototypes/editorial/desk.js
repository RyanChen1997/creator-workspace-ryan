const works = [
  {
    title: "给口播剪掉重复句",
    date: "06.18",
    category: "剪辑手记",
    cover: "剪掉\n重复句",
    code: "CUT THE ECHO",
    intro:
      "录完一段口播，最先要剪的，往往不是停顿，而是那些换了说法、又讲了一遍的句子。",
    parts: [
      [
        "先听一遍，不看波形",
        "把时间线缩小，闭上眼睛听一遍。第一次听懂的地方，先别动。听到自己开始解释刚才那句话，就在那里做一个标记。",
      ],
      [
        "留下说得最准的那一句",
        "比如我说：“先把重复的删掉，也就是说，同样的意思不要讲两遍。”试着拿掉后半句，再听一遍。意思还在，语气也更干净。",
      ],
      [
        "剪完，再把呼吸还回去",
        "两句话贴得太紧，听起来像在赶车。把句尾吸气的那一点留出来，再从上一段开头连着放一遍。",
      ],
    ],
    captions: [
      [
        "剪口播时，我先删掉哪一句？",
        "用一小段原声，听听重复句删掉前后的区别。",
        "口播剪辑",
      ],
      [
        "口播听起来太啰嗦？试试只留一句",
        "不用先找气口。圈出讲了两遍的意思，留一句顺口的。",
        "剪辑笔记",
      ],
      [
        "重复的那句，要不要剪？",
        "戴上耳机，先听原声，再听剪掉半句话的版本。",
        "口播",
      ],
    ],
  },
  {
    title: "我怎样整理七个平台的封面",
    date: "06.14",
    category: "封面手记",
    cover: "七个平台\n一套封面",
    code: "COVER INDEX",
    intro:
      "同一张封面，放进信息流和横屏播放器，留下来的往往不是同一部分。我的封面文件夹，从四个画框开始。",
    parts: [
      [
        "先给标题留一个安全区",
        "把横版和竖版的画框叠起来，只在交集里放最重要的几个字。边缘留给可以被裁掉的纹理。",
      ],
      [
        "比例写在文件名里",
        "每个比例保留一张定稿。平台文案里记下选用的那张，改标题时，不必再猜封面跟谁走。",
      ],
      [
        "缩到手机上一眼能认出",
        "把预览缩到列表里那样小，遮住平台名读一次。读不清的副标题先去掉，再调字重。",
      ],
    ],
    captions: [
      [
        "同一作品，封面怎样适配七个平台",
        "从安全区开始，看四种比例如何共用一套排版。",
        "封面设计",
      ],
      [
        "我的封面文件夹只按比例分",
        "先存比例，再记去哪用。下次找竖版，不用翻七个文件夹。",
        "文件整理",
      ],
      [
        "一张封面，裁成竖版还剩什么？",
        "把两个画框叠起来，标题放在中间这块。",
        "封面",
      ],
    ],
  },
  {
    title: "把一篇长文改成三条短片",
    date: "06.09",
    category: "写作手记",
    cover: "一篇长文\n三条短片",
    code: "THREE TAKES",
    intro:
      "我没有把长文平均切成三段。第一遍重读时，我只做一件事：把读者可能停下来追问的问题写在页边。",
    parts: [
      [
        "先找三个真的问题",
        "把文章里的问句单独抄出来。能用一句话回答、又有一个具体例子的，放进候选清单。",
      ],
      [
        "每条只带走一个例子",
        "先讲例子，再补必要的来龙去脉。离开原文还听得懂，才算是一条可以单独观看的短片。",
      ],
      [
        "分别给三条短片收尾",
        "把“下文再说”换成当下就能试的小动作。最后把三条连起来听，拿掉彼此重复的介绍。",
      ],
    ],
    captions: [
      [
        "长文改短片，我不按字数切段",
        "从一篇原稿里找出三个问题，给每个问题配一个例子。",
        "内容改编",
      ],
      [
        "一篇文章怎么拆成三条选题",
        "在页边写下三个追问，它们比三个等长段落更好用。",
        "写作笔记",
      ],
      [
        "别把长文直接切三段",
        "试着先问：这条短片单独看，能回答什么？",
        "短片脚本",
      ],
    ],
  },
];
const platforms = [
  "B 站",
  "小红书",
  "抖音",
  "视频号",
  "公众号",
  "X",
  "YouTube",
];
const accounts = [
  [28460, 382, 612, 1043],
  [19624, 246, 488, 876],
  [15308, 193, 383, 703],
  [9106, 85, 147, 296],
  [6867, 43, 72, 131],
  [2481, -6, 8, 23],
  [1874, 21, 37, 68],
];
const paths = {
  overview: "M3 3h6v6H3z M13 3h6v6h-6z M3 13h6v6H3z M13 13h6v6h-6z",
  folder: "M2 6V4h7l2 3h9v11H2z",
  paper: "M5 2h9l4 4v14H5z M13 2v5h5 M8 11h7 M8 15h6",
  cover: "M3 3h16v16H3z M3 16l6-6 4 4 2-2 4 4",
  copy: "M4 4h14v12H9l-4 3v-3H4z M7 8h8 M7 11h6",
  expand: "M3 8V3h5 M14 3h5v5 M19 14v5h-5 M8 19H3v-5",
  arrow: "M5 16L17 4 M7 4h10v10",
  down: "M5 9l6 6 6-6",
  file: "M5 3h10l3 3v13H5z M8 8h5 M8 12h7",
};
const icon = (k) =>
  `<svg class="icon" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const $ = (s) => document.querySelector(s),
  pad = (n) => String(n).padStart(2, "0"),
  fmt = (n) => n.toLocaleString("en-US"),
  signed = (n) => (n > 0 ? "+" : "") + fmt(n);
const state = {
  page: "work",
  w: 0,
  tab: 0,
  expanded: true,
  days: 7,
  platform: 0,
  focus: false,
};
const tabs = ["脚本", "封面", "平台文案"];
function nav() {
  $("#overview").innerHTML = icon("overview") + "总览";
  if (state.page === "overview") $("#overview").setAttribute("aria-current", "page");
  else $("#overview").removeAttribute("aria-current");
  $("#overview").className = state.page === "overview" ? "nav-active" : "";
  $("#works").innerHTML =
    icon("folder") + "作品 <small>03</small>" + icon("down");
  $("#works").setAttribute("aria-expanded", state.expanded);
  $("#work-list").hidden = !state.expanded;
  $("#work-list").innerHTML = works
    .map(
      (w, i) =>
        `<button data-work="${i}" ${state.page === "work" && i === state.w ? 'aria-current="page"' : ""}><span>${pad(i + 1)}</span>${w.title}</button>`,
    )
    .join("");
}
function coverArt(i) {
  const w = works[i],
    id = pad(i + 1);
  let graphic = "";
  if (i === 0) {
    for (let x = 0; x < 260; x += 3) {
      let h =
        4 +
        Math.abs(Math.sin(x * 0.31) * Math.cos(x * 0.107)) *
          (22 + 48 * Math.sin(x / 81) ** 2);
      graphic += `<path d="M${x} ${80 - h}v${2 * h}"/>`;
    }
    graphic = `<g stroke="#d7cbbb" stroke-width="1.55">${graphic}</g><path d="M135 5l-35 145m17-26l-17 26-2-26" stroke="#ef674b" fill="none" stroke-width="3.5"/>`;
  }
  if (i === 1) {
    graphic = `<g fill="none" stroke="#343a31" stroke-width="1.6">${Array.from({ length: 7 }, (_, n) => `<rect x="${22 + n * 16}" y="${10 + n * 7}" width="120" height="80"/>`).join("")}</g><rect x="70" y="31" width="120" height="80" stroke="#b63a27" stroke-width="4" fill="none"/>`;
  }
  if (i === 2) {
    graphic = `<g stroke="#f8ddbc" stroke-width="2" fill="none">${[0, 1, 2].map((n) => `<rect x="${6 + n * 82}" y="20" width="76" height="116"/><path d="M${18 + n * 82} 44h51m-51 8h51m-51 8h38m-38 8h45"/>`).join("")}</g>`;
  }
  return `<div class="cover-art art-${i}" role="img" aria-label="${w.cover.replace("\n", "，")}，${w.category}排版封面"><div class="art-top"><span>编辑桌 · ${w.category}</span><span>№ ${id}</span></div><div class="art-title">${w.cover.split("\n").join("<br>")}</div><div class="art-en">${w.code}</div><svg class="graphic" viewBox="0 0 250 160" preserveAspectRatio="none" aria-hidden="true">${graphic}</svg><div class="art-base"><span>FIELD NOTES</span><span>VOL. ${id}</span></div></div>`;
}
function rail(w) {
  return `<aside class="rail"><div class="rail-head"><strong>封面清样</strong><span>PROOF</span></div><button class="art-link" data-tab="1" aria-label="查看${w.title}的封面">${coverArt(state.w)}</button><div class="tinyline"><span>竖版封面</span><span>3 : 4</span></div><div class="rail-head info"><strong>档案信息</strong><span>INFO</span></div><dl><dt>作品编号</dt><dd>ED–${pad(state.w + 1).padStart(3, "0")}</dd><dt>作品类型</dt><dd>口播视频</dd><dt>归档日期</dt><dd>2025.${w.date}</dd></dl></aside>`;
}
function scriptView(w) {
  return `<div class="reader"><article class="sheet"><div class="folio"><span>口播脚本 <i>/</i> MANUSCRIPT</span><span>NO. ${pad(state.w + 1)}</span></div><div class="sheet-body"><div class="opener"><span class="square"></span>开场</div><p class="lead">${w.intro.replace(["又讲了一遍", "四个画框", "写在页边"][state.w], '<span class="proof-mark">$&</span>')}</p>${w.parts.map(([h, p], i) => `<section class="para"><h2><em>${pad(i + 1)}</em>${h}</h2><p>${p}</p></section>`).join("")}</div><div class="sheet-end"><span>源稿 · Markdown</span><b>— 完 —</b></div></article>${rail(w)}</div>`;
}
function coversView(w) {
  return `<section class="board"><div class="section-line"><h2>封面清样</h2><span>COVER PROOF</span></div><div class="proof-board"><span class="crop tl"></span><span class="crop br"></span>${coverArt(state.w)}</div><div class="tinyline"><span>封面 / 3x4</span><span>1080 × 1440 · 本地排版样稿</span></div></section>`;
}
function capsView(w) {
  const [title, body, tag] = w.captions[state.platform];
  return `<section class="copyboard"><div class="section-line"><h2>平台文案</h2><span>LOCAL COPY</span></div><div class="choices">${platforms
    .slice(0, 3)
    .map(
      (p, i) =>
        `<button data-platform="${i}" aria-pressed="${i === state.platform}">${p}</button>`,
    )
    .join(
      "",
    )}</div><article class="copy-sheet"><div class="folio"><span>${platforms[state.platform]} <i>/</i> 本地文案</span><span>MD</span></div><small class="field-name">标题</small><h3>${title}</h3><small class="field-name">简介</small><p>${body}</p><small class="field-name">标签</small><p class="tag"># ${tag}</p></article></section>`;
}
function renderWork() {
  const w = works[state.w],
    id = String(state.w + 1).padStart(3, "0");
  return `<div class="heading"><div class="kicker"><i></i>作品档案 <span>/</span> FOLIO ${id}</div><h1>${w.title}</h1><div class="meta"><span class="type-label">${w.category}</span><i></i><span>口播视频</span><i></i><span>2025.${w.date}</span></div></div><div class="tools"><div class="tabs" role="group" aria-label="作品内容">${tabs.map((t, i) => `<button data-tab="${i}" aria-pressed="${i === state.tab}">${icon(["paper", "cover", "copy"][i])}${t}</button>`).join("")}</div>${state.tab === 0 ? `<button id="focus" aria-pressed="${state.focus}">${icon("expand")}${state.focus ? "退出专注" : "专注阅读"}</button>` : ""}</div>${[scriptView, coversView, capsView][state.tab](w)}`;
}
function overview() {
  const col = [7, 15, 30].indexOf(state.days) + 1,
    total = accounts.reduce((n, a) => n + a[0], 0),
    delta = accounts.reduce((n, a) => n + a[col], 0);
  return `<div class="heading"><div class="kicker"><i></i>平台观察 <span>/</span> ACCOUNT LEDGER</div><h1>粉丝总览</h1><div class="meta"><span class="type-label">演示数据</span><i></i>截至 2025.06.18</div></div><div class="overview-head"><h2>账号汇总</h2><div class="choices" aria-label="净增统计周期">${[7, 15, 30].map((d) => `<button data-days="${d}" aria-pressed="${state.days === d}">${d} 天</button>`).join("")}</div></div><div class="stats"><div><span>总粉丝数</span><strong>${fmt(total)}</strong></div><div><span>近 ${state.days} 天净增</span><strong>${signed(delta)}</strong></div></div><div class="section-line"><h2>平台明细</h2><span>07 ACCOUNTS</span></div><table><thead><tr><th>平台账号</th><th>粉丝数</th><th>近 ${state.days} 天净增</th></tr></thead><tbody>${accounts.map((a, i) => `<tr><td><small>${pad(i + 1)}</small>${platforms[i]}</td><td>${fmt(a[0])}</td><td>${signed(a[col])}</td></tr>`).join("")}</tbody></table><p class="footnote">演示快照；粉丝数按账号加总，不跨平台去重。净增为期末粉丝数减去期初粉丝数。</p>`;
}
function render() {
  document.title = `${state.page === "work" ? works[state.w].title + " · " + tabs[state.tab] : "粉丝总览"} | 编辑桌`;
  nav();
  document.body.classList.toggle("focused", state.focus);
  $("#crumb").innerHTML =
    `编辑桌 <i>/</i> ${state.page === "work" ? `作品 <i>/</i> <b>档案 ${String(state.w + 1).padStart(3, "0")}</b>` : "<b>总览</b>"}`;
  $("#view").innerHTML = state.page === "work" ? renderWork() : overview();
}
function moveTop() {
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  let focusSelector = "";
  if (b.id === "works") {
    if (state.page === "overview") {
      Object.assign(state, { page: "work", expanded: true });
      render();
      moveTop();
    } else {
      state.expanded = !state.expanded;
      nav();
    }
    return;
  }
  if (b.id === "overview") {
    Object.assign(state, { page: "overview", focus: false });
    moveTop();
    focusSelector = "#overview";
  } else if (b.dataset.work !== undefined) {
    Object.assign(state, { page: "work", w: +b.dataset.work, focus: false });
    moveTop();
    focusSelector = `[data-work="${state.w}"]`;
  } else if (b.dataset.tab !== undefined) {
    state.tab = +b.dataset.tab;
    state.focus = false;
    focusSelector = `.tabs [data-tab="${state.tab}"]`;
  } else if (b.id === "focus") {
    state.focus = !state.focus;
    focusSelector = "#focus";
  } else if (b.dataset.days) {
    state.days = +b.dataset.days;
    focusSelector = `[data-days="${state.days}"]`;
  } else if (b.dataset.platform !== undefined) {
    state.platform = +b.dataset.platform;
    focusSelector = `[data-platform="${state.platform}"]`;
  } else return;
  render();
  $(focusSelector)?.focus({ preventScroll: true });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.focus) {
    state.focus = false;
    render();
    $("#focus").focus();
  }
});
render();
