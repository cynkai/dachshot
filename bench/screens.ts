/** Builds fictional app screens. The same seed always gives the same content. */

const USUAL = [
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
  'liquid-chat',
  'liquid-tabs',
  'browser',
  'keyboard',
  'docs',
  'split',
  'files',
  'sheet',
  'week',
  'board',
  'cards',
  'wide-code',
] as const;
const AGAIN = ['orders', 'log', 'survey', 'rooms', 'shop', 'hours'] as const;
export type Scenario = (typeof USUAL)[number] | (typeof AGAIN)[number];
export const SCENARIOS: readonly Scenario[] = USUAL;
/** Pages on which the same lines come again and again, and only a number tells them apart. After a jump, they look as if they had hardly moved. */
export const REPEATING: readonly Scenario[] = AGAIN;
/** Screens that are scrolled to the side. */
export const ACROSS: Scenario[] = ['sheet', 'week', 'board', 'cards', 'wide-code'];
/** Screens of computers and tablets, which have something beside the content. */
export const BESIDE: Scenario[] = ['docs', 'split', 'files'];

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
  const r = rng(seed * 7919 + [...SCENARIOS, ...REPEATING].indexOf(scenario) * 104729);
  const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  const lang = pick(['ko', 'en', 'ja', 'zh', 'ko', 'en']);
  const sentence = (min: number, max: number): string => {
    const n = min + Math.floor(r() * (max - min + 1));
    const words = Array.from({ length: n }, () => pick(WORDS[lang]));
    return words.join(lang === 'ja' || lang === 'zh' ? '' : ' ') + (r() < 0.15 ? ' ' + pick(EMOJI) : '');
  };
  const time = (): string => `${1 + Math.floor(r() * 12)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`;
  const hue = (): number => Math.floor(r() * 360);

  const liquid = scenario === 'liquid-chat' || scenario === 'liquid-tabs';
  const dark = scenario === 'chat-dark' || ((scenario === 'glass' || liquid) && r() < 0.5) || scenario === 'code' || (ACROSS.includes(scenario) && r() < 0.25);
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
    case 'liquid-chat':
      background = dark ? '#000000' : '#ffffff';
      bubbleYou = dark ? '#26272b' : '#e9e9eb';
      body = chat(120);
      break;
    case 'liquid-tabs':
      background = dark ? '#000000' : '#f2f2f7';
      body = r() < 0.4 ? rows(95) : feed(26);
      break;
    case 'browser':
      body = r() < 0.3 ? rows(95) : r() < 0.5 ? feed(26) : `<div class="art">${Array.from({ length: 40 * long }, () => `<p>${sentence(20, 70)}</p>`).join('')}</div>`;
      break;
    case 'keyboard':
      background = '#b9cddd';
      bubbleMe = '#fee500';
      inkMe = '#191600';
      body = chat(120);
      break;
    case 'docs':
      background = '#ffffff';
      body = '<div class="art">';
      for (let i = 0; i < 46 * long; i++) {
        const kind = r();
        if (kind < 0.1) body += `<div class="fig" data-noise="${Math.floor(r() * 1e9)}"></div>`;
        else if (kind < 0.24) body += `<pre class="box">${Array.from({ length: 3 + Math.floor(r() * 9) }, () => '  '.repeat(Math.floor(r() * 3)) + sentence(2, 7)).join('\n')}</pre>`;
        else if (kind < 0.36) body += `<h2>${sentence(2, 6)}</h2>`;
        else body += `<p>${sentence(18, 60)}</p>`;
      }
      body += '</div>';
      break;
    case 'split':
      background = '#ffffff';
      bubbleYou = '#eceef1';
      body = r() < 0.7 ? chat(150) : feed(30);
      break;
    case 'files':
      background = '#ffffff';
      body = Array.from({ length: 170 * long }, () => `<div class="fi"><i>📁</i><p>${sentence(1, 4)}</p><em>${1 + Math.floor(r() * 12)}/${1 + Math.floor(r() * 28)} ${time()}</em><em>${r() < 0.5 ? '--' : `${Math.floor(r() * 900)} KB`}</em></div>`).join('');
      break;
    case 'moving':
      extraCss = `.mv{width:130px;height:130px;border-radius:12px;margin:6px 14px}`;
      body = chat(110).replace(/<div class="day">.*?<\/div>/g, () => `<div class="mv" data-moving="${hue()}"></div>`);
      break;
    case 'floating':
      body = r() < 0.5 ? chat(120) : feed(26);
      break;
    case 'list':
      body = rows(95);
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
    case 'sheet': {
      const columns = Array.from({ length: 34 * long }, () => ({ wide: 64 + Math.floor(r() * 90), kind: Math.floor(r() * 4), name: sentence(1, 2) }));
      const cell = (kind: number): string => (kind === 0 ? `${Math.floor(r() * 9000)}` : kind === 1 ? (r() * 90).toFixed(2) : kind === 2 ? pick(['OK', 'LATE', 'WAIT', 'DONE', '—', '—']) : sentence(1, 2));
      const high = 28 + Math.floor(r() * 14);
      const zebra = r() < 0.4;
      extraCss = `.sheet th,.sheet td{height:${high}px;padding:0 8px;border:1px solid ${dark ? '#33373d' : '#dfe3e8'};white-space:nowrap;overflow:hidden;font-size:14px;background:${dark ? '#16181b' : '#fff'}}.sheet{width:max-content!important;table-layout:fixed}.sheet th{background:${dark ? '#23262b' : '#f1f3f6'};font-weight:600}${zebra ? `.sheet tr:nth-child(even) td{background:${dark ? '#1c1f23' : '#f7f8fa'}}` : ''}${r() < 0.6 ? '.sheet tr>*:first-child{position:sticky;left:0;z-index:1}' : ''}`;
      const line = (tag: string, make: (k: number) => string): string => `<tr>${columns.map(({ wide }, k) => `<${k === 0 ? 'th' : tag} style="width:${wide}px;max-width:${wide}px">${make(k)}</${k === 0 ? 'th' : tag}>`).join('')}</tr>`;
      body = `<table class="sheet">${line('th', (k) => columns[k].name)}${Array.from({ length: 44 }, () => line('td', (k) => (k === 0 ? pick(NAMES) : cell(columns[k].kind)))).join('')}</table>`;
      break;
    }
    case 'week': {
      const wide = 90 + Math.floor(r() * 130);
      const line = dark ? '#2b2e33' : '#e4e7eb';
      extraCss = `.week{display:flex;width:max-content;height:100%;background:${dark ? '#121416' : '#fff'}}.week>div{width:${wide}px;border-right:1px solid ${line};flex:none;position:relative}.week .hours{width:48px;position:sticky;left:0;z-index:1;background:inherit;font-size:11px;text-align:right;padding-right:6px}.hours p{height:60px;opacity:.6}.week b{display:block;text-align:center;font-size:13px;height:34px;line-height:34px;border-bottom:1px solid ${line}}.ev{position:absolute;left:3px;right:4px;border-radius:6px;padding:4px 6px;font-size:12px;line-height:1.3;overflow:hidden;color:#1d2126}`;
      const day = (k: number): string => {
        let out = '';
        for (let y = 40 + r() * 90; y < 900; y += 20 + r() * 150) {
          const high = 24 + r() * 90;
          out += `<div class="ev" style="top:${y.toFixed(0)}px;height:${high.toFixed(0)}px;background:hsl(${hue()} 70% 82%)">${sentence(1, 4)}<br>${time()}</div>`;
          y += high;
        }
        return `<div><b>${1 + (k % 30)}</b>${out}</div>`;
      };
      body = `<div class="week">${r() < 0.5 ? `<div class="hours"><b></b>${Array.from({ length: 15 }, (_, k) => `<p>${k + 7}:00</p>`).join('')}</div>` : ''}${Array.from({ length: 34 * long }, (_, k) => day(k)).join('')}</div>`;
      break;
    }
    case 'board': {
      const wide = 230 + Math.floor(r() * 80);
      extraCss = `.board{display:flex;width:max-content;gap:12px;padding:12px;height:100%}.lane{width:${wide}px;flex:none;border-radius:12px;background:${dark ? '#1b1e22' : '#e6e9ee'};padding:10px;overflow:hidden}.lane h4{font-size:14px;margin:2px 4px 8px}.task{border-radius:8px;background:${dark ? '#2a2e34' : '#fff'};padding:10px;margin-bottom:8px;font-size:14px}.task u{display:inline-block;width:38px;height:7px;border-radius:4px}.task em{display:block;font-style:normal;font-size:12px;opacity:.6}`;
      const card = (): string => `<div class="task"><u style="background:hsl(${hue()} 70% 55%)"></u><p>${sentence(2, 12)}</p><em>${pick(NAMES)} · ${time()}</em></div>`;
      body = `<div class="board">${Array.from({ length: 16 * long }, () => `<div class="lane"><h4>${sentence(1, 2)}</h4>${Array.from({ length: 3 + Math.floor(r() * 9) }, card).join('')}</div>`).join('')}</div>`;
      break;
    }
    case 'cards': {
      const wide = 140 + Math.floor(r() * 150);
      const text = r() < 0.5;
      extraCss = `#scroll{flex:none!important;height:${wide + 110}px}#top{border:0}#title{font-size:19px}#bottom{flex:1;height:auto;overflow:hidden;border:0;color:inherit}.cards{display:flex;gap:10px;width:max-content;padding:0 16px}.card{width:${wide}px;flex:none}.card .fig{width:${wide}px;height:${wide}px;margin:0 0 8px;border-radius:12px}.card p{font-size:14px;height:40px;overflow:hidden}.card strong{font-size:15px}.lead{padding:4px 20px 16px;font-size:15px}`;
      body = `<div class="cards">${Array.from({ length: 26 * long }, () => `<div class="card"><div class="fig" data-noise="${Math.floor(r() * 1e9)}"></div><p>${sentence(2, 6)}</p>${text ? `<strong>${Math.floor(r() * 90000)}원</strong>` : ''}</div>`).join('')}</div>`;
      break;
    }
    case 'wide-code': {
      const numbers = r() < 0.6;
      extraCss = `.long{width:max-content;color:${dark ? '#ddd' : '#24292f'}!important}.long b{position:sticky;left:0;display:inline-block;width:44px;margin-right:10px;background:${background};text-align:right}`;
      body = `<pre class="long">${Array.from({ length: 48 }, (_, k) => `${numbers ? `<b>${k + 1}</b>` : ''}<u style="color:hsl(${hue()} 60% ${dark ? 70 : 35}%)">${r() < 0.12 ? '' : `${'  '.repeat(Math.floor(r() * 5))}${pick(['const', 'return', 'await', 'let', 'INFO', 'GET'])} ${sentence(1, r() < 0.4 ? 90 : 25).replace(/\s/g, r() < 0.5 ? '_' : ' ')}`}</u>`).join('\n')}</pre>`;
      break;
    }
  }

  switch (scenario) {
    case 'orders': {
      const states = Array.from({ length: 5 + Math.floor(r() * 14) }, () => sentence(1, 4));
      const first = 1000 + Math.floor(r() * 90000);
      body = `<table>${Array.from({ length: 260 * long }, (_, k) => `<tr><td>#${first + k}</td><td>${states[(k * k + (k >> 2)) % states.length]}</td><td>${1 + (k % 12)}/${1 + (k % 28)}</td><td>${((k * 37) % 90) + 9}.99</td></tr>`).join('')}</table>`;
      break;
    }
    case 'log': {
      const states = Array.from({ length: 4 + Math.floor(r() * 6) }, () => sentence(2, 6));
      const turn = 20 + Math.floor(r() * 30);
      const kinds = Array.from({ length: turn }, () => pick(states));
      const two = (n: number): string => String(n).padStart(2, '0');
      extraCss = 'pre{color:#24292f!important}#scroll{background:#fff!important}';
      body = `<pre>${Array.from({ length: 620 * long }, (_, k) => `${two(9 + Math.floor(k / 3600))}:${two(Math.floor(k / 60) % 60)}:${two(k % 60)}  ${kinds[k % turn]}`).join('\n')}</pre>`;
      break;
    }
    case 'survey': {
      const answers = Array.from({ length: 4 + Math.floor(r() * 3) }, () => sentence(1, 3));
      const [question, more] = [sentence(9, 16), sentence(8, 20)];
      extraCss = `.q{background:#fff;padding:16px 22px;border-bottom:1px solid #ccd;height:${380 + Math.floor(r() * 260)}px;overflow:hidden}.q p{margin:9px 0}`;
      body = Array.from({ length: 30 * long }, (_, k) => `<div class="q"><h3>${k + 1}.</h3><p>${question} (${k + 1})</p>${answers.map((one) => `<p>○ ${one}</p>`).join('')}<p>${more}</p></div>`).join('');
      break;
    }
    case 'rooms': {
      const lines = Array.from({ length: 6 }, () => sentence(3, 8));
      extraCss = `.room{background:#fff;margin:12px 18px;padding:14px 18px;border:1px solid #ccd;border-radius:8px;height:${430 + Math.floor(r() * 220)}px;overflow:hidden}.room p{margin:8px 0}`;
      body = Array.from({ length: 28 * long }, (_, k) => `<div class="room"><h3>${sentence(0, 0)}${100 + k}</h3>${lines.map((one) => `<p>${one}</p>`).join('')}<p>${1 + (k % 28)}/${1 + (k % 12)}　${80 + k}.00</p></div>`).join('');
      break;
    }
    case 'shop': {
      const name = sentence(1, 2);
      extraCss = `.shop{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;padding:16px;background:#fff}.shop div{border:1px solid #dde;border-radius:6px;padding:10px;height:236px}.shop i{display:block;height:140px;background:linear-gradient(135deg,hsl(${hue()} 40% 80%),hsl(${hue()} 40% 55%))}`;
      body = `<div class="shop">${Array.from({ length: 170 * long }, (_, k) => `<div><i></i>${name} ${k + 1}<br>${19 + ((k * 7) % 60)}.90</div>`).join('')}</div>`;
      break;
    }
    case 'hours':
      extraCss = `.hour{height:${44 + Math.floor(r() * 30)}px;background:#fff;border-bottom:1px solid #e2e2e2;padding:4px 14px;font-size:13px}`;
      body = Array.from({ length: 24 * 8 * long }, (_, k) => `<div class="hour">${k % 24}:00${r() < 0.06 ? `　${sentence(1, 4)}` : ''}</div>`).join('');
      break;
  }

  function rows(count: number): string {
    let out = '';
    for (let i = 0; i < count * long; i++) {
      out += `<div class="li"><i style="background:hsl(${hue()} 70% 55%)"></i><p>${sentence(1, 4)}</p><em>${r() < 0.3 ? sentence(1, 1) : ''}</em><s>›</s></div>`;
      if (r() < 0.12) out += `<div class="gap"></div>`;
    }
    return out;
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
  const changing = scenario === 'browser' ? browserBars(r() < 0.5) : scenario === 'keyboard' ? keyboard() : scenario === 'docs' || scenario === 'split' || scenario === 'files' ? sideColumns(scenario, sentence, avatar, r) : '';
  const floatingGlass = liquid ? liquidGlass(scenario === 'liquid-chat', dark, background, NAMES[Math.floor(r() * NAMES.length)], r) : '';
  const overlayCss = liquid
    ? `#scroll{position:absolute!important;inset:0;padding:112px 0 110px}#top{position:absolute;left:0;right:0;top:0;z-index:3;background:none!important;border:0!important}#title{visibility:hidden}
       #bottom{position:absolute;left:0;right:0;bottom:0;height:96px!important;z-index:1;visibility:hidden}`
    : glass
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
#scroll{flex:1;position:relative;overflow:${ACROSS.includes(scenario) ? 'scroll hidden' : 'hidden scroll'};background:${background};scrollbar-width:none}#scroll::-webkit-scrollbar{display:none}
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
${extraCss}${overlayCss}</style>${floatingGlass}${changing}
<div id="screen"><div id="top"><div id="status"><span id="clock">9:41</span><span id="battery">▮▮▮ 87</span></div><div id="title">${sentence(1, 2)}</div>${scenario === 'cards' ? `<div class="lead">${sentence(4, 30)}</div>` : ''}</div>
<div id="scroll">${body}</div><div id="bottom">${scenario === 'cards' ? rows(12) : `<div>${lang === 'ko' ? '메시지 입력' : 'Message'}</div>`}</div>${floatingHtml}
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
  if (window.liquid) window.liquid(n, seed);
  if (window.bars) window.bars(n, seed);
  const chip = document.getElementById('chip'); if (chip) chip.textContent = '12/' + (1 + (n * 5 + seed) % 28);
  for (const el of document.querySelectorAll('[data-moving]')) { const h = Number(el.dataset.moving) + n * 77; el.style.background = 'repeating-linear-gradient(' + (n * 41 + h) + 'deg, hsl(' + h + ' 80% 60%) 0 ' + (9 + n) + 'px, hsl(' + (h + 90) + ' 70% 35%) 0 ' + (20 + n * 3) + 'px)'; }
};
</script>`;
}

/**
 * What iOS has looked like since version 26. Nothing has a background of its own any more: buttons and
 * bars are pieces of glass that bend and blur whatever scrolls below them, and the content fades out
 * under the clock. Bars shrink while the page is scrolled, and turn darker above dark content.
 */
function liquidGlass(chat: boolean, dark: boolean, background: string, name: string, r: () => number): string {
  const tint = 0.12 + r() * 0.4;
  const blur = 2 + r() * 9;
  const bend = 20 + r() * 50;
  const shrinks = !chat && r() < 0.6;
  const light = `rgba(255,255,255,${tint.toFixed(2)})`;
  const deep = `rgba(28,28,32,${(tint + 0.1).toFixed(2)})`;
  const tabs = ['⌂ Home', '✦ New', '♫ Radio', '▤ Library'];
  const piece = (id: string, style: string, inner: string): string => `<div class="gl" id="${id}" style="${style}">${inner}</div>`;
  const pieces = chat
    ? piece('g1', 'left:16px;top:54px;width:44px;height:44px', '‹') +
      piece('g2', 'right:16px;top:54px;width:44px;height:44px', '▷') +
      piece('g3', 'left:50%;margin-left:-62px;top:76px;width:124px;height:26px;font-size:13px', name) +
      `<div class="av" style="position:absolute;z-index:4;left:50%;margin-left:-22px;top:46px;width:44px;height:44px;border-radius:22px;line-height:44px;background:#8e8e93">${name[0]}</div>` +
      piece('g4', 'left:14px;bottom:30px;width:40px;height:40px;font-size:24px', '+') +
      piece('g5', 'left:64px;right:14px;bottom:30px;height:40px;justify-content:flex-start;padding-left:16px;opacity:.96', '<span style="opacity:.5">iMessage</span>')
    : piece('g1', 'right:16px;top:54px;width:96px;height:44px', '⋯ ＋') +
      piece('g5', 'left:22px;right:92px;bottom:24px;height:62px;font-size:11px;gap:12px;font-weight:600', tabs.map((t) => `<span class="tab">${t.replace(' ', '<br>')}</span>`).join('')) +
      piece('g4', 'right:22px;bottom:24px;width:62px;height:62px;font-size:24px', '⌕');
  const steps = [1, 2, 4, 8].map((b, k) => `<i style="backdrop-filter:blur(${b}px);-webkit-mask-image:linear-gradient(#000 ${70 - k * 18}%,transparent ${100 - k * 18}%)"></i>`).join('');
  return `<style>
