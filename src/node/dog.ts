import type { WriteStream } from 'node:tty';

/** The dog, one letter for each pixel. Two rows of them make one line of a terminal. */
export const REAR = ['B.......', 'B.......', '.B......', '..BBBBBB', '..BBBBBB', '..BBBBBB', '..BBBBBB', '...BBBBB', '...L.L..', '...LL.LL'];
const BODY = ['.', '.', '.', 'B', 'B', 'B', 'B', 'B', '.', '.'];
export const FRONT = ['....BBBBB....', '...EEBBBBB...', '..EEEBBOBBBB.', 'RREEEBBBBBBBN', 'RREEEBBTTTTT.', 'RREEEBTTTTT..', 'RRBEBBB......', 'RRBBBB.......', '.L.L.........', '.LL.LL.......'];
/** Every colour for terminals that know all of them, and for those that know 256. */
export const COLORS: Record<string, [string, number]> = { B: ['176;106;59', 130], E: ['120;66;37', 52], T: ['224;172;116', 180], L: ['224;172;116', 180], O: ['38;26;21', 234], N: ['92;74;68', 240], R: ['226;74;62', 167] };
/** Milliseconds between two pictures of it. */
const PAUSE = 50;

/** One picture of the dog. Its body is as long as you like. */
export function draw(length: number, isRich = true): string[] {
  const rows = REAR.map((rear, y) => rear + BODY[y].repeat(length) + FRONT[y]);
  const paint = (letter: string, isBack = false): string => {
    const [all, few] = COLORS[letter];
    return `${isBack ? 48 : 38};${isRich ? `2;${all}` : `5;${few}`}`;
  };
  const lines: string[] = [];
  for (let y = 0; y < rows.length; y += 2) {
    let line = '';
    let before = '';
    for (let x = 0; x < rows[y].length; x++) {
      const [top, bottom] = [rows[y][x], rows[y + 1][x]];
      const [style, sign] = top === '.' ? (bottom === '.' ? ['', ' '] : [paint(bottom), '▄']) : bottom === '.' ? [paint(top), '▀'] : bottom === top ? [paint(top), '█'] : [`${paint(top)};${paint(bottom, true)}`, '▀'];
      if (style !== before) line += `\x1b[0m${style && `\x1b[${style}m`}`;
      before = style;
      line += sign;
    }
    lines.push(`${line}\x1b[0m`);
  }
  return lines;
}

/** Shows how far it is: the dog gets longer and longer. */
export class Progress {
  private readonly out: WriteStream;
  private readonly isShown: boolean;
  private share = 0;
  private label = '';
  private lines = 0;
  private last = 0;

  constructor(out: WriteStream, isWanted: boolean) {
    this.out = out;
    this.isShown = isWanted && out.isTTY === true && !process.env.NO_COLOR && !process.env.CI && out.getColorDepth() >= 8;
  }

  say(label: string): void {
    this.label = label;
    this.show(true);
  }

  /** From 0 to 1. It never gets shorter. */
  reach(share: number): void {
    this.share = Math.max(this.share, Math.min(1, share));
    this.show(this.share === 1);
  }

  private show(isDue: boolean): void {
    if (!this.isShown || (!isDue && Date.now() - this.last < PAUSE)) return;
    this.last = Date.now();
    const room = Math.max(4, Math.min(60, (this.out.columns ?? 80) - REAR[0].length - FRONT[0].length - 4));
    const picture = [...draw(Math.round(2 + (room - 2) * this.share), this.out.getColorDepth() >= 24).map((line) => `  ${line}`), '', `  ${this.label}`];
    this.out.write(`${this.lines ? `\x1b[${this.lines}A` : ''}${picture.map((line) => `\x1b[2K${line}\n`).join('')}`);
    this.lines = picture.length;
  }

  /** Takes the words away. The dog may stay. */
  end(): void {
    if (this.lines) this.out.write('\x1b[1A\x1b[2K');
    this.lines = 0;
  }
}
