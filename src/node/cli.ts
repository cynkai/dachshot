#!/usr/bin/env node
import { exec } from 'node:child_process';
import { existsSync, globSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Android, pictureIn } from './android.ts';
import { addressOf, HELP, number, outputOf, pageOptions, read, save, type Values, version } from './arguments.ts';
import { capture, type Screen } from './capture.ts';
import { diff } from './diff.ts';
import { Progress } from './dog.ts';
import { doubtsOf, isAll, isRefused } from './doubts.ts';
import { capturePage } from './page.ts';
import { type Join, type LongImage, stitch } from './stitch.ts';

/** What comes back is what the program ends with: 0, or 2 if something is unclear and that is not wanted. */
async function run(args: string[]): Promise<number> {
  const { values, positionals } = read(args);
  if (values.version) return tell(version);
  if (values.help || (positionals.length === 0 && !values.look)) return tell(HELP);
  if (positionals[0] === 'diff') {
    const { text, isSame } = await diff(positionals.slice(1), values);
    tell(text);
    return values.strict && !isSame ? 2 : 0;
  }
  const output = outputOf(values, 'dachshot');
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
  return values.strict && (!isAll(taken.long) || taken.long.goesOn) ? 2 : 0;
}

interface Taken {
  /** What to call the screenshots. */
  names: string[];
  long: LongImage;
  /** Whether somebody else has taken them. */
  isGiven: boolean;
}

async function photograph(given: string[], values: Values, progress: Progress): Promise<Taken> {
  const most = number(values, 'most') ?? 50;
  const direction = values.right ? 'right' : undefined;
  const common = { direction, marks: values.marks, most, onProgress: (share: number) => progress.reach(share) } as const;
  let count = 0;
  const onScreenshot = (k: number): void => progress.say(`Screenshot ${(count = k)}`);
  const taken = (long: LongImage): Taken => ({ names: Array.from({ length: count }, (_, k) => `screenshot ${k + 1}`), long, isGiven: false });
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
    return taken(await capturePage(address, { ...pageOptions(values), ...common, onScreenshot }));
  }
  const files = pictures(given);
  progress.say(`Joining ${files.length} screenshots`);
  return { names: files, long: await stitch(files, common), isGiven: true };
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

/** The same for programs. Screenshots go by their names. */
function report(files: string[], { names, long }: Taken): object {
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
    ...(long.goesOn && { goesOn: true }),
    order: order.map((k) => names[k]),
    ...(leftOut.length > 0 && { leftOut: leftOut.map((k) => names[k]) }),
    joins: joins.map(({ upper, lower, ...rest }) => ({ upper: names[upper], lower: names[lower], ...rest })),
  };
}

function describe(files: string[], { names, long, isGiven }: Taken): string[] {
  const { width, height, joins, leftOut, order } = long;
  const count = (n: number): string => n.toLocaleString('en');
  const name = (k: number): string => basename(names[k]);
  const where = files.length > 1 ? `${files[0]} to ${basename(files.at(-1)!)}` : files[0];
  const lines = [`${where}  ${count(width)} x ${count(height)}, from ${order.length} screenshot${order.length === 1 ? '' : 's'}${long.isCertain && order.length > 1 ? '. Every join is certain' : ''}`];
  lines.push(...doubtsOf(long));
  if (long.isApart) lines.push('None of them continues another one, so they are below each other as they came.');
  else for (const { upper, lower, at, state, missing } of joins.filter((join: Join) => join.state !== 'certain')) {
    const spot = `${name(upper)} and ${name(lower)}, at ${long.direction === 'down' ? 'row' : 'column'} ${count(at)}`;
    lines.push(state === 'gap' ? `Something is missing between ${spot}${missing ? `: about ${missing} screens` : ''}` : `Please check the join between ${spot}`);
  }
  if (leftOut.length > 0 && isGiven) lines.push(`Left out, because others show all of it: ${leftOut.map(name).join(', ')}`);
  if (long.goesOn) lines.push('The page may go on. With --most <n>, more screenshots are taken');
  return lines;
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
