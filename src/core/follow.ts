import { Doubt } from './doubt.ts';
import { markedRows } from './motion.ts';
import { type Area, type Step, stepBetween } from './step.ts';
import { wearsStripes } from './stripes.ts';
import type { Strip } from './types.ts';

/** Columns of the small copy of a screen on which movement is followed. It keeps every row. */
export const COLUMNS = 180;
/** Seconds for which a page has to stay so that it is at rest. While it moves, pictures can be incomplete. */
const REST = 0.12;
/** Seconds for which a screen has to stay so that it counts although nothing was scrolled on it. */
const LOOKED_AT = 0.5;
/** Part of the screen by which the page that watches can seem to move, because something on it pushes the rest down. */
const PUSHED = 0.5;
/** Part of the content that a picture has to share with those that were chosen before. */
const SHARED = 0.24;
/** A picture at rest is better than one in motion if it gets on by at least this part of the content. */
const FAR = 0.3;
/** Part of the screen that a bar takes, for as long as nothing better is known. */
const BAR = 0.12;
/** Rows that are not worth a picture. */
const NOTHING = 1;

/** One screen that went by. */
export interface Look {
  /** Its number, counted from the first one. */
  frame: number;
  /** Row of the page at the top of the screen, counted from where the scene began. */
  y: number;
  /** The number of the stretch that it belongs to. Within a stretch, there is no doubt about how far the page has moved. */
  stretch: number;
}

interface Seen extends Look {
  strip: Strip;
  /** When the page came to this place. */
  since: number;
  /** The latest screen of the same place that shows the scroll bar. On a Mac, it is gone soon after the page has come to rest. */
  bar: Strip;
}

/** The best pictures so far that show more than what has been chosen, on one side of it. */
interface Side {
  /** The one that shows most. */
  far: Seen | null;
  /** The same among those that were taken while the page was at rest. */
  rest: Seen | null;
}

/** A stretch in which the page can be followed without a break. */
interface Scene {
  chosen: Seen[];
  /** Rows of the page that the chosen ones show. */
  from: number;
  to: number;
  /** Rows of the screen between which the page scrolls, as far as that has been seen. */
  area: Area | null;
  above: Side;
  below: Side;
  /** Direction of the latest movement: 1 when the page was scrolled down, -1 when up. */
  heading: number;
  hasMoved: boolean;
  /** Whether it probably goes on where the one before ended, although that is not certain. */
  isPart: boolean;
  /** The longest time that the page stayed in one place. */
  rest: number;
  /** Seconds for which it was there while nobody could see the page that watches. */
  alone: number;
  /** Whether it is the page that watches. */
  isOwn: boolean;
}

export interface Followed {
  /** The screens that are needed, from the top of the page to the bottom. */
  looks: Look[];
  /** How many times the page could not be followed. Something may be missing there. */
  breaks: number;
}

/**
 * Watches a page while somebody scrolls it, and chooses the screens that show all of it in as few
 * pictures as sensible. It never gets to see a screen twice, so it says which ones have to be kept until
 * more is known.
 */
export class Follower {
  private readonly scenes: Scene[] = [];
  private scene: Scene | null = null;
  private latest: Seen | null = null;
  private before = { time: 0, isAlone: false };
  private readonly doubt = new Doubt();
  private count = 0;
  private stretch = 0;
  /** Whether the page has moved at all. */
  hasMoved = false;
  /** Whether it certainly has not moved since the screen before. */
  isStill = false;

  /**
   * Looks at the next screen, and returns its number. `time` is in seconds. `isAlone` says that nobody can see
   * the page that watches, and `isOwn` that this is what the screen shows. `isStill` says that the page is known
   * to be where it was.
   */
  look(strip: Strip, time: number, { isAlone = false, isOwn = false, isStill = false } = {}): number {
    this.pass(time, isAlone);
    const frame = this.place(strip, time, isStill);
    if (isOwn) this.scene!.isOwn = true;
    return frame;
  }

