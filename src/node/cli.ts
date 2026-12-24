#!/usr/bin/env node
import { exec } from 'node:child_process';
import { existsSync, globSync, readdirSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join, parse } from 'node:path';
import { parseArgs } from 'node:util';
import about from '../../package.json' with { type: 'json' };
import { Android, pictureIn } from './android.ts';
import { capture, type Screen } from './capture.ts';
import { Progress } from './dog.ts';
import { capturePage } from './page.ts';
import { type Join, type LongImage, stitch } from './stitch.ts';

const { version } = about;
const PAGE = 'https://cynkai.github.io/dachshot/';

const HELP = `Dachshot ${version}. Many screenshots in, one long picture out. Nothing leaves this computer.

  dachshot *.png                 join screenshots that overlap, whatever their order is
  dachshot https://example.com   photograph a whole web page, with the Chrome that is installed
  dachshot android               photograph all of the app that is open on a phone or an emulator

What comes out
  -o, --output <file>    .png, .jpg or .pdf. Without it: dachshot.png
      --pieces [<n>]     cut between two lines of text, into <n> pieces, or into as many as it
                         takes for Claude to see every pixel
      --a4               a PDF with sheets of paper instead of one long page
      --no-marks         do not mark where something is missing
      --json             say what happened as JSON
      --strict           fail if anything is missing or unclear, or if a site shows no page

Web pages
      --phone            as a phone shows it
      --dark             in dark mode
      --width <n>        size of the window. Without it: 1280 x 800
      --height <n>
      --scale <n>        pixels of the picture for one of the page. Without it: 1, on a phone 3
      --scroller <css>   what to scroll. Without it: the page, or the largest part that scrolls
      --hide <css>       what to leave out, such as a banner
      --cookie <n>=<v>   be signed in. Only the site itself gets it, and there can be several
      --wait <ms>        wait before the first screenshot

Android
      --device <id>      which one, if there are several
      --top              go to the top first, instead of starting with what is on the screen

Anything else that can be scrolled
      --look <command>   prints a screenshot, as a PNG or a JPEG
      --scroll <command> goes on by about half a screen

      --most <n>         take at most <n> screenshots. Without it: 50
      --right            it goes on to the right instead of down
  -h, --help
  -v, --version

In the browser, with nothing to install: ${PAGE}`;

