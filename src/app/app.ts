import type { Cover } from '../core/cover.ts';
import { withoutImage } from '../core/cover.ts';
import type { Landmark, Offset } from '../core/layout.ts';
import { type Cut, type Edge, endsOf, isShown, locate, type Place, sliceAt, startsOf, UNCUT, withCut } from '../core/plan.ts';
import { STRIPES } from '../core/stripes.ts';
import type { Found } from '../worker/protocol.ts';
import type { Watching } from '../worker/watch.ts';
import { Client } from './client.ts';
import { dog, stretch } from './dog.ts';
import { button, h, icon } from './dom.ts';
import { inNaturalOrder } from './files.ts';
import { canInstall, install } from './install.ts';
import { openJoinDialog } from './join-dialog.ts';
import { Keeper } from './keep.ts';
import { t, words } from './language.ts';
import { asTheyAre, columnsOf, coversOf, directionOf, type Doc, docOf, evenSides, type HiddenItem, History, isApart, isEvened, isLaidLike, isSameSize, joinKey, movedItems, movedPlace, movedTrim, offsetsFor, openJoins, planOf, type Shot, trimWithout, withoutHalves } from './model.ts';
import { openOrderDialog } from './order-dialog.ts';
import { type Mode, Preview } from './preview.ts';
import { openSaveDialog } from './save-dialog.ts';
import { drawSample } from './sample.ts';
import { clearToast, toast, type ToastAction } from './toast.ts';
import { framesOf } from './video.ts';
import { canWatch, chooseWindow, isScreen, Watch } from './watch.ts';

/** Height of the lowest stripe that the page wears while it watches a window. */
const STRIPE = 2;

interface Work {
  text: string;
  progress: number;
  controller: AbortController;
}

/** A picture that is about to be added. */
interface Picture {
  blob: Blob;
  landmark?: Landmark;
}

/** Holds everything together: the pictures, their arrangement and the page that shows them. */
export class App {
  readonly client = new Client();
  readonly shots = new Map<number, Shot>();
  readonly element = h('main', {});
  private readonly history = new History();
  private readonly keeper = new Keeper();
  private readonly listeners = new Set<() => void>();
  private readonly preview: Preview;
  private readonly picker: HTMLInputElement;
  private readonly words = h('section', { class: 'words' });
  private readonly stage = h('section', { class: 'stage' });
  private work: Work | null = null;
  /** The window that is being watched while somebody scrolls in it. */
  private watch: Watch | null = null;
  private mode: Mode = 'look';
  /** Where the picture is about to be cut. Two lines select what is in between. */
  private lines: Edge[] = [];
  private style: Cover['style'] = 'mosaic';
  private nextShot = 1;
  private nextGroup = 1;
  /** The pictures the worker currently compares, and in which direction. */
  private known: { ids: number[]; turned: boolean } = { ids: [], turned: false };
  private last: Promise<void> = Promise.resolve();
  /** Whether somebody is about to press one of the buttons below the headline, and what has to be shown there afterwards. */
  private isPressing = false;
  private waiting: Node[] | null = null;

  constructor() {
    this.preview = new Preview({
      openJoin: (k) => openJoinDialog(this, k),
      tapCover: (cover) => this.offerToShow(cover.group),
      tapSpot: (place) => void this.hideAt(place),
      tapNothing: () => toast(t.nothingHere),
      select: (places) => void this.hideArea(places),
      openCut: (cut) => toast(t.cutHere, [{ label: t.putBack, run: () => void this.change((doc) => ({ ...doc, trim: { ...doc.trim, cuts: doc.trim.cuts.filter((_, k) => k !== cut) } })) }]),
      cutAt: (y) => void this.addLine(y),
      aim: () => toast(this.mode === 'cut' ? t.aimCut : t.aimHide, [], true),
      moveLine: (line, y) => {
        this.lines[line] = this.edgeAt(y);
      },
      removeLine: (line) => {
        this.lines.splice(line, 1);
        this.render();
      },
      setSides: (left, right) => void this.change((doc) => ({ ...doc, trim: { ...doc.trim, left, right } })),
    });
    this.picker = h('input', {
      type: 'file',
      accept: 'image/*,video/*',
      multiple: true,
      hidden: true,
      onchange: () => {
        void this.addFiles([...(this.picker.files ?? [])]);
        this.picker.value = '';
      },
    });
    this.element.append(this.words, this.stage, this.picker);
    this.keepPressed();
    this.render();
  }

  /** A button that is replaced after a finger came down on it, and before it is gone, is never clicked. So whatever is new has to wait that long. */
  private keepPressed(): void {
    let press = 0;
    const letGo = (): void => {
      this.isPressing = false;
      const words = this.waiting;
      this.waiting = null;
      if (words) this.write(words);
    };
    this.words.addEventListener('pointerdown', () => {
      press++;
      this.isPressing = true;
    });
    // By the time a click arrives here, the button knows about it.
    addEventListener('click', letGo);
    // There is none if somebody scrolls, or lets go somewhere else.
    for (const type of ['pointerup', 'pointercancel']) {
      addEventListener(type, () => {
        const own = press;
        if (this.isPressing) setTimeout(() => own === press && letGo(), 100);
      });
    }
  }