.gl{position:absolute;z-index:4;display:flex;align-items:center;justify-content:center;text-align:center;border-radius:999px;color:${dark ? '#fff' : '#111'};background:${dark ? deep : light};
box-shadow:inset 0 0 0 .5px rgba(255,255,255,${dark ? 0.25 : 0.7}),inset 0 1px 1.5px rgba(255,255,255,${dark ? 0.35 : 0.8}),0 5px 20px rgba(0,0,0,.13);font-size:22px;line-height:1.25}
.gl.other{color:${dark ? '#111' : '#fff'};background:${dark ? light : deep}}
.tab:first-child{color:#0a84ff}
#edge{position:absolute;left:0;right:0;top:0;height:112px;z-index:2}#edge i{position:absolute;inset:0}#edge:after{content:'';position:absolute;inset:0;background:linear-gradient(${background},transparent);opacity:.75}
#fade{position:absolute;left:0;right:0;bottom:0;height:70px;z-index:2;background:linear-gradient(transparent,${background});opacity:.35}</style>
<svg width="0" height="0" style="position:absolute"><defs id="lenses"></defs></svg>
<template id="pieces"><div id="edge">${steps}</div><div id="fade"></div>${pieces}</template>
<script>
addEventListener('DOMContentLoaded', () => {
  document.getElementById('screen').append(document.getElementById('pieces').content);
  // A lens for every piece: the closer to its edge, the more the picture behind it is pushed inwards.
  window.lens = (el) => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), d = g.createImageData(w, h), rad = Math.min(w, h) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const cx = Math.max(rad, Math.min(w - rad, x)), cy = Math.max(rad, Math.min(h - rad, y)), dx = x - cx, dy = y - cy, far = Math.hypot(dx, dy) / rad, push = Math.max(0, (far - .55) / .45) ** 2, k = (y * w + x) * 4;
      d.data[k] = 128 - (far ? dx / rad / far : 0) * push * 127; d.data[k + 1] = 128 - (far ? dy / rad / far : 0) * push * 127; d.data[k + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    const id = 'lens-' + el.id, old = document.getElementById(id); if (old) old.remove();
    const f = document.createElementNS('http://www.w3.org/2000/svg', 'filter'); f.id = id; f.setAttribute('color-interpolation-filters', 'sRGB'); for (const [k, v] of [['x', 0], ['y', 0], ['width', w], ['height', h], ['filterUnits', 'userSpaceOnUse']]) f.setAttribute(k, v);
    f.innerHTML = '<feImage href="' + c.toDataURL() + '" x="0" y="0" width="' + w + '" height="' + h + '" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${bend.toFixed(0)}" xChannelSelector="R" yChannelSelector="G"/>';
    document.getElementById('lenses').append(f);
    el.style.backdropFilter = 'url(#' + id + ') blur(${blur.toFixed(1)}px) saturate(1.5) brightness(${dark ? 0.9 : 1.08})';
  };
  for (const el of document.querySelectorAll('.gl')) window.lens(el);
});
window.liquid = (n, seed) => {
  const bar = document.getElementById('g5'), small = ${shrinks} && n > 0;
  if (${!chat}) { bar.style.right = small ? 'auto' : '92px'; bar.style.width = small ? '62px' : 'auto'; bar.style.bottom = small ? '18px' : '24px'; bar.style.height = small ? '48px' : '62px'; [...bar.children].forEach((t, k) => { t.style.display = small && k > 0 ? 'none' : ''; }); window.lens(bar); }
  for (const el of document.querySelectorAll('.gl')) el.classList.toggle('other', (n * 5 + seed + el.id.charCodeAt(1) * 3) % 7 === 0);
};
</script>`;
}

/**
 * What stays beside the content on a computer or a tablet: the menu and the table of contents of a web
 * page, a list of chats, or the folders of a file manager. Small things in there change all the same.
 */
function sideColumns(kind: 'docs' | 'split' | 'files', sentence: (min: number, max: number) => string, avatar: (who: number) => string, r: () => number): string {
  const list = (count: number, make: (k: number) => string): string => Array.from({ length: count }, (_, k) => make(k)).join('');
  const left = kind === 'docs' ? 220 + Math.floor(r() * 90) : kind === 'split' ? 270 + Math.floor(r() * 110) : r() < 0.5 ? 190 : 0;
  const right = kind === 'docs' ? (r() < 0.7 ? 180 + Math.floor(r() * 60) : 0) : kind === 'split' && r() < 0.35 ? 210 : 0;
  const ground = kind === 'docs' ? (r() < 0.5 ? '#ffffff' : '#f4f5f7') : kind === 'split' ? (r() < 0.3 ? '#3f1a44' : '#f6f7f9') : '#eceef0';
  const ink = ground === '#3f1a44' ? '#e6dbe7' : '#333940';
  const rail = kind === 'split' && r() < 0.4;
  const menu =
    kind === 'docs'
      ? list(12 + Math.floor(r() * 30), (k) => (k % 7 === 0 ? `<h4>${sentence(1, 2)}</h4>` : `<p${k === 3 ? ' class="on"' : ''}>${sentence(1, 3)}</p>`))
      : kind === 'split'
        ? list(16, (k) => `<div class="ch${k === 2 ? ' on' : ''}">${avatar(k % NAMES.length)}<div><strong>${NAMES[(k * 3) % NAMES.length]}</strong><p>${sentence(2, 6)}</p></div><u></u></div>`)
        : `<h4>Favourites</h4>${list(7, (k) => `<p${k === 1 ? ' class="on"' : ''}>📁 ${sentence(1, 2)}</p>`)}<h4>Places</h4>${list(4, () => `<p>💽 ${sentence(1, 2)}</p>`)}`;
  const contents = kind === 'docs' ? `<h4>On this page</h4>${list(5 + Math.floor(r() * 9), () => `<p class="toc">${sentence(1, 4)}</p>`)}` : list(9, (k) => `<div class="ch">${avatar((k * 5) % NAMES.length)}<div><strong>${NAMES[(k * 5) % NAMES.length]}</strong></div></div>`);
  const top = kind === 'docs' ? 64 : 0;
  // Where the bars are as wide as the content, they do not reach into the columns beside it.
  return `<style>#status{display:none}#screen{padding:0 ${right}px 0 ${left}px}#title{height:${kind === 'docs' ? 63 : 52}px;line-height:${kind === 'docs' ? 63 : 52}px}