  private place(strip: Strip, time: number, isKnown: boolean): number {
    this.isStill = false;
    const frame = this.count++;
    const { latest, scene } = this;
    if (!latest || !scene) {
      this.begin(frame, strip, time);
      return frame;
    }
    const moved: Step | null = isKnown ? { by: 0, isSure: true, area: null } : stepBetween(latest.strip, strip, scene.area);
    const isDoubtful = !isKnown && moved !== null && (moved.isSure || moved.by === 0) && this.doubt.about(latest.strip, strip, moved, areaOf(scene), latest.bar);
    if (moved && moved.by === 0 && !isDoubtful) {
      // What was still loading may be there by now. So the newest screen of a place is the best one.
      const newer: Seen = { ...latest, frame, strip, bar: !isKnown && this.doubt.hasMoved ? strip : latest.bar };
      this.replace(latest, newer);
      this.latest = newer;
      this.isStill = moved.isSure;
      scene.rest = Math.max(scene.rest, time - latest.since);
      return frame;
    }
    if (!moved?.isSure || isDoubtful) {
      // Another screen that is still at hand may say more. A guess is worth nothing, because everything that follows would depend on it.
      const place = this.recognise(strip);
      if (place) this.go(scene, { frame, ...place, since: time, strip, bar: strip }, time);
      else {
        this.close(scene, time);
        this.begin(frame, strip, time, moved !== null);
      }
      return frame;
    }
    if (moved.area) scene.area = scene.area ? [Math.min(scene.area[0], moved.area[0]), Math.max(scene.area[1], moved.area[1])] : moved.area;
    scene.heading = Math.sign(moved.by);
    this.go(scene, { frame, y: latest.y + moved.by, stretch: latest.stretch, since: time, strip, bar: strip }, time);
    return frame;
  }

  /** The screens that may still be needed, or that are needed already. */
  get wanted(): Set<number> {
    const wanted = new Set<number>(this.latest ? [this.latest.frame] : []);
    for (const { chosen, above, below } of this.scenes) for (const look of [...chosen, above.far, above.rest, below.far, below.rest]) if (look) wanted.add(look.frame);
    return wanted;
  }

  /** Those that are needed whatever comes next. The latest one may still give way to a newer one of the same place. */
  get settled(): number[] {
    return this.scenes.flatMap(({ chosen }) => chosen.filter((look) => look !== this.latest).map(({ frame }) => frame));
  }

  /** Rows of the page that have been seen so far, in all scenes together. */
  get length(): number {
    return this.used.reduce((sum, scene) => {
      const more = (look: Seen | null, isBelow: boolean): number => (look ? Math.max(0, this.gain(scene, look, isBelow)) : 0);
      return sum + scene.to - scene.from + more(scene.below.far, true) + more(scene.above.far, false);
    }, 0);
  }

  /** Ends the watch. */
  finish(time: number, isAlone = false): Followed {
    this.pass(time, isAlone);
    if (this.scene) this.close(this.scene, time);
    const { used } = this;
    return { looks: used.flatMap(({ chosen }) => [...chosen].sort((a, b) => a.y - b.y).map(({ frame, y, stretch }) => ({ frame, y, stretch }))), breaks: Math.max(0, used.length - 1) };
  }

  /** The scenes that count. */
  private get used(): Scene[] {
    // Whoever scrolls in another tab of the same window comes from the page that watches, and goes back to it. Nobody
    // wants a picture of that, or of what was there before anybody could look at something else.
    const isBeside = this.scenes.some(({ isOwn }) => isOwn);
    const others = this.scenes.filter((scene) => !scene.isOwn && !(isBeside && scene.alone < LOOKED_AT && scene.to - scene.from < heightOf(scene) * (1 + PUSHED)));
    const scenes = others.length > 0 ? others : this.scenes;
    const moved = scenes.filter((scene) => scene.hasMoved || scene.isPart);
    // If nothing was scrolled at all, any screen will do. Otherwise, what only flashed by is a transition between two windows.
    if (moved.length === 0) return scenes.filter((scene) => scene.rest >= LOOKED_AT || scene === scenes[scenes.length - 1]);
    return scenes.filter((scene) => scene.hasMoved || scene.isPart || scene.rest >= LOOKED_AT);
  }

