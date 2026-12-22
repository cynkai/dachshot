import { h } from './dom.ts';
import { language, type Language } from './language.ts';

/** Size of the pretend phone, and how many pixels it has per point. */
const WIDTH = 390;
const HEIGHT = 844;
const DENSITY = 2;
const TOP = 98;
const BOTTOM = 74;

interface Script {
  room: string;
  names: [string, string, string];
  message: string;
  /** Who says what: 0 to 2 are the others, 3 is the owner of the phone. A star stands for a photo. */
  lines: [number, string][];
}

const SCRIPTS: Record<Language, Script> = {
  en: {
    room: 'Saturday picnic',
    names: ['Mina', 'Alex', 'Sam'],
    message: 'Message',
    lines: [
      [0, 'Is everyone still in for Saturday?'],
      [3, 'Yes! I checked the forecast, no rain at all'],
      [1, 'I can bring the big blanket and a speaker'],
      [2, 'Nice. I will make sandwiches. Anything you do not eat?'],
      [1, 'No onions for me please'],
      [3, 'I eat everything 😄'],
      [0, 'Where do we meet? The park has three gates'],
      [2, 'North gate, next to the pond. This one:'],
      [2, '*'],
      [0, 'Oh, I know that place. There are ducks'],
      [3, 'Then I am coming for the ducks'],
      [1, 'Does eleven work? The good spots are gone by noon'],
      [0, 'Eleven is fine'],
      [3, 'Fine for me too. I will bring drinks and cups'],
      [2, 'My number in case someone gets lost: 555 0142'],
      [1, 'Can I bring my dog? He is very long but very polite'],
      [0, 'We insist'],
      [3, 'See you all on Saturday!'],
    ],
  },
  ko: {
    room: '토요일 소풍',
    names: ['지우', '민준', '서연'],
    message: '메시지 입력',
    lines: [
      [0, '다들 토요일에 올 수 있는 거지?'],
      [3, '응! 날씨 봤는데 비 소식 전혀 없어'],
      [1, '내가 큰 돗자리랑 스피커 챙겨 갈게'],
      [2, '좋다. 난 샌드위치 만들게. 못 먹는 거 있어?'],
      [1, '난 양파만 빼 줘'],
      [3, '난 다 잘 먹어 😄'],
      [0, '어디서 만날까? 공원 입구가 세 개잖아'],
      [2, '연못 옆 북문 어때? 여기'],
      [2, '*'],
      [0, '아 거기 알아. 오리 있는 데'],
      [3, '그럼 나는 오리 보러 간다'],
      [1, '열한 시 괜찮아? 열두 시면 좋은 자리 다 없어져'],
      [0, '열한 시 좋아'],
      [3, '나도 좋아. 음료랑 컵은 내가 가져갈게'],
      [2, '혹시 길 잃으면 전화해. 010-0000-0142'],
      [1, '우리 강아지 데려가도 돼? 아주 길지만 아주 얌전해'],
      [0, '꼭 데려와야지'],
      [3, '그럼 토요일에 봐!'],
    ],
  },
  ja: {
    room: '土曜のピクニック',
    names: ['さくら', '健太', '美咲'],
    message: 'メッセージを入力',
    lines: [
      [0, '土曜日、みんな来られるよね？'],
      [3, 'うん！天気予報を見たけど雨の心配なし'],
      [1, '大きいシートとスピーカーを持っていくよ'],
      [2, 'いいね。サンドイッチを作るね。苦手なものある？'],
      [1, '玉ねぎだけ抜いてほしい'],
      [3, '何でも食べるよ 😄'],
      [0, 'どこで待ち合わせる？公園の入口は三つあるよ'],
      [2, '池のそばの北口はどう？ここ'],
      [2, '*'],
      [0, 'そこ知ってる。カモがいるところ'],
      [3, 'じゃあカモを見に行く'],
      [1, '11時でどう？昼にはいい場所がなくなるから'],
      [0, '11時でいいよ'],
      [3, 'こっちも大丈夫。飲み物とコップは持っていくね'],
      [2, '迷ったら電話してね。090-0000-0142'],
      [1, 'うちの犬も連れていっていい？とても長いけどとても行儀がいいよ'],
      [0, 'ぜひ連れてきて'],
      [3, 'じゃあ土曜日に！'],
    ],
  },
  zh: {
    room: '周六野餐',
    names: ['小雨', '阿杰', '晓晨'],
    message: '输入消息',
    lines: [
      [0, '周六大家都能来吧？'],
      [3, '能！我看了天气预报，完全不会下雨'],
      [1, '我带大垫子和音箱'],
      [2, '好呀，我来做三明治。有什么不吃的吗？'],
      [1, '我的不要放洋葱'],
      [3, '我什么都吃 😄'],
      [0, '在哪里集合？公园有三个门'],
      [2, '池塘旁边的北门怎么样？就是这里'],
      [2, '*'],
      [0, '我知道那里，有鸭子的地方'],
      [3, '那我是冲着鸭子去的'],
      [1, '十一点可以吗？到中午好位置就没了'],
      [0, '十一点可以'],
      [3, '我也可以。饮料和杯子我来带'],
      [2, '迷路了就给我打电话：555 0142'],
      [1, '能带我家小狗吗？它很长，但是很有礼貌'],
      [0, '一定要带'],
      [3, '那周六见！'],
    ],
  },
};