const OPTIONS = {
  output: { type: 'string', short: 'o' },
  pieces: { type: 'string' },
  a4: { type: 'boolean' },
  marks: { type: 'boolean', default: true },
  json: { type: 'boolean' },
  strict: { type: 'boolean' },
  phone: { type: 'boolean' },
  dark: { type: 'boolean' },
  width: { type: 'string' },
  height: { type: 'string' },
  scale: { type: 'string' },
  scroller: { type: 'string' },
  hide: { type: 'string' },
  cookie: { type: 'string', multiple: true },
  wait: { type: 'string' },
  device: { type: 'string' },
  top: { type: 'boolean' },
  look: { type: 'string' },
  scroll: { type: 'string' },
  most: { type: 'string' },
  right: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

type Values = ReturnType<typeof read>['values'];

function read(args: string[]) {
  // `--pieces` can stand alone.
  const given = args.map((arg, k) => (arg === '--pieces' && !/^\d+$/.test(args[k + 1] ?? '') ? '--pieces=auto' : arg));
  try {
    return parseArgs({ args: given, options: OPTIONS, allowPositionals: true, allowNegative: true });
  } catch (error) {
    throw new Error(`${(error as Error).message.split('. ')[0]}. This shows what there is: dachshot --help`, { cause: error });
  }
}

/** What comes back is what the program ends with: 0, or 2 if something is unclear and that is not wanted. */
async function run(args: string[]): Promise<number> {
  const { values, positionals } = read(args);
  if (values.version) return tell(version);
  if (values.help || (positionals.length === 0 && !values.look)) return tell(HELP);
  const output = outputOf(values);
  const progress = new Progress(process.stderr, !values.json);
  let taken: Taken;
  let files: string[];
  try {
    taken = await photograph(positionals, values, progress);
    progress.say('Saving');
    files = await save(taken.long, values, output);
    progress.reach(1);
  } finally {
    progress.end();
  }
  if (values.json) tell(JSON.stringify(report(files, taken), null, 2));
  else tell(describe(files, taken).join('\n'));
  return values.strict && (!isAll(taken.long) || taken.isCut) ? 2 : 0;
}

/** Whether the site did not hand out the page. The picture shows what came instead of it. */
const isRefused = ({ status = 200 }: LongImage): boolean => status >= 400;
/** Whether the picture certainly shows what was asked for, and all of it. */
const isAll = (long: LongImage): boolean => long.isCertain && !isRefused(long) && !long.frame;

interface Taken {
  /** What to call the screenshots. */
  names: string[];
  long: LongImage;
  /** Whether the page goes on after the last one. */
  isCut: boolean;
  /** Whether somebody else has taken them. */
  isGiven: boolean;
}

async function photograph(given: string[], values: Values, progress: Progress): Promise<Taken> {
  const most = number(values, 'most') ?? 50;
  const direction = values.right ? 'right' : undefined;
  const common = { direction, marks: values.marks, most, onProgress: (share: number) => progress.reach(share) } as const;
  let count = 0;
  const onScreenshot = (k: number): void => progress.say(`Screenshot ${(count = k)}`);
  const taken = (long: LongImage): Taken => ({ names: Array.from({ length: count }, (_, k) => `screenshot ${k + 1}`), long, isCut: count >= most, isGiven: false });
  if (values.look) {
    if (!values.scroll || given.length > 0) throw new Error('--look and --scroll belong together, and need nothing else');
    const { look, scroll } = values;
    const screen: Screen = { look: async () => pictureIn(await shell(look)), scroll: () => shell(scroll) };
    return taken(await capture(screen, { ...common, onScreenshot }));
  }
  const [first] = given;
  if (first === 'android') {
    if (given.length > 1) throw new Error(`What is ${given[1]}? With "android", nothing else is needed`);
    const phone = await Android.connect(values.device);
    progress.say(values.top ? 'Going to the top' : 'Looking at the phone');
    return taken(await capture(phone, { ...common, fromTop: values.top, onScreenshot }));
  }
  const address = addressOf(first);
  if (address) {
    if (given.length > 1) throw new Error('One web page at a time, please');
    progress.say(`Opening ${address}`);
    const { phone, dark, scroller, hide } = values;
    const cookies = Object.fromEntries((values.cookie ?? []).map(pair));
    const [width, height, scale, wait] = (['width', 'height', 'scale', 'wait'] as const).map((name) => number(values, name));
    return taken(await capturePage(address, { ...common, phone, dark, scroller, hide, cookies, width, height, scale, wait, onScreenshot }));
  }
  const files = pictures(given);
  progress.say(`Joining ${files.length} screenshots`);
  return { names: files, long: await stitch(files, common), isCut: false, isGiven: true };
}

/** An address, or a page that is on this computer. */
function addressOf(given: string): string | null {
  if (/^(https?|file):\/\//.test(given)) return given;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(given)) return `http://${given}`;
  if (/\.html?$/i.test(given) && existsSync(given)) return new URL(given, `file://${process.cwd()}/`).href;
  return null;
}

const KINDS = /\.(png|jpe?g)$/i;
const byNumber = new Intl.Collator('en', { numeric: true }).compare;

/** All files that are meant: folders stand for the pictures in them. */
function pictures(given: string[]): string[] {
  const files = given.flatMap((name) => {
    if (existsSync(name)) {
      if (!statSync(name).isDirectory()) return [name];
      const inside = readdirSync(name).filter((file) => KINDS.test(file) && !file.startsWith('.')).sort(byNumber).map((file) => join(name, file));
      if (inside.length === 0) throw new Error(`There are no PNGs or JPEGs in ${name}`);
      return inside;
    }
    // Windows leaves this to every program.
    const found = /[*?]/.test(name) ? globSync(name).sort(byNumber) : [];
    if (found.length > 0) return found;
    throw new Error(`There is no ${name}${/^[\w-]+(\.[\w-]+)+(\/|$)/.test(name) && !KINDS.test(name) ? `. If that is a web page: https://${name}` : ''}`);
  });
  // A shell puts 10.png before 2.png. The order only matters where nothing else tells which one comes first.
  const isAsShellsDo = files.every((file, k) => k === 0 || files[k - 1] <= file);
  return isAsShellsDo ? files.sort(byNumber) : files;
}

interface Output {
  folder: string;
  name: string;
  ending: '.png' | '.jpg' | '.pdf';
  isChosen: boolean;
}

function outputOf({ output, pieces, a4 }: Values): Output {
  const { dir, name, ext } = parse(output ?? (a4 ? 'dachshot.pdf' : 'dachshot.png'));
  const ending = ext.toLowerCase().replace('.jpeg', '.jpg');
  if (ending !== '.png' && ending !== '.jpg' && ending !== '.pdf') throw new Error(`The name of the file has to end with .png, .jpg or .pdf, not ${ext ? `with ${ext}` : 'without any of them'}`);
  if (a4 && ending !== '.pdf') throw new Error('Only a PDF can have sheets of paper');
  if (pieces && ending === '.pdf') throw new Error('A PDF cannot be saved in pieces. With --a4, it gets pages');
  if (dir && !existsSync(dir)) throw new Error(`There is no folder ${dir}`);
  return { folder: dir, name, ending, isChosen: output !== undefined };
}

async function save(long: LongImage, { pieces, a4 }: Values, { folder, name, ending, isChosen }: Output): Promise<string[]> {
  const count = pieces && pieces !== 'auto' ? Number(pieces) : undefined;
  const format = ending === '.jpg' ? 'jpeg' : 'png';
  const parts = ending === '.pdf' ? [await long.pdf(a4 ? 'a4' : 'long')] : pieces ? await long.pieces(count, format) : [await long[format]()];
  const names = (own: string): string[] => parts.map((_, k) => join(folder, `${own}${parts.length > 1 ? `-${String(k + 1).padStart(String(parts.length).length, '0')}` : ''}${ending}`));
  let files = names(name);
  // Nothing is overwritten that nobody has named.
  for (let k = 2; !isChosen && files.some((file) => existsSync(file)); k++) files = names(`${name}-${k}`);
  for (const [k, file] of files.entries()) await writeFile(file, parts[k]);
  return files;
}

/** The same for programs. Screenshots go by their names. */
function report(files: string[], { names, long, isCut }: Taken): object {
  const { width, height, direction, order, leftOut, joins } = long;
  return {
    files,
    width,
    height,
    direction,
    certain: isAll(long),
    ...(isRefused(long) && { status: long.status }),
    ...(long.message && { message: long.message }),
    ...(long.frame && { frame: long.frame }),
    ...(isCut && { goesOn: true }),
    order: order.map((k) => names[k]),
    ...(leftOut.length > 0 && { leftOut: leftOut.map((k) => names[k]) }),
    joins: joins.map(({ upper, lower, ...rest }) => ({ upper: names[upper], lower: names[lower], ...rest })),
  };
}

function describe(files: string[], { names, long, isCut, isGiven }: Taken): string[] {
  const { width, height, joins, leftOut, order } = long;
  const count = (n: number): string => n.toLocaleString('en');
  const name = (k: number): string => basename(names[k]);
  const where = files.length > 1 ? `${files[0]} to ${basename(files.at(-1)!)}` : files[0];
  const lines = [`${where}  ${count(width)} x ${count(height)}, from ${order.length} screenshot${order.length === 1 ? '' : 's'}${long.isCertain && order.length > 1 ? '. Every join is certain' : ''}`];
  if (isRefused(long)) lines.push(`The site answered with ${long.status}, so this may be something else than the page.${long.status === 404 ? '' : ` Some want you to sign in, or turn away browsers without a window. In your own, you can still capture it: ${PAGE}`}`);
  // In quotes like these, nothing that it says can do anything to a terminal.
  if (long.message) lines.push(`The page said: ${JSON.stringify(long.message.replace(/\s+/g, ' ').trim())}`);
  if (long.frame) lines.push(`Most of this page is one from another site, and that cannot be scrolled from here. This gets all of it: dachshot ${long.frame}`);
  if (long.isApart) lines.push('None of them continues another one, so they are below each other as they came.');
  else for (const { upper, lower, at, state, missing } of joins.filter((join: Join) => join.state !== 'certain')) {
    const spot = `${name(upper)} and ${name(lower)}, at ${long.direction === 'down' ? 'row' : 'column'} ${count(at)}`;
    lines.push(state === 'gap' ? `Something is missing between ${spot}${missing ? `: about ${missing} screens` : ''}` : `Please check the join between ${spot}`);
  }
  if (leftOut.length > 0 && isGiven) lines.push(`Left out, because others show all of it: ${leftOut.map(name).join(', ')}`);
  if (isCut) lines.push('The page may go on. With --most <n>, more screenshots are taken');
  return lines;
}

function number(values: Values, name: 'width' | 'height' | 'scale' | 'wait' | 'most'): number | undefined {
  const given = values[name];
  if (given === undefined) return undefined;
  const value = Number(given);
  if (!(value > 0) && !(name === 'wait' && value === 0)) throw new Error(`--${name} needs a number, not ${given}`);
  return value;
}

function pair(cookie: string): [string, string] {
  const at = cookie.indexOf('=');
  if (at < 1) throw new Error('--cookie needs a name and a value: --cookie session=abc');
  return [cookie.slice(0, at), cookie.slice(at + 1)];
}

function shell(command: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    exec(command, { encoding: 'buffer', maxBuffer: 1 << 28 }, (error, stdout, stderr) => (error ? reject(new Error(`${command}: ${stderr.toString().trim() || error.message}`)) : resolve(stdout)));
  });
}

function tell(text: string): 0 {
  process.stdout.write(`${text}\n`);
  return 0;
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: Error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  },
);