  /** The latest screen was there until now. */
  private pass(time: number, isAlone: boolean): void {
    if (this.scene && isAlone && this.before.isAlone) this.scene.alone += time - this.before.time;
    this.before = { time, isAlone };
  }

  private begin(frame: number, strip: Strip, time: number, isPart = false): void {
    const before = this.scene;
    const seen: Seen = { frame, y: 0, stretch: ++this.stretch, since: time, strip, bar: strip };
    const none = (): Side => ({ far: null, rest: null });
    const next: Scene = { chosen: [seen], from: 0, to: strip.rows, area: null, above: none(), below: none(), heading: before?.heading ?? 1, hasMoved: false, isPart, rest: 0, alone: 0, isOwn: false };
    // Whoever scrolls up and loses the thread comes out further up.
    if (before) this.scenes.splice(this.scenes.indexOf(before) + (before.heading < 0 ? 0 : 1), 0, next);
    else this.scenes.push(next);
    this.scene = next;
    this.latest = seen;
  }

  /** The page is somewhere else now. */
  private go(scene: Scene, now: Seen, time: number): void {
    const before = this.latest!;
    if (now.y !== before.y) this.hasMoved = true;
    const rest = time - before.since;
    scene.rest = Math.max(scene.rest, rest);
    if (!scene.hasMoved) {
      // Only now something is known about the bars.
      scene.hasMoved = true;
      [scene.from, scene.to] = areaOf(scene);
    }
    if (rest >= REST) {
      for (const [side, isBelow] of [[scene.below, true], [scene.above, false]] as const) if (this.gain(scene, before, isBelow) > NOTHING && !(side.rest && this.gain(scene, side.rest, isBelow) > this.gain(scene, before, isBelow))) side.rest = before;
    }
    this.latest = now;
    this.reach(scene, now, true);
    this.reach(scene, now, false);
  }

  /** Rows that a screen would add below what has been chosen, or above it. */
  private gain(scene: Scene, look: Seen, isBelow: boolean): number {
    const [top, bottom] = areaOf(scene);
    return isBelow ? look.y + bottom - scene.to : scene.from - look.y - top;
  }

  /** Chooses what is needed so that the page does not get out of reach on one side. */
  private reach(scene: Scene, now: Seen, isBelow: boolean): void {
    const side = isBelow ? scene.below : scene.above;
    const height = heightOf(scene);
    const gain = (look: Seen): number => this.gain(scene, look, isBelow);
    while (side.far && gain(now) > height * (1 - SHARED)) this.choose(scene, this.best(scene, side, isBelow)!);
    if (gain(now) > NOTHING && gain(now) >= (side.far ? gain(side.far) : 0)) side.far = now;
  }

  private best(scene: Scene, { far, rest }: Side, isBelow: boolean): Seen | null {
    const height = heightOf(scene);
    return rest && (this.gain(scene, rest, isBelow) >= height * FAR || !far) ? rest : far;
  }

  private choose(scene: Scene, look: Seen): void {
    scene.chosen.push(look);
    const [top, bottom] = areaOf(scene);
    scene.from = Math.min(scene.from, look.y + top);
    scene.to = Math.max(scene.to, look.y + bottom);
    for (const [side, isBelow] of [[scene.below, true], [scene.above, false]] as const) {
      for (const key of ['far', 'rest'] as const) if (side[key] && this.gain(scene, side[key], isBelow) <= NOTHING) side[key] = null;
    }
  }

  /** Nothing more comes in this scene. So whatever shows more than the chosen ones is needed. */
  private close(scene: Scene, time: number): void {
    const { latest } = this;
    if (latest && time - latest.since >= REST && scene.hasMoved) this.go(scene, { ...latest }, time);
    if (latest) scene.rest = Math.max(scene.rest, time - latest.since);
    for (const isBelow of [true, false]) {
      const side = isBelow ? scene.below : scene.above;
      while (side.far || side.rest) {
        // Pulled beyond its end, a page shows an empty area for a moment. Where it comes to rest, everything is there.
        if (side.far && side.rest && !this.showsMore(scene, side.far, side.rest, isBelow)) side.far = null;
        this.choose(scene, this.best(scene, side, isBelow)!);
      }
    }
  }