const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Hiragino Sans", "PingFang SC", "Noto Sans CJK KR", sans-serif';
const HUES = [18, 200, 285];

interface Bubble {
  who: number;
  first: boolean;
  rows: string[];
  y: number;
  width: number;
  height: number;
  time: string;
}

/** Draws screenshots of an invented group chat, a little overlapping and in the wrong order. */
export async function drawSample(): Promise<File[]> {
  const script = SCRIPTS[language];
  const { bubbles, height } = layOut(blankScreen(), script);
  const visible = HEIGHT - TOP - BOTTOM;
  const count = 5;
  const files: File[] = [];
  // Names decide the order in which files are read, so these make sure that it is wrong.
  const shuffled = [3, 1, 5, 2, 4];
  for (let k = 0; k < count; k++) {
    const g = blankScreen();
    draw(g, script, bubbles, Math.round(((height - visible) * k) / (count - 1)), k);
    const blob = await new Promise<Blob | null>((resolve) => g.canvas.toBlob(resolve, 'image/png'));
    g.canvas.width = 0;
    if (blob) files.push(new File([blob], `sample-${shuffled[k]}.png`, { type: 'image/png' }));
  }
  return files;
}

/** Every screenshot gets a canvas of its own. WebKit on Linux scales a second time once one has been turned into a file. */
function blankScreen(): CanvasRenderingContext2D {
  const g = h('canvas', { width: WIDTH * DENSITY, height: HEIGHT * DENSITY }).getContext('2d')!;
  g.scale(DENSITY, DENSITY);
  g.textBaseline = 'alphabetic';
  return g;
}

function layOut(g: CanvasRenderingContext2D, script: Script): { bubbles: Bubble[]; height: number } {
  let y = 14;
  let minutes = 9 * 60 + 12;
  let before = -1;
  const bubbles = script.lines.map(([who, text]): Bubble => {
    const first = who !== before && who < 3;
    if (who !== before) y += 10;
    before = who;
    minutes += 1 + ((text.length * 7) % 4);
    const time = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
    g.font = `16px ${FONT}`;
    const rows = text === '*' ? [] : wrap(g, text, 236);
    const width = text === '*' ? 210 : Math.max(...rows.map((r) => g.measureText(r).width)) + 24;
    const height = text === '*' ? 140 : rows.length * 22 + 15;
    if (first) y += 20;
    const bubble = { who, first, rows, y, width: Math.ceil(width), height, time };
    y += height + 5;
    return bubble;
  });
  return { bubbles, height: y + 14 };
}

/** Breaks between words, or between characters where the language has no spaces. */
function wrap(g: CanvasRenderingContext2D, text: string, most: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const part of language === 'ja' || language === 'zh' ? [...text] : text.split(/(?<= )/)) {
    if (row && g.measureText(row + part.trimEnd()).width > most) {
      rows.push(row.trimEnd());
      row = '';
    }
    row += part;
  }
  return [...rows, row.trimEnd()];
}

