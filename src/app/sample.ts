import { h } from './dom.ts';
import { language, t } from './language.ts';
import type { Script } from './strings/en.ts';

/** Size of the pretend phone, and how many pixels it has per point. */
const WIDTH = 390;
const HEIGHT = 844;
const DENSITY = 2;
const TOP = 98;
const BOTTOM = 74;

const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Hiragino Sans", "PingFang SC", "PingFang TC", "Noto Sans CJK KR", sans-serif';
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
  const script = t.script;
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
  for (const part of language === 'ja' || language.startsWith('zh') ? [...text] : text.split(/(?<= )/)) {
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