  /** Whether there is anything on a screen beyond what another one shows. */
  private showsMore(scene: Scene, look: Seen, other: Seen, isBelow: boolean): boolean {
    const [top, bottom] = areaOf(scene);
    const marked = markedRows(look.strip);
    const end = other.y - look.y;
    return (isBelow ? marked.subarray(Math.max(top, bottom + end), bottom) : marked.subarray(top, Math.min(bottom, top + end))).includes(1);
  }

  /** Looks for the place among all screens that are still at hand. */
  private recognise(strip: Strip): Pick<Look, 'y' | 'stretch'> | null {
    const { scene } = this;
    if (!scene) return null;
    const known = [scene.below.far, scene.below.rest, scene.above.far, scene.above.rest, ...scene.chosen.slice(-3)].filter((look) => look !== null);
    for (const look of [...new Set(known)]) {
      const moved = stepBetween(look.strip, strip, scene.area, false);
      // The less two screens have in common, the more often they do so by accident.
      if (moved?.isSure && Math.abs(moved.by) <= heightOf(scene) * FAR && !this.doubt.about(look.strip, strip, moved, areaOf(scene), look.bar)) return { y: look.y + moved.by, stretch: look.stretch };
    }
    return null;
  }

  /** Uses a newer screen of the same place instead of an older one. */
  private replace(old: Seen, newer: Seen): void {
    const { chosen, above, below } = this.scene!;
    const at = chosen.indexOf(old);
    if (at >= 0) chosen[at] = newer;
    for (const side of [above, below]) for (const key of ['far', 'rest'] as const) if (side[key] === old) side[key] = newer;
  }
}

/**
 * Follows a page that is scrolled down or to the side. Which of the two it is shows as soon as anything
 * moves. For a page that goes on to the side, every screen is turned: its rows are columns.
 */
export class Scout {
  /** Whether the page goes on to the side, or `null` as long as nothing has moved. */
  turned: boolean | null = null;
  /** Until that is known, both of them look at every screen. So nothing is lost that came before. */
  private readonly down = new Follower();
  private readonly aside = new Follower();

  /** Looks at the next screen, and returns its number. `turn` makes the turned copy of it. */
  look(upright: Strip, turn: () => Strip, time: number, isAlone = false): number {
    const about = { isAlone, isOwn: wearsStripes(upright) };
    if (this.turned) return this.aside.look(turn(), time, about);
    const frame = this.down.look(upright, time, about);
    if (this.turned === null) {
      // What stays where it is does not go to the side either.
      this.aside.look(turn(), time, { ...about, isStill: this.down.isStill });
      if (this.down.hasMoved) this.turned = false;
      else if (this.aside.hasMoved) this.turned = true;
    }
    return frame;
  }

  get wanted(): Set<number> {
    return this.turned === null ? new Set([...this.down.wanted, ...this.aside.wanted]) : this.follower.wanted;
  }

  get settled(): number[] {
    const { settled } = this.follower;
    if (this.turned !== null) return settled;
    const others = this.aside.settled;
    return settled.filter((frame) => others.includes(frame));
  }

  get length(): number {
    return this.follower.length;
  }

  finish(time: number, isAlone = false): Followed {
    return this.follower.finish(time, isAlone);
  }

  /** The one that counts. */
  private get follower(): Follower {
    return this.turned ? this.aside : this.down;
  }
}

/** The rows of the screen between which the page scrolls. As long as nobody knows, there may be a bar at both ends. */
function areaOf({ area, chosen }: Scene): Area {
  const { rows } = chosen[0].strip;
  return area ?? [Math.round(rows * BAR), Math.round(rows * (1 - BAR))];
}

function heightOf(scene: Scene): number {
  const [top, bottom] = areaOf(scene);
  return bottom - top;
}