function draw(g: CanvasRenderingContext2D, script: Script, bubbles: Bubble[], scroll: number, shot: number): void {
  g.fillStyle = '#e9eef2';
  g.fillRect(0, 0, WIDTH, HEIGHT);
  for (const bubble of bubbles) {
    const y = TOP + bubble.y - scroll;
    if (y > HEIGHT || y + bubble.height < 0) continue;
    const mine = bubble.who === 3;
    const x = mine ? WIDTH - 12 - bubble.width : 60;
    if (bubble.first) {
      g.fillStyle = `hsl(${HUES[bubble.who]} 55% 52%)`;
      round(g, 12, y - 20, 40, 40, 15);
      g.fillStyle = '#fff';
      g.font = `600 17px ${FONT}`;
      g.textAlign = 'center';
      g.fillText([...script.names[bubble.who]][0], 32, y + 6);
      g.textAlign = 'left';
      g.fillStyle = '#4c5a66';
      g.font = `13px ${FONT}`;
      g.fillText(script.names[bubble.who], 62, y - 7);
    }
    if (bubble.rows.length === 0) photo(g, x, y, bubble.width, bubble.height);
    else {
      g.fillStyle = mine ? '#2c6e63' : '#ffffff';
      round(g, x, y, bubble.width, bubble.height, 17);
      g.fillStyle = mine ? '#ffffff' : '#1a232b';
      g.font = `16px ${FONT}`;
      bubble.rows.forEach((row, k) => g.fillText(row, x + 12, y + 23 + k * 22));
    }
    g.fillStyle = '#7b8893';
    g.font = `11px ${FONT}`;
    g.textAlign = mine ? 'right' : 'left';
    g.fillText(bubble.time, mine ? x - 6 : x + bubble.width + 6, y + bubble.height - 4);
    g.textAlign = 'left';
  }
  // Bars at the top and at the bottom, which every screenshot repeats.
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, WIDTH, TOP);
  g.fillRect(0, HEIGHT - BOTTOM, WIDTH, BOTTOM);
  g.fillStyle = '#d5dde3';
  g.fillRect(0, TOP - 1, WIDTH, 1);
  g.fillRect(0, HEIGHT - BOTTOM, WIDTH, 1);
  g.fillStyle = '#1a232b';
  g.font = `600 15px ${FONT}`;
  g.fillText(`10:0${2 + shot}`, 30, 32);
  round(g, WIDTH - 56, 21, 26, 12, 4);
  g.textAlign = 'center';
  g.font = `600 17px ${FONT}`;
  g.fillText(script.room, WIDTH / 2, 76);
  g.textAlign = 'left';
  g.lineWidth = 2;
  g.strokeStyle = '#1a232b';
  g.beginPath();
  g.moveTo(28, 62);
  g.lineTo(20, 70);
  g.lineTo(28, 78);
  g.stroke();
  g.fillStyle = '#eef2f5';
  round(g, 14, HEIGHT - BOTTOM + 12, WIDTH - 28, 38, 19);
  g.fillStyle = '#8895a0';
  g.font = `15px ${FONT}`;
  g.fillText(script.message, 32, HEIGHT - BOTTOM + 36);
}

/** A pond with a meadow, a sun and two ducks. */
function photo(g: CanvasRenderingContext2D, x: number, y: number, w: number, height: number): void {
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, height, 17);
  g.clip();
  const sky = g.createLinearGradient(0, y, 0, y + height);
  sky.addColorStop(0, '#8cc4ec');
  sky.addColorStop(0.6, '#dff0f7');
  g.fillStyle = sky;
  g.fillRect(x, y, w, height);
  g.fillStyle = '#ffd766';
  g.beginPath();
  g.arc(x + w * 0.78, y + 34, 15, 0, 7);
  g.fill();
  g.fillStyle = '#6da05a';
  g.beginPath();
  g.ellipse(x + w * 0.3, y + 108, 150, 44, 0, 0, 7);
  g.fill();
  g.fillStyle = '#4d8646';
  g.beginPath();
  g.ellipse(x + w * 0.95, y + 112, 110, 38, 0, 0, 7);
  g.fill();
  g.fillStyle = '#4f93b8';
  g.beginPath();
  g.ellipse(x + w * 0.46, y + 126, 92, 25, 0, 0, 7);
  g.fill();
  for (const [dx, dy] of [
    [70, 120],
    [116, 128],
  ]) {
    g.fillStyle = '#f7f3e6';
    g.beginPath();
    g.ellipse(x + dx, y + dy, 10, 5.500, 0, 0, 7);
    g.arc(x + dx + 8, y + dy - 7, 4, 0, 7);
    g.fill();
    g.fillStyle = '#e88b2d';
    g.fillRect(x + dx + 11, y + dy - 8, 5, 2);
  }
  g.restore();
}

function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, height: number, radius: number): void {
  g.beginPath();
  g.roundRect(x, y, w, height, radius);
  g.fill();
}
