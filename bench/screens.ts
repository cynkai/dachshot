/** Builds fictional app screens. The same seed always gives the same content. */

export const SCENARIOS = [
  'list',
  'chat',
  'chat-dark',
  'chat-wallpaper',
  'chat-gradient',
  'glass',
  'article',
  'repeat',
  'moving',
  'table',
  'floating',
  'code',
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS: Record<string, string[]> = {
  ko: '오늘 저녁에 같이 밥 먹을래 내일은 비가 온다고 했어 회의 자료 먼저 확인해 주세요 주말에 등산 가자 역 앞에서 만나 조금 늦을 것 같아 미안 사진 보내줘 진짜 웃기다 강아지가 너무 귀여워 다음 주 일정 괜찮아 버스 타고 가는 중이야 커피 한 잔 하자'.split(' '),
  en: 'are you coming tonight the train is late again please send me the slides when you can I left my keys at the office see you at seven that sounds great the dog ate another shoe can we move this to Friday thanks for waiting almost there what time does it start'.split(' '),
  ja: '今日は 仕事が 終わったら 連絡します 明日の 会議は 三時から です 写真を 送って ください 駅で 待っています 少し 遅れます ごめんね 週末は 天気が いいみたい 犬が かわいい'.split(' '),
  zh: '今天 晚上 一起 吃饭 吗 明天 下雨 会议 改到 三点 请 先 看 一下 资料 我 快 到 了 周末 去 爬山 吧 小狗 太 可爱 了 谢谢 等 我'.split(' '),
};
const EMOJI = ['😂', '👍', '🐶', '🎉', '😅', '🙏', '❤️', '🔥'];
const NAMES = ['Mina', '준호', 'Alex', 'さくら', '小林', 'Dana', '지우', 'Omar'];

/** Makes up a page of one kind. `long` makes it that many times longer than usual. */
export function buildPage(scenario: Scenario, seed: number, long = 1): string {
  const r = rng(seed * 7919 + SCENARIOS.indexOf(scenario) * 104729);
  const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  const lang = pick(['ko', 'en', 'ja', 'zh', 'ko', 'en']);
  const sentence = (min: number, max: number): string => {
    const n = min + Math.floor(r() * (max - min + 1));
    const words = Array.from({ length: n }, () => pick(WORDS[lang]));
    return words.join(lang === 'ja' || lang === 'zh' ? '' : ' ') + (r() < 0.15 ? ' ' + pick(EMOJI) : '');
  };
  const time = (): string => `${1 + Math.floor(r() * 12)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`;
  const hue = (): number => Math.floor(r() * 360);

  const dark = scenario === 'chat-dark' || (scenario === 'glass' && r() < 0.5) || scenario === 'code';
  const barBackground = dark ? '#15171a' : '#ffffff';
  const ink = dark ? '#f1f1f1' : '#17181a';
  let background = dark ? '#0d0f11' : '#f3f4f6';
  let bubbleMe = '#2f7cf6';
  let inkMe = '#ffffff';
  let bubbleYou = dark ? '#2a2d31' : '#ffffff';
  let extraCss = '';
  let body = '';

  const avatar = (who: number): string =>
    `<div class="av" style="background:linear-gradient(135deg,hsl(${(who * 67) % 360} 70% 60%),hsl(${(who * 67 + 60) % 360} 60% 40%))">${NAMES[who][0]}</div>`;

  const chat = (count: number, short = false): string => {
    let out = '';
    let last = -2;
    const people = 1 + Math.floor(r() * 4);
    const stock = ['ㅋㅋㅋ', 'ok', '네', '👍', 'ㅇㅇ', '응'];
    for (let i = 0; i < count * long; i++) {
      const me = r() < 0.45;
      const who = me ? -1 : Math.floor(r() * people);
      const text = short && r() < 0.8 ? pick(stock) : r() < 0.04 ? '' : sentence(1, r() < 0.2 ? 28 : 9);
      const stamp = `<span class="t">${short ? '9:41' : time()}</span>`;
      const inner = text
        ? `<div class="b">${text}</div>`
        : `<div class="ph" style="background:radial-gradient(circle at ${Math.floor(r() * 100)}% 30%,hsl(${hue()} 80% 70%),hsl(${hue()} 70% 30%)),conic-gradient(red,blue)"></div>`;
      out += me
        ? `<div class="row me">${stamp}${inner}</div>`
        : `<div class="row you">${who === last ? '<div class="av none"></div>' : avatar(who)}<div>${who === last ? '' : `<div class="nm">${NAMES[who]}</div>`}<div class="ln">${inner}${stamp}</div></div></div>`;
      last = who;
      if (r() < 0.04) {
        out += `<div class="day">${1 + Math.floor(r() * 12)}/${1 + Math.floor(r() * 28)}</div>`;
        last = -2;
      }
    }
    return out;
  };

  switch (scenario) {
    case 'chat':
      background = '#b9cddd';
      bubbleMe = '#fee500';
      inkMe = '#191600';
      body = chat(110);
      break;
    case 'chat-dark':
      bubbleMe = '#3b5bdb';
      body = chat(110);
      break;
    case 'chat-wallpaper': {
      const doodle = encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="170"><g fill="none" stroke="#c4b49c" stroke-width="2"><circle cx="28" cy="34" r="13"/><path d="M80 20l18 24-30 6zM20 110q20-34 44 0t40 4M100 90h24v18h-24zM60 140l8 14 14-10"/></g></svg>`,
      );
      extraCss = `#screen{background:#e6dccb url("data:image/svg+xml,${doodle}")}#scroll{background:none!important}`;
      bubbleMe = '#d6f8c4';
      inkMe = '#10240a';
      body = chat(110);
      break;
    }
    case 'chat-gradient':
      extraCss = `.me .b{background:linear-gradient(#b13bff,#3a62ff 55%,#0fb1ff) fixed!important}`;
      background = '#ffffff';
      bubbleYou = '#ececf0';
      body = chat(110);
      break;
    case 'repeat':
      background = '#b9cddd';
      bubbleMe = '#fee500';
      inkMe = '#191600';
      body = chat(170, true);
      break;
    case 'glass':
      body = r() < 0.5 ? chat(120) : feed(26);
      break;
    case 'moving':
      extraCss = `.mv{width:130px;height:130px;border-radius:12px;margin:6px 14px}`;
      body = chat(110).replace(/<div class="day">.*?<\/div>/g, () => `<div class="mv" data-moving="${hue()}"></div>`);
      break;
    case 'floating':
      body = r() < 0.5 ? chat(120) : feed(26);
      break;
    case 'list':
      for (let i = 0; i < 95 * long; i++) {
        body += `<div class="li"><i style="background:hsl(${hue()} 70% 55%)"></i><p>${sentence(1, 4)}</p><em>${r() < 0.3 ? sentence(1, 1) : ''}</em><s>›</s></div>`;
        if (r() < 0.12) body += `<div class="gap"></div>`;
      }
      break;
    case 'article':
      body = `<div class="art"><h1>${sentence(4, 8)}</h1>`;
      for (let i = 0; i < 40 * long; i++) {
        body += r() < 0.14 ? `<div class="fig" data-noise="${Math.floor(r() * 1e9)}"></div>` : `<p>${sentence(20, 70)}</p>`;
      }
      body += '</div>';
      break;
    case 'table':
      body = '<table>';
      for (let i = 0; i < 160 * long; i++) {
        body += `<tr><td>${i % 7 === 0 ? pick(NAMES) : '—'}</td><td>${r() < 0.6 ? '0' : Math.floor(r() * 900)}</td><td>${r() < 0.6 ? '0.00' : (r() * 90).toFixed(2)}</td><td>${r() < 0.7 ? 'OK' : pick(['LATE', 'WAIT', 'DONE'])}</td></tr>`;
      }
      body += '</table>';
      break;
    case 'code':
      body = '<pre>';
      for (let i = 1; i <= 230 * long; i++) {
        const depth = Math.floor(r() * 5);
        const line = r() < 0.18 ? '' : '  '.repeat(depth) + pick(['const', 'return', 'if (', 'await', '}', 'let', 'for (', '});']) + ' ' + (r() < 0.6 ? sentence(1, 3).replace(/\s/g, '_') : '');
        body += `<b>${String(i).padStart(4)}</b> <u style="color:hsl(${hue()} 60% 70%)">${line}</u>\n`;
      }
      body += '</pre>';
      break;
  }

  function feed(count: number): string {
    let out = '';
    for (let i = 0; i < count * long; i++) {
      const who = Math.floor(r() * NAMES.length);
      out += `<div class="post"><div class="ph2">${avatar(who)}<strong>${NAMES[who]}</strong><span>${time()}</span></div><p>${sentence(6, 40)}</p>${r() < 0.4 ? `<div class="fig" data-noise="${r() < 0.15 ? 7 : Math.floor(r() * 1e9)}"></div>` : ''}<div class="act">♡ ${Math.floor(r() * 999)}　💬 ${Math.floor(r() * 99)}　↗</div></div>`;
    }
    return out;
  }

  const glass = scenario === 'glass';
  const overlayCss = glass
    ? `#scroll{position:absolute!important;inset:0;padding:108px 0 104px}
       #top{position:absolute;left:0;right:0;top:0;z-index:2;background:${dark ? 'rgba(20,22,25,.55)' : 'rgba(255,255,255,.55)'}!important;backdrop-filter:blur(18px) saturate(1.6);border:0!important}
       #bottom{position:absolute;left:14px;right:14px;bottom:26px;z-index:2;border-radius:28px;background:${dark ? 'rgba(40,42,46,.5)' : 'rgba(255,255,255,.5)'}!important;backdrop-filter:blur(16px) saturate(1.6);border:0!important;height:48px!important}`
    : '';
  const floatingHtml =
    scenario === 'floating'
      ? `<div style="position:absolute;right:16px;bottom:118px;width:54px;height:54px;border-radius:27px;background:#e5484d;color:#fff;font-size:30px;line-height:52px;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.35);z-index:3">+</div>
         <div style="position:absolute;left:50%;transform:translateX(-50%);top:116px;padding:5px 14px;border-radius:14px;background:rgba(0,0,0,.45);color:#fff;font-size:12px;z-index:3" id="chip">12/${1 + Math.floor(r() * 28)}</div>`
      : '';

  return `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;overflow:hidden}
body{font:16px/1.4 -apple-system,"Apple SD Gothic Neo",sans-serif;color:${ink}}
#screen{position:relative;height:100vh;display:flex;flex-direction:column;background:${background};overflow:hidden}
#top{flex:none;background:${barBackground};border-bottom:1px solid ${dark ? '#2b2e33' : '#d8dade'}}
#status{height:50px;padding:16px 26px 0;display:flex;justify-content:space-between;font-weight:600;font-size:15px}
#title{height:46px;line-height:46px;text-align:center;font-weight:600;position:relative}#title:before{content:"‹";position:absolute;left:16px;font-size:26px}
#scroll{flex:1;position:relative;overflow-y:scroll;background:${background};scrollbar-width:none}#scroll::-webkit-scrollbar{display:none}
#bottom{flex:none;height:78px;padding:9px 16px;background:${barBackground};border-top:1px solid ${dark ? '#2b2e33' : '#d8dade'};color:#8a8f98}
#bottom div{height:36px;border-radius:18px;border:1px solid ${dark ? '#3a3e45' : '#cfd3d9'};padding:6px 14px;font-size:15px}
${glass ? '#bottom{padding:6px 10px}#bottom div{border:0}' : ''}
.row{display:flex;gap:7px;padding:3px 12px;align-items:flex-end}.you{align-items:flex-start}.me{justify-content:flex-end}
.av{width:38px;height:38px;border-radius:14px;color:#fff;text-align:center;line-height:38px;flex:none;font-weight:600}.av.none{background:none;height:1px}
.nm{font-size:12px;opacity:.75;margin:0 0 3px 2px}.ln{display:flex;gap:6px;align-items:flex-end}.t{font-size:10px;opacity:.55;white-space:nowrap}
.b{max-width:248px;padding:8px 12px;border-radius:16px;background:${bubbleYou};overflow-wrap:anywhere}.me .b{background:${bubbleMe};color:${inkMe}}
.ph{width:200px;height:150px;border-radius:14px}.day{text-align:center;font-size:12px;opacity:.65;padding:12px}
.li{display:flex;align-items:center;height:52px;background:${dark ? '#17191c' : '#fff'};border-bottom:1px solid ${dark ? '#26292e' : '#e6e8eb'};padding:0 16px;gap:12px}.li i{width:29px;height:29px;border-radius:7px}.li p{flex:1;white-space:nowrap;overflow:hidden}.li em{font-style:normal;opacity:.5}.li s{text-decoration:none;opacity:.35}.gap{height:34px}
.art{padding:18px;background:${dark ? '#111' : '#fff'}}.art p{margin:14px 0;font-size:17px;line-height:1.65}.fig{height:230px;margin:12px 0;background-size:100% 100%}
.post{background:${dark ? '#17191c' : '#fff'};margin-bottom:8px;padding:12px 14px}.ph2{display:flex;gap:9px;align-items:center;margin-bottom:8px}.ph2 span{opacity:.5;font-size:12px}.act{opacity:.65;font-size:14px;padding-top:8px}
table{width:100%;border-collapse:collapse;background:#fff;font-size:15px}td{height:34px;border:1px solid #dfe3e8;padding:0 10px}
pre{font:13px/20px Menlo,monospace;padding:10px;color:#ddd}pre b{color:#5b616b;font-weight:400}pre u{text-decoration:none}
${extraCss}${overlayCss}</style>
<div id="screen"><div id="top"><div id="status"><span id="clock">9:41</span><span id="battery">▮▮▮ 87</span></div><div id="title">${sentence(1, 2)}</div></div>
<div id="scroll">${body}</div><div id="bottom"><div>${lang === 'ko' ? '메시지 입력' : 'Message'}</div></div>${floatingHtml}
<div id="bar" style="position:absolute;right:3px;width:3px;height:70px;border-radius:2px;background:${dark ? 'rgba(255,255,255,.45)' : 'rgba(0,0,0,.4)'};display:none;z-index:4"></div></div>
<script>
for (const el of document.querySelectorAll('[data-noise]')) {
  let s = Number(el.dataset.noise) >>> 0; const rnd = () => { s = s + 0x6d2b79f5 >>> 0; let t = Math.imul(s ^ s >>> 15, s | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const smooth = Number(el.dataset.noise) % 5 === 0; const w = smooth ? 60 : 480, h = smooth ? 40 : 320, u = w / 60;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  for (let i = 0; i < 90; i++) { g.fillStyle = 'hsl(' + rnd()*360 + ' ' + 30+rnd()*50 + '% ' + (20+rnd()*60) + '%)'; g.beginPath(); g.arc(rnd()*w, rnd()*h, (2+rnd()*12)*u, 0, 7); g.fill(); }
  if (!smooth) { for (let i = 0; i < 1500; i++) { g.strokeStyle = 'hsla(' + rnd()*360 + ',30%,' + rnd()*100 + '%,.25)'; g.lineWidth = 1 + rnd()*2; g.beginPath(); const x = rnd()*w, y = rnd()*h; g.moveTo(x, y); g.lineTo(x + rnd()*40-20, y + rnd()*40-20); g.stroke(); } }
  el.style.backgroundImage = 'url(' + c.toDataURL() + ')';
}
window.step = (n, seed) => {
  document.getElementById('clock').textContent = '9:' + (41 + n);
  document.getElementById('battery').textContent = '▮▮▮ ' + (87 - (n >> 1));
  const chip = document.getElementById('chip'); if (chip) chip.textContent = '12/' + (1 + (n * 5 + seed) % 28);
  for (const el of document.querySelectorAll('[data-moving]')) { const h = Number(el.dataset.moving) + n * 77; el.style.background = 'repeating-linear-gradient(' + (n * 41 + h) + 'deg, hsl(' + h + ' 80% 60%) 0 ' + (9 + n) + 'px, hsl(' + (h + 90) + ' 70% 35%) 0 ' + (20 + n * 3) + 'px)'; }
};
</script>`;
}