${kind === 'docs' ? `#top{margin:0 -${right}px 0 -${left}px}#bottom{display:none}` : kind === 'files' ? '#bottom{height:27px;padding:3px 16px;font-size:12px}#bottom div{border:0;height:20px;padding:0;font-size:12px;text-align:center}' : ''}
.side{position:absolute;top:${top}px;bottom:0;background:${ground};color:${ink};overflow:hidden;font-size:14px;z-index:2}#left{left:0;width:${left}px;border-right:1px solid #d5d9de;${rail ? 'padding-left:64px' : ''}}#right{right:0;width:${right}px;border-left:1px solid #e3e6ea}
.side h4{margin:18px 18px 6px;font-size:12px;opacity:.7}.side p{padding:5px 18px;white-space:nowrap;overflow:hidden}.side .on{background:rgba(64,120,240,.16)}.side .now{color:#2f6df6;font-weight:600;border-left:2px solid #2f6df6}
.ch{display:flex;gap:10px;padding:10px 14px;align-items:center}.ch p{padding:0;opacity:.7}.ch>div:nth-child(2){flex:1;min-width:0}.ch u{min-width:18px;height:18px;border-radius:9px;background:#e5484d;color:#fff;font-size:11px;text-align:center;text-decoration:none;line-height:18px;visibility:hidden}
#rail{position:absolute;left:0;top:0;bottom:0;width:64px;background:#2b1230;color:#fff;text-align:center;font-size:24px;line-height:58px}
.box{background:#f3f5f8;border:1px solid #dde2e8;border-radius:8px;color:#223;padding:14px;margin:14px 0;white-space:pre-wrap}.art h2{margin:26px 0 8px;font-size:24px}
.fi{display:flex;align-items:center;height:28px;padding:0 16px;gap:10px;font-size:13px}.fi:nth-child(even){background:#f5f6f8}.fi i{font-style:normal;width:20px}.fi p{flex:1;white-space:nowrap;overflow:hidden}.fi em{font-style:normal;opacity:.6;width:120px}</style>
<script>addEventListener('DOMContentLoaded', () => {
  const add = (id, html) => { const e = document.createElement('div'); e.id = id; e.className = 'side'; e.innerHTML = html; document.getElementById('screen').append(e); };
  if (${left > 0}) add('left', ${JSON.stringify((rail ? '<div id="rail">⌂<br>✉<br>☏<br>⚙</div>' : '') + menu)}); if (${right > 0}) add('right', ${JSON.stringify(contents)});
});
window.bars = (n, seed) => {
  document.querySelectorAll('.toc').forEach((e, k) => e.classList.toggle('now', k === Math.min(n, 4)));
  document.querySelectorAll('.ch u').forEach((e, k) => { const v = (k * 7 + seed) % 5 === 0 ? 1 + ((k + n) % 4) : 0; e.textContent = v; e.style.visibility = v ? 'visible' : 'hidden'; });
};</script>`;
}

/** A web browser on a phone. The header of the page and the address bar make way while somebody scrolls down, and come back. */
function browserBars(clear: boolean): string {
  const paint = clear ? 'background:rgba(249,249,250,.82)!important;backdrop-filter:blur(20px)' : 'background:#f9f9fa!important';
  return `<style>#scroll{position:absolute!important;inset:0;padding:106px 0 116px}#top,#bottom{position:absolute;left:0;right:0;z-index:2;${paint}}#top{top:0}#title{height:56px;line-height:56px}
#bottom{bottom:0;height:116px;text-align:center;color:#222}#bottom div{border:0;background:rgba(0,0,0,.06);height:42px;padding-top:9px}#bottom p{letter-spacing:44px;padding:10px 0 0 40px;font-size:20px}
.small #title{display:none}.small #bottom{height:46px;padding-top:3px}.small #bottom div{background:none;height:24px;padding:2px;font-size:12px}.small #bottom p{display:none}</style>
<script>addEventListener('DOMContentLoaded', () => { document.getElementById('bottom').innerHTML = '<div>example.com</div><p>‹›⇪▤❐</p>'; });
window.bars = (n, seed) => document.getElementById('screen').classList.toggle('small', n > 0 && (n * 3 + seed) % 5 !== 0);</script>`;
}

/** A keyboard that covers nearly half of the screen, on some screenshots or on all of them. */
function keyboard(): string {
  const rows = ['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', '⇧ㅋㅌㅊㅍㅠㅜㅡ⌫'].map((keys) => `<nav>${[...keys].map((k) => `<b>${k}</b>`).join('')}</nav>`).join('') +
    '<nav><b style="flex-basis:80px;font-size:15px">123</b><b style="flex-basis:210px;font-size:15px">스페이스</b><b style="flex-basis:90px;font-size:15px">다음 문장</b></nav><nav style="justify-content:space-between;padding:0 24px"><i>◍</i><i>♪</i></nav>';
  return `<style>#bottom{height:86px}#keys{display:none;margin:9px -16px 0;padding:8px 3px 60px;background:#d1d4db}#keys nav{display:flex;justify-content:center;gap:6px;margin:0 3px 11px}#keys b{flex:0 1 33px;height:5.1vh;border-radius:5px;background:#fff;color:#111;font-weight:400;font-size:22px;line-height:43px;text-align:center;box-shadow:0 1px 0 #898b8f}
.typing #bottom{height:46vh}.typing #keys{display:block}</style>
<script>addEventListener('DOMContentLoaded', () => { document.getElementById('bottom').insertAdjacentHTML('beforeend', '<div id="keys" style="height:46vh;border:0;border-radius:0;font-size:22px">${rows}</div>'); });
window.bars = (n, seed) => document.getElementById('screen').classList.toggle('typing', seed % 4 === 0 || (n + seed) % 3 === 0);</script>`;
}