  get doc(): Doc | null {
    return this.history.current;
  }

  on(listener: () => void): void {
    this.listeners.add(listener);
  }

  off(listener: () => void): void {
    this.listeners.delete(listener);
  }

  /** Runs changes one after the other. Quick taps would otherwise start from a state that is already outdated. */
  private inTurn(change: () => Promise<void>): Promise<void> {
    this.last = this.last.then(change).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error(error);
      toast(t.failed);
    });
    return this.last;
  }

  /** A change that needs no work from the worker. */
  private change(edit: (doc: Doc) => Doc | null): Promise<void> {
    return this.inTurn(async () => {
      if (!this.doc) return;
      const next = edit(this.doc);
      if (next !== this.doc) this.commit(next);
    });
  }

  // ---- Adding pictures

  addFiles(files: File[]): Promise<void> {
    const usable = files.filter((f) => /^(image|video)\//.test(f.type) || f.type === '');
    if (usable.length === 0) return Promise.resolve();
    for (const dialog of document.querySelectorAll('dialog')) dialog.close();
    return this.inTurn(() => this.working((work) => this.read(inNaturalOrder(usable), work)));
  }

  private async read(files: File[], work: Work): Promise<void> {
    const { signal } = work.controller;
    const pictures: Picture[] = [];
    const notes: string[] = [];
    let unreadable = 0;
    for (const file of files) {
      if (!file.type.startsWith('video/')) {
        pictures.push({ blob: file });
        continue;
      }
      this.report(work, t.recordingProgress, 0);
      try {
        const frames = await framesOf(file, signal, (value) => this.report(work, t.recordingProgress, value * 0.7));
        if (frames.pictures.length === 0) notes.push(t.noFrames);
        else if (frames.still > 0) notes.push(t.stillScenes(frames.still));
        pictures.push(...frames.pictures.map((blob) => ({ blob })));
      } catch (error) {
        signal.throwIfAborted();
        console.warn('Skipped a recording', error);
        unreadable++;
      }
    }
    unreadable += await this.take(pictures, work);
    if (unreadable > 0) notes.push(t.unreadable(unreadable));
    if (notes.length > 0) toast(notes.join(' '));
  }

  /** Adds pictures to those that are there already, and says how many of them could not be opened. `turned` puts them side by side if they are the first ones. */
  private async take(pictures: Picture[], work: Work, turned: true | null = null): Promise<number> {
    const { signal } = work.controller;
    const added: number[] = [];
    let unreadable = 0;
    try {
      for (const [k, { blob, landmark }] of pictures.entries()) {
        this.report(work, t.reading(k + 1, pictures.length), (k / pictures.length) * 0.7);
        const id = this.nextShot++;
        this.shots.set(id, { id, blob, url: URL.createObjectURL(blob), landmark });
        added.push(id);
        try {
          await this.client.call('add', [id, blob, landmark], { signal });
        } catch (error) {
          signal.throwIfAborted();
          console.warn('Skipped a file', error);
          this.forget([added.pop()!]);
          unreadable++;
        }
      }
      // What was taken out before stays out, and the order on the screen is the one to start from.
      if (added.length > 0) await this.arrange([...(this.doc ? [...this.doc.order, ...this.doc.duplicates] : []), ...added], added, work, this.doc, this.doc ? directionOf(this.doc) : turned);
    } catch (error) {
      this.forget(added);
      throw error;
    }
    return unreadable;
  }

  /** Lets somebody scroll in another window, and joins everything that goes by there. */
  async capture(): Promise<void> {
    // This page can be in the window as well. So it has to wear its stripes before the first picture of that is taken.
    const band = stripes();
    document.body.prepend(band);
    try {
      const stream = await this.askForWindow();
      if (stream) await this.inTurn(() => this.working((work) => this.follow(stream, work, band)));
    } finally {
      band.remove();
    }
  }

  /** Browsers only let somebody choose a window right after a click, so nothing that takes time may come before this. */
  private async askForWindow(): Promise<MediaStream | null> {
    try {
      const stream = await chooseWindow();
      if (!isScreen(stream)) return stream;
      for (const track of stream.getTracks()) track.stop();
      toast(t.wholeScreen);
    } catch (error) {
      // Whoever has changed their mind knows about it. But maybe it was the computer that said no.
      if (!(error instanceof DOMException && error.name === 'NotAllowedError' && !/system/i.test(error.message))) toast(t.noWindow);
    }
    return null;
  }

  private async follow(stream: MediaStream, work: Work, band: HTMLElement): Promise<void> {
    const { signal } = work.controller;
    const watch = new Watch(stream, (state) => this.reportWatch(state));
    const { title } = document;
    signal.addEventListener('abort', () => watch.stop());
    this.watch = watch;
    this.render();
    try {
      const { pictures, breaks, turned } = await this.client.call('watch', [watch.port, String(Date.now())], { signal, transfer: [watch.port] });
      this.watch = null;
      band.remove();
      this.render();
      await this.take(pictures, work, turned || null);
      // Often enough, what was lost for a moment has found its place all the same.
      if (breaks > 0 && this.doc?.joins.some(({ confidence }) => confidence === 'none')) toast(t.tooFast);
      else if (pictures.length < 2) toast(t.stoodStill);
    } finally {
      watch.close();
      this.watch = null;
      document.title = title;
    }
  }

  /** Says how far somebody has come, also in the tab, because that may be all that can be seen of this page. */
  private reportWatch({ rows }: Watching): void {
    const label = this.stage.querySelector('.work-text');
    if (label) label.textContent = t.watched(rows);
    this.stage.querySelector<HTMLElement>('.work')?.style.setProperty('--long', String(rows));
    document.title = `● ${t.watched(rows)} · Dachshot`;
  }

  private forget(ids: number[]): void {
    for (const id of ids) {
      URL.revokeObjectURL(this.shots.get(id)!.url);
      this.shots.delete(id);
    }
    void this.client.call('remove', [ids]);
  }

  /** Brings back what this tab was working on before the page was loaded again. */
  restore(): Promise<void> {
    const { keeper } = this;
    if (!keeper.hasWork) return Promise.resolve();
    return this.inTurn(async () => {
      let isBack = false;
      try {
        await this.working(async (work) => {
          const { signal } = work.controller;
          this.report(work, t.restoring, 0);
          const kept = await keeper.load();
          if (!kept) return;
          for (const [k, { id, blob, landmark }] of kept.files.entries()) {
            this.shots.set(id, { id, blob, url: URL.createObjectURL(blob), landmark });
            await this.client.call('add', [id, blob, landmark], { signal });
            this.report(work, t.restoring, (k + 1) / kept.files.length);
          }
          this.nextShot = Math.max(...kept.doc.ids) + 1;
          this.nextGroup = Math.max(0, ...kept.doc.hidden.map(({ group }) => group)) + 1;
          this.commit(kept.doc);
          isBack = true;
        });
        keeper.done();
        if (isBack) toast(t.restored);
      } catch (error) {
        if (isBack) throw error;
        this.forget([...this.shots.keys()]);
        await keeper.drop();
        if (error instanceof DOMException && error.name === 'AbortError') return;
        console.warn('Could not bring back what was kept', error);
        toast(t.notRestored);
      }
    });
  }

  /** Whether nothing is lost when the page is loaded again. */
  async isSafe(): Promise<boolean> {
    await this.last;
    return !this.doc || (await this.keeper.isSafe());
  }

  async addSample(): Promise<void> {
    const files = await drawSample().catch((error: unknown) => {
      console.error(error);
      toast(t.failed);
      return [];
    });
    await this.addFiles(files);
  }

  /**
   * `turned` puts the screenshots side by side. As long as nobody has decided about that, and nothing
   * fits below each other, both directions are tried.
   */
  private async arrange(ids: number[], added: number[], work: Work, before = this.doc, turned = before && directionOf(before)): Promise<void> {
    this.report(work, t.arranging, 0.7);
    const signal = work.controller.signal;
    this.known = { ids: [], turned: false };
    const found = await this.client.call('arrange', [ids, turned], { signal, progress: (value) => this.report(work, t.arranging, 0.7 + value * 0.3) });
    const side = found.turned;
    this.known = { ids, turned: side };
    const next: Doc = { ...docOf(found, ids), ...(before && { chosen: before.chosen, plain: before.plain, options: before.options, trim: UNCUT }) };
    const isTurned = before !== null && before.turned !== side;
    if (isTurned) {
      // Pictures that have nothing in common are put side by side on purpose.
      next.plain ||= side && isApart(found);
    } else if (before) {
      next.approved = before.approved;
      next.trim = movedTrim(before.trim, before, next);
      // What the user placed by hand stays where it is.
      const offsets = next.joins.map((join): Offset => {
        const old = before.joins.find((j) => j.upper === join.upper && j.lower === join.lower);
        if (old && [join.upper, join.lower].every((id) => isSameSize(id, before, next)) && before.approved.includes(joinKey(old))) return old.confidence === 'none' ? null : old.offset;
        return join.confidence === 'none' ? null : join.offset;
      });
      next.joins = await this.client.call('stitch', [next.order, offsets], { signal });
    }
    next.trim = evenSides(next, isTurned ? null : before);
    // Something that is hidden everywhere has to be hidden on the new pictures too.
    for (const item of before ? movedItems(before.hidden, before, next) : []) {
      const more = item.everywhere && added.length > 0 ? await this.client.call('search', [item.origin, added], { signal }) : null;
      next.hidden.push({ ...item, places: [...item.places, ...(more?.places.slice(1) ?? [])] });
    }
    this.commit(next);
    if (side && turned === null) toast(t.wentBeside, [{ label: t.below, run: () => void this.turn(false) }]);
  }

  // ---- Changing the arrangement

  setJoin(position: number, offset: number | null): Promise<void> {
    return this.inTurn(async () => {
      const doc = this.doc!;
      const offsets = offsetsFor(doc.order, doc);
      offsets[position] = offset;
      const joins = await this.client.call('stitch', [doc.order, offsets]);
      this.commit({ ...doc, joins, approved: [...new Set([...doc.approved, joinKey(joins[position])])] });
    });
  }

  /** Puts the screenshots side by side, or below each other. */
  turn(turned: boolean): Promise<void> {
    return this.inTurn(async () => {
      const { doc } = this;
      if (doc && doc.turned !== turned) await this.working((work) => this.arrange([...doc.order, ...doc.duplicates], [], work, { ...doc, chosen: true }, turned));
    });
  }

  /** Joins pictures that have nothing in common. Nothing is missing between them. */
  private joinAsTheyAre(): Promise<void> {
    return this.change((doc) => ({ ...doc, plain: true, chosen: true }));
  }

  move(id: number, by: number): Promise<void> {
    return this.inTurn(async () => {
      const doc = this.doc!;
      const order = [...doc.order];
      const at = order.indexOf(id);
      if (at + by < 0 || at + by >= order.length) return;
      order.splice(at, 1);
      order.splice(at + by, 0, id);
      await this.reorder(doc, order);
    });
  }

  remove(id: number): Promise<void> {
    return this.inTurn(async () => {
      const doc = this.doc!;
      const order = doc.order.filter((other) => other !== id);
      if (order.length === doc.order.length) return;
      const rest = { ...doc, hidden: withoutImage(doc.hidden, id, doc.width, doc) as HiddenItem[], trim: trimWithout(id, doc) };
      // Something may have been left out only because this picture showed it too, or the others may not be as wide as this one.
      if (doc.duplicates.length > 0 || doc.spans) await this.working((work) => this.arrange([...order, ...doc.duplicates], [], work, rest));
      else await this.reorder(rest, order);
    });
  }

  putBack(id: number): Promise<void> {
    return this.inTurn(async () => {
      const doc = this.doc!;
      const order = [...doc.order];
      const at = order.findIndex((other) => other > id);
      order.splice(at < 0 ? order.length : at, 0, id);
      await this.reorder({ ...doc, duplicates: doc.duplicates.filter((other) => other !== id) }, order);
    });
  }

  private async reorder(doc: Doc, order: number[]): Promise<void> {
    if (order.length === 0) {
      this.commit(null);
      return;
    }
    const joins = await this.client.call('stitch', [order, offsetsFor(order, doc)]);
    this.commit({ ...doc, order, joins });
  }

  setOption(key: keyof Doc['options'], value: boolean): Promise<void> {
    return this.change((doc) => ({ ...doc, options: { ...doc.options, [key]: value } }));
  }

  showJoin(position: number): void {
    this.setMode('look');
    this.preview.joinElement(position)?.scrollIntoView({ block: 'center', inline: 'center' });
    openJoinDialog(this, position);
  }

  setMode(mode: Mode): void {
    if (this.mode === mode) return;
    const before = this.mode;
    // Whoever uses the keyboard goes on with the picture, and later with the button from where they came.
    const byKeyboard = document.activeElement?.matches(':focus-visible') ?? false;
    this.mode = mode;
    this.lines = [];
    clearToast();
    this.render();
    if (!byKeyboard) return;
    if (mode === 'look') this.words.querySelector<HTMLElement>(`.to-${before}`)?.focus({ preventScroll: true });
    else this.preview.startAim();
  }

  // ---- Cutting

  /** The line above a row of the finished picture, as it is shown while cutting. */
  private edgeAt(y: number): Edge {
    const doc = this.doc!;
    const { slices } = planOf(doc, true);
    const slice = sliceAt({ slices }, y) ?? slices.findLast((s) => s.y <= y) ?? slices[0];
    return { image: slice.image, row: Math.min(slice.to, Math.round(y - slice.y + slice.from)) };
  }

  private async addLine(y: number): Promise<void> {
    await this.inTurn(async () => {
      const row = await this.client.call('between', [planOf(this.doc!, true), y]);
      if (this.mode !== 'cut') return;
      // A third line starts all over.
      if (this.lines.length === 2) this.lines = [];
      this.lines.push(this.edgeAt(row));
      this.render();
    });
  }

  /** Takes parts out, given as lines from top to bottom. */
  private cutAway(parts: (doc: Doc, start: Edge, end: Edge) => Cut[], bars: Partial<Doc['options']>): void {
    const kept = this.doc!;
    void this.change((doc) => {
      const cuts = parts(doc, ...endsOf(doc)).reduce((all, cut) => withCut(all, cut, doc), doc.trim.cuts);
      const next = { ...doc, trim: { ...doc.trim, cuts }, options: { ...doc.options, ...bars } };
      if (planOf(next).slices.length === 0) {
        toast(t.nothingLeft);
        return doc;
      }
      this.lines = [];
      const actions = [{ label: t.undo, run: () => void this.undo() }];
      if (bars.topBar === false && kept.options.topBar && doc.bars[doc.order[0]].top > 0) actions.push({ label: words(kept.turned).keepTopBar, run: () => void this.setOption('topBar', true) });
      toast(t.cutDone, actions);
      return next;
    });
  }

  private restoreCuts(): void {
    void this.change((doc) => ({ ...doc, trim: evenSides({ ...doc, trim: UNCUT }, null), options: { ...doc.options, topBar: true, bottomBar: true } }));
  }

  // ---- Hiding

  private hideAt({ image, rect }: Place): Promise<void> {
    return this.inTurn(async () => {
      const spot = await this.client.call('pick', [image, rect.x, rect.y]);
      if (!spot) toast(t.nothingHere);
      else await this.hide([{ image, rect: spot }], true);
    });
  }

  private async hideArea(places: Place[]): Promise<void> {
    if (places.length > 0) await this.inTurn(() => this.hide(places, places.length === 1));
  }

  private async hide(places: Place[], everywhere: boolean): Promise<void> {
    const group = this.nextGroup++;
    const [origin] = places;
    const { tone } = await this.client.call('search', [origin, []]);
    const doc = this.doc!;
    this.commit({ ...doc, hidden: [...doc.hidden, { group, style: this.style, tone, places, origin, everywhere }] });
    // The spot itself is covered at once. Looking for more of the same takes longer, and nobody has to wait for it.
    if (everywhere) void this.hideTheRest(group, origin, doc);
    else this.offerToShow(group);
  }

  private async hideTheRest(group: number, origin: Place, searched: Doc): Promise<void> {
    toast(t.searching, [], true);
    try {
      const { places } = await this.client.call('search', [origin, searched.ids]);
      const more = (doc: Doc, item: HiddenItem): HiddenItem => ({ ...item, places: [...item.places, ...places.slice(1).map((p) => movedPlace(p, searched, doc))] });
      // Every state in the history gets the full list, so that undoing something else cannot uncover it.
      this.history.rewrite((doc) => ({ ...doc, hidden: doc.hidden.map((item) => (item.group === group && item.everywhere ? more(doc, item) : item)) }));
      this.changed();
      this.offerToShow(group);
    } catch (error) {
      console.error(error);
      toast(t.failed);
    }
  }

  /** Hides every profile picture and every name in a chat. */
  private hidePeople(): Promise<void> {
    toast(t.searching, [], true);
    return this.inTurn(async () => {
      const doc = this.doc!;
      // Side by side, every screenshot is a chat of its own.
      const starts = doc.turned ? {} : Object.fromEntries(startsOf(doc).map((start, k) => [doc.order[k], start]));
      const { people: all, title } = await this.client.call('people', [doc.ids, columnsOf(doc), starts]);
      const people = withoutHalves(all, doc);
      if (this.mode !== 'hide') return;
      const covered = coversOf(doc);
      const isNew = ({ image, rect }: Place): boolean => !covered.some((c) => c.image === image && Math.abs(c.x - rect.x) < rect.h * 0.4 && Math.abs(c.y - rect.y) < rect.h * 0.4);
      const itemsFor = (found: Found[]): HiddenItem[] =>
        found
          .map(({ places, tone }) => ({ places: places.filter(isNew), tone }))
          .filter(({ places }) => places.length > 0)
          .map((one) => ({ ...one, group: this.nextGroup++, style: this.style, origin: one.places[0], everywhere: true }));
      const items = itemsFor(people.flatMap(({ faces, names, tone, nameTone }) => [{ places: faces, tone }, { places: names, tone: nameTone }]));
      // The name of the other person can be in the title and nowhere else.
      const above = itemsFor([title]);
      if (items.length + above.length === 0) {
        toast(people.length > 0 || title.places.length > 0 ? t.peopleHiddenAlready : t.nobody);
        return;
      }
      this.commit({ ...doc, hidden: [...doc.hidden, ...above, ...items] });
      const found = t.peopleHidden(people.length, this.countShown(items));
      const advice = people.some(({ names }) => names.length > 0) ? t.lookThrough : t.noNames;
      const actions: ToastAction[] = [{ label: t.undo, run: () => void this.undo() }];
      // On a computer, the list beside the chat is full of names as well.
      const cut = doc.turned ? null : this.cutColumns(doc);
      if (cut) actions.push({ label: t.cutColumns, run: cut });
      // A wide full stop has its own space.
      toast(people.length > 0 ? found + (found.endsWith('。') ? '' : ' ') + advice : t.titleHidden, actions);
    });
  }

  /** What cuts off the columns beside the content, or `null` if nothing is left of them. */
  private cutColumns({ joins, trim }: Doc): (() => void) | null {
    const beside = columnsOf({ joins });
    const [left, right] = [Math.max(trim.left, beside.left), Math.max(trim.right, beside.right)];
    if (left === trim.left && right === trim.right) return null;
    return () => void this.change((now) => ({ ...now, trim: { ...now.trim, left, right } }));
  }

  /** Number of covers that can be seen in the finished picture. */
  private countShown(items: HiddenItem[]): number {
    const doc = this.doc!;
    const plan = planOf(doc);
    return coversOf({ ...doc, hidden: items }).filter((c) => isShown({ image: c.image, rect: c }, plan)).length;
  }

  /** Says how much is hidden, and lets the user take it back. */
  private offerToShow(group: number): void {
    const { doc } = this;
    const item = doc?.hidden.find((i) => i.group === group);
    if (!doc || !item) return;
    const count = this.countShown([item]);
    const replace = (next: HiddenItem[]): Promise<void> => this.change((d) => ({ ...d, hidden: d.hidden.flatMap((i) => (i.group === group ? next : [i])) }));
    const actions = [
      {
        label: t.showAgain,
        run: () => {
          void replace([]);
          toast(t.shown(count), [{ label: t.undo, run: () => void this.undo() }]);
        },
      },
    ];
    if (count > 1 && item.everywhere) actions.push({ label: t.onlyHere, run: () => void replace([{ ...item, everywhere: false, places: [item.origin] }]) });
    toast(t.hidden(Math.max(1, count)), actions);
  }

  // ---- History

  undo(): Promise<void> {
    return this.inTurn(() => this.jump(() => this.history.undo()));
  }

  redo(): Promise<void> {
    return this.inTurn(() => this.jump(() => this.history.redo()));
  }

  private async jump(change: () => void): Promise<void> {
    change();
    clearToast();
    this.changed();
    await this.sync();
  }

  /** The worker compares one set of pictures at a time. This makes sure that it is the one on the screen. */
  private async sync(): Promise<void> {
    if (!this.doc) return;
    const { ids, turned } = this.doc;
    if (turned === this.known.turned && ids.join() === this.known.ids.join()) return;
    const found = await this.client.call('arrange', [ids, turned]);
    this.known = { ids, turned };
    // What an older version has kept can be laid out in another way. Whatever is hidden has to move along.
    if (!isLaidLike(this.doc, found)) await this.arrange(ids, [], { text: '', progress: 0, controller: new AbortController() }, this.doc, turned);
  }

  private commit(doc: Doc | null): void {
    this.history.commit(doc && asTheyAre(doc));
    this.changed();
  }

  private changed(): void {
    if (!this.doc) this.mode = 'look';
    // Undo can take away what a line was drawn on.
    if (this.lines.some(({ image }) => !this.doc?.order.includes(image))) this.lines = [];
    this.render();
    this.keeper.save(this.doc, this.shots);
    for (const listener of [...this.listeners]) listener();
  }

  /** Clears up after tabs that are gone. If that does not work now, it will at the next visit. */
  async tidy(): Promise<void> {
    await this.last;
    await this.keeper.tidy().catch(() => {});
  }

  private restart(): void {
    void this.change(() => null);
    toast(t.restarted, [{ label: t.undo, run: () => void this.undo() }]);
  }

  // ---- The page

  /** Runs something that takes a while and shows its progress in the dog. */
  private async working(run: (work: Work) => Promise<void>): Promise<void> {
    const work: Work = { text: t.arranging, progress: 0, controller: new AbortController() };
    this.work = work;
    this.mode = 'look';
    this.lines = [];
    clearToast();
    this.render();
    try {
      await run(work);
    } finally {
      this.work = null;
      this.render();
      // After a cancelled attempt the worker may be left with something else than what is shown.
      await this.sync();
    }
  }

  private report(work: Work, text: string, progress: number): void {
    work.text = text;
    work.progress = progress;
    const label = this.stage.querySelector('.work-text');
    if (label) label.textContent = text;
    this.stage.querySelector<HTMLElement>('.work')?.style.setProperty('--progress', String(progress));
  }

  render(): void {
    const { doc, work } = this;
    document.body.dataset.stage = work ? 'working' : doc ? 'ready' : 'empty';
    document.body.dataset.mode = this.mode;
    document.body.toggleAttribute('data-beside', !work && doc?.turned === true);
    this.write(work ? this.workWords() : doc ? this.readyWords(doc) : this.emptyWords());
    let body: HTMLElement;
    if (work) body = this.workBody(work);
    else if (doc) {
      this.preview.update(doc, planOf(doc, this.mode === 'cut'), coversOf(doc), this.shots, this.mode, this.lines);
      body = this.preview.element;
    } else body = this.emptyBody();
    if (this.stage.querySelector('.dog-body > :last-child') === body && (this.stage.querySelector('.on-all-fours') !== null) === (doc?.turned ?? false)) return;
    const before = this.stage.offsetHeight;
    const next = dog(body, body === this.preview.element && doc?.turned === true);
    this.stage.replaceChildren(next);
    if (doc && !work && before > 0) stretch(next, before);
  }

  /** Replaces the words without taking the focus away from what was just pressed. */
  private write(words: Node[]): void {
    if (this.isPressing) {
      this.waiting = words;
      return;
    }
    const nameOf = (node: Element): string => (node instanceof HTMLInputElement ? node.value : (node.getAttribute('aria-label') ?? node.textContent!));
    const active = document.activeElement;
    const name = active && this.words.contains(active) ? nameOf(active) : null;
    this.words.replaceChildren(...words);
    if (name === null) return;
    const all = [...this.words.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')];
    const at = all.findIndex((node) => nameOf(node) === name);
    // Once there is nothing left to undo, the button next to it is the closest one.
    [all[at], all[at + 1], all[at - 1]].find((node) => node && !node.disabled)?.focus({ preventScroll: true });
  }

  private emptyWords(): Node[] {
    return [
      h('h1', {}, t.title),
      h('p', { class: 'intro' }, t.intro),
      h('p', { class: 'privacy' }, icon('lock'), h('span', {}, t.privacy)),
      h('p', { class: 'privacy' }, icon('home'), h('span', {}, t.free, canInstall() && button(t.install, { class: 'install', onclick: () => void install() }))),
    ];
  }

  private emptyBody(): HTMLElement {
    return h(
      'div',
      { class: 'drop' },
      button(t.choose, { icon: 'add', class: 'primary big', onclick: () => this.picker.click() }),
      h('p', { class: 'drop-hint' }, t.dropHint),
      h('p', { class: 'drop-now', 'aria-hidden': 'true' }, t.dropNow),
      canWatch() ? h('div', { class: 'capture' }, button(t.capture, { icon: 'window', class: 'big', onclick: () => void this.capture() }), h('p', { class: 'hint' }, t.captureHint)) : h('p', { class: 'hint' }, t.recording),
      button(t.sample, { class: 'link', onclick: () => void this.addSample() }),
    );
  }

  private workWords(): Node[] {
    return this.watch ? [h('h1', { class: 'small' }, t.watching), h('p', { class: 'intro' }, t.watchingHint)] : [h('h1', { class: 'small' }, t.arranging)];
  }

  private workBody(work: Work): HTMLElement {
    const { watch } = this;
    if (watch) {
      return h(
        'div',
        { class: 'work watch' },
        watch.mirror,
        h('p', { class: 'work-text' }, t.watched(0)),
        h('div', { class: 'row' }, button(t.done, { icon: 'check', class: 'primary', onclick: () => watch.stop() }), button(t.cancel, { onclick: () => work.controller.abort() })),
      );
    }
    const node = h('div', { class: 'work', role: 'status' }, h('p', { class: 'work-text' }, work.text), button(t.cancel, { onclick: () => work.controller.abort() }));
    node.style.setProperty('--progress', String(work.progress));
    return node;
  }

  private readyWords(doc: Doc): Node[] {
    const plan = planOf(doc);
    const open = openJoins(doc);
    const gaps = open.filter((k) => doc.joins[k].confidence === 'none').length;
    const checks = open.length - gaps;
    const next = (): void => this.showJoin(open[0]);
    const facts: Node[] = [];
    const nothingFits = !doc.turned && gaps > 0 && isApart(doc);
    if (doc.order.length === 1) facts.push(h('p', {}, t.addMore));
    else if (open.length === 0) {
      facts.push(h('p', { class: 'fact fact-good' }, icon('check'), isApart(doc) ? t.noOverlap : doc.joins.every((j) => j.confidence === 'exact') ? t.allCertain : t.allChecked));
    }
    if (checks > 0) facts.push(h('button', { type: 'button', class: 'fact fact-check', onclick: next }, icon('question'), h('span', {}, t.toCheck(checks))));
    if (nothingFits) {
      facts.push(
        h('p', { class: 'fact' }, icon('gap'), t.noOverlap),
        h('div', { class: 'row start' }, button(t.justJoin, { onclick: () => void this.joinAsTheyAre() }), button(t.beside, { onclick: () => void this.turn(true) })),
      );
    } else if (gaps > 0) facts.push(h('button', { type: 'button', class: 'fact fact-gap', onclick: () => this.showJoin(open.find((k) => doc.joins[k].confidence === 'none')!) }, icon('gap'), h('span', {}, t.missing(gaps))));
    // Whoever has captured a window does not know which pictures were taken of it, and does not miss any.
    const spare = doc.duplicates.filter((id) => !this.shots.get(id)?.landmark).length;
    if (spare > 0) facts.push(h('p', { class: 'hint' }, t.duplicates(spare)));
    if (isEvened(doc)) facts.push(h('p', { class: 'hint' }, words(doc.turned).evened, ' ', button(t.showSides, { class: 'link', onclick: () => void this.change((now) => ({ ...now, trim: { ...now.trim, left: 0, right: 0 } })) })));

    return [
      h('h1', { class: 'small' }, t.joined(doc.order.length)),
      h('p', { class: 'measure' }, plan.turned ? t.size(plan.height, plan.width) : t.size(plan.width, plan.height)),
      h('div', { class: 'facts' }, ...facts),
      this.mode === 'hide'
        ? this.hideTools(doc)
        : this.mode === 'cut'
          ? this.cutTools(doc)
          : h(
            'nav',
            { class: 'actions' },
            button(t.add, { icon: 'add', class: 'to-add', onclick: () => this.picker.click() }),
            canWatch() && button(t.captureMore, { icon: 'window', class: 'to-capture', onclick: () => void this.capture() }),
            button(t.order, { icon: 'order', onclick: () => openOrderDialog(this) }),
            button(t.cut, { icon: 'cut', class: 'to-cut', onclick: () => this.setMode('cut') }),
            button(t.hide, { icon: 'hide', class: 'to-hide', onclick: () => this.setMode('hide') }),
            button(t.save, { icon: 'save', class: 'primary', onclick: () => openSaveDialog(this) }),
          ),
      h(
        'div',
        { class: 'history' },
        button(t.undo, { icon: 'undo', quiet: true, class: 'round', disabled: !this.history.canUndo, onclick: () => void this.undo() }),
        button(t.redo, { icon: 'redo', quiet: true, class: 'round', disabled: !this.history.canRedo, onclick: () => void this.redo() }),
        button(t.restart, { icon: 'restart', class: 'link', onclick: () => this.restart() }),
      ),
    ];
  }

  private hideTools({ turned }: Doc): HTMLElement {
    const touch = matchMedia('(pointer: coarse)').matches;
    const styles = (['mosaic', 'solid'] as const).map((style) =>
      h('label', {}, h('input', { type: 'radio', name: 'cover-style', value: style, checked: this.style === style, onchange: () => (this.style = style) }), h('span', {}, t[style])),
    );
    return h(
      'div',
      { class: 'tools' },
      h('p', {}, touch ? words(turned).hideHint : t.hideHintMouse),
      button(t.hidePeople, { icon: 'people', onclick: () => void this.hidePeople() }),
      h('div', { class: 'row' }, h('fieldset', { class: 'choices choices-style' }, ...styles), button(t.done, { class: 'primary', icon: 'check', onclick: () => this.setMode('look') })),
    );
  }

  private cutTools(doc: Doc): HTMLElement {
    const { lines } = this;
    const t = words(doc.turned);
    /** The lines from top to bottom, wherever they have been moved in the meantime. */
    const sorted = (now: Doc): Edge[] => {
      const plan = planOf(now, true);
      return [...lines].sort((a, b) => locate(a, plan, now) - locate(b, plan, now));
    };
    const cutBars = { topBar: false, bottomBar: false };
    const choices =
      lines.length === 1
        ? [
            button(t.cutAbove, { onclick: () => this.cutAway((now, start) => [{ from: start, to: sorted(now)[0] }], { topBar: false }) }),
            button(t.cutBelow, { onclick: () => this.cutAway((now, _, end) => [{ from: sorted(now)[0], to: end }], { bottomBar: false }) }),
          ]
        : [
            button(t.cutOut, {
              onclick: () =>
                this.cutAway((now) => {
                  const [from, to] = sorted(now);
                  return [{ from, to }];
                }, {}),
            }),
            button(t.cutKeep, {
              onclick: () =>
                this.cutAway((now, start, end) => {
                  const [from, to] = sorted(now);
                  return [
                    { from: start, to: from },
                    { from: to, to: end },
                  ];
                }, cutBars),
            }),
          ];
    const { trim, uneven = { left: 0, right: 0 } } = doc;
    const sides = ['left', 'right'] as const;
    const trimmed = trim.cuts.length > 0 || sides.some((side) => trim[side] > 0 && trim[side] !== uneven[side]);
    const isUneven = sides.some((side) => trim[side] < uneven[side]);
    const evenOut = (): void => void this.change((now) => ({ ...now, trim: { ...now.trim, left: Math.max(now.trim.left, uneven.left), right: Math.max(now.trim.right, uneven.right) } }));
    const dropColumns = this.cutColumns(doc);
    const offer = dropColumns ? button(t.cutColumns, { onclick: dropColumns }) : isUneven ? button(t.evenOut, { onclick: evenOut }) : trimmed && button(t.uncut, { onclick: () => this.restoreCuts() });
    const clear = (): void => {
      this.lines = [];
      this.render();
    };
    return h(
      'div',
      { class: 'tools' },
      h('p', {}, [t.cutHint, t.cutOne, t.cutTwo][lines.length]),
      h(
        'div',
        { class: 'row' },
        ...(lines.length > 0
          ? [...choices, button(t.cancel, { icon: 'close', quiet: true, class: 'round', onclick: clear })]
          : [offer, button(t.done, { class: 'primary', icon: 'check', onclick: () => this.setMode('look') })]),
      ),
    );
  }
}

/** The band that this page wears while it watches a window, so that it knows itself in the picture. */
function stripes(): HTMLElement {
  const band = h('div', { class: 'stripes', 'aria-hidden': 'true' });
  let end = 0;
  const parts = STRIPES.map((tall, k) => {
    const start = end;
    end += tall * STRIPE;
    return `${k % 2 === 0 ? 'var(--line)' : 'var(--ground)'} ${start}px ${end}px`;
  });
  band.style.height = `${end}px`;
  band.style.background = `linear-gradient(${parts.join()})`;
  return band;
}
