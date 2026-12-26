/** Where a page is. Lengths are in pixels of the page. */
export interface Place {
  /** How far it is scrolled. */
  y: number;
  /** How far it can be scrolled, as far as that is known by now. */
  end: number;
  /** How far it goes on for another screenshot, so that both show some of the same. */
  step: number;
}

/** Where a page is after it was scrolled. */
export interface Step extends Place {
  /** Where it was before that. */
  from: number;
  /** How far everything went up. A page can get shorter while it is scrolled, so that is not always what it says itself. */
  moved: number | null;
}

/** What a page is like when a screenshot can be taken. */
export interface Settled {
  /** Whether the page ends here. Only now is that known: some pages get longer when somebody comes near their end. */
  isLast: boolean;
  /** How much of the lower end of the screen is not a part of the page. */
  below: number;
  /** How much of the page is above the lower end of the screen, from 0 to 1. */
  share: number;
  /** Pixels of the screenshot for one of the page. A page that was not made for phones is shown smaller there. */
  pixels: number;
}

/** What can be asked of a page while it is photographed. */
export interface Inside {
  where(): Place;
  move(y: number): Promise<Step>;
  /** Scrolls to where the next screenshot is taken. */
  goOn(): Promise<Step>;
  /** Waits once more for pictures that somebody has waited for in vain. */
  hope(): void;
  settle(isFirst: boolean, isEnough: boolean): Promise<Settled>;
  /** Whether what scrolls is still the same. An app may only be there after a while. */
  isCurrent(): boolean;
  /** Makes sure that the page can be scrolled if something in front of it keeps everybody from doing that. Says whether it has changed. */
  open(): Promise<boolean>;
  /** The address of a page from another site that takes up most of this one, if nothing else scrolls. Nobody can scroll that from here. */
  elsewhere(): string | null;
  restore(): void;
}

/**
 * The `Map` and the `Set` of the browser. Many an older page has replaced one of them with something of its own that can do
 * other things. Then, only an empty frame still has it. Runs inside of the page as well.
 */
export function builtIn(): [MapConstructor, SetConstructor] {
  const isOriginal = (tool: unknown): boolean => typeof tool === 'function' && Function.prototype.toString.call(tool).includes('[native code]');
  if (isOriginal(Map) && isOriginal(Set)) return [Map, Set];
  const frame = document.documentElement.appendChild(document.createElement('iframe'));
  const { Map: map, Set: set } = frame.contentWindow as unknown as typeof globalThis;
  frame.remove();
  return [map, set];
}

/**
 * Runs inside of the page that is photographed. It goes there as text, so it cannot use anything from around it.
 * After `restore`, the page is as it was. Without a selector, it looks for what scrolls by itself.
 */
export function inside(selector: string | null, hide: string | null): Inside | null {
  const rootOf = (from: Document): HTMLElement => (from.scrollingElement ?? from.documentElement) as HTMLElement;
  const root = rootOf(document);

  /** The document inside of an element: its own one, or that of a frame. Nobody gets to look into a frame from another site. */
  const within = (e: Element): ShadowRoot | Document | null => {
    const { contentDocument } = e as HTMLIFrameElement;
    return e.shadowRoot ?? (contentDocument?.defaultView ? contentDocument : null);
  };
  const elements = (from: Document | ShadowRoot): HTMLElement[] =>
    [...from.querySelectorAll<HTMLElement>('*')].flatMap((e) => {
      const inner = within(e);
      return inner ? [e, ...elements(inner)] : [e];
    });
  const frameOf = (e: Element): HTMLIFrameElement | null => (e.ownerDocument.defaultView!.frameElement as HTMLIFrameElement | null) ?? null;
  /** What is around an element. That goes on outside of the document that it is in. */
  const around = (e: Element): Element | null => e.parentElement ?? (e.getRootNode() as ShadowRoot).host ?? frameOf(e);
  const holds = (outer: Element, e: Element | null): boolean => {
    while (e && e !== outer) e = around(e);
    return e !== null;
  };

  interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }
  /** Where the content of an element can be seen, in the window that it is in. Its borders and scroll bars are not a part of that. */
  const areaOf = (e: Element): Box => {
    const { innerWidth, innerHeight } = e.ownerDocument.defaultView!;
    if (e === rootOf(e.ownerDocument)) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const [left, top] = [e.getBoundingClientRect().left + e.clientLeft, e.getBoundingClientRect().top + e.clientTop];
    return { left, top, right: left + e.clientWidth, bottom: top + e.clientHeight };
  };
  /** Where that is on the screen. In a frame, everything is counted from where the frame begins. */
  const onScreen = (e: Element, { left, top, right, bottom }: Box): Box => {
    const frame = frameOf(e);
    if (!frame) return { left, top, right, bottom };
    const [x, y] = [frame.getBoundingClientRect().left + frame.clientLeft, frame.getBoundingClientRect().top + frame.clientTop];
    return onScreen(frame, { left: left + x, top: top + y, right: right + x, bottom: bottom + y });
  };
  const isShown = (e: Element): boolean => {
    const frame = frameOf(e);
    // Something may be about to fade in. But if nobody can click on it either, it is hidden.
    const isClear = e.checkVisibility({ checkOpacity: true }) || getComputedStyle(e).pointerEvents !== 'none';
    return isClear && e.checkVisibility({ checkVisibilityCSS: true }) && (!frame || isShown(frame));
  };
  /** How much of the screen an element takes up: across, and down. Menus often wait beside it, or without being seen, until somebody opens them. */
  const extent = (e: Element): [number, number] => {
    const { left, top, right, bottom } = onScreen(e, areaOf(e));
    return isShown(e) ? [Math.max(0, Math.min(right, innerWidth) - Math.max(left, 0)), Math.max(0, Math.min(bottom, innerHeight) - Math.max(top, 0))] : [0, 0];
  };
  const size = (e: Element): number => extent(e)[0] * extent(e)[1];

  const hidden = (e: Element): number => e.scrollHeight - e.clientHeight;
  const canScroll = (e: Element): boolean => {
    const { overflowY } = getComputedStyle(e);
    return e === rootOf(e.ownerDocument) ? overflowY !== 'hidden' && frameOf(e)?.scrolling !== 'no' : /auto|scroll/.test(overflowY);
  };
  /**
   * Whether the page goes on below, although nobody can scroll there. That is so while it shows something in front of
   * itself, such as a question about cookies.
   */
  const isLocked = (): boolean => {
    const all = [root, document.body ?? root];
    return !all.some((e) => hidden(e) > 20 && canScroll(e)) && Math.max(...all.map((e) => e.scrollHeight)) > innerHeight * 1.5;
  };
  const isInFront = (e: Element | null): boolean => e !== null && (getComputedStyle(e).position === 'fixed' || isInFront(around(e)));
  const find = (): HTMLElement | null => {
    if (selector) {
      const found = elements(document).find((e) => e.matches(selector)) ?? null;
      const frame = found && (found as HTMLIFrameElement).contentDocument;
      return frame ? rootOf(frame) : found;
    }
    // Around an app that scrolls inside, the page itself may do it for a few pixels.
    const isShort = hidden(root) < innerHeight / 2;
    if (!isShort && canScroll(root)) return root;
    const isHeld = isLocked();
    // Beside a page that is short, there may be a long menu. That is not what somebody wants to see all of.
    const isWide = (e: Element): boolean => extent(e)[0] > innerWidth * 0.25 && extent(e)[1] > innerHeight * 0.25;
    const [largest] = elements(document)
      .filter((e) => e !== root && hidden(e) > Math.max(20, isShort ? hidden(root) : 0) && canScroll(e) && isWide(e) && !(isHeld && isInFront(e)))
      .sort((a, b) => size(b) - size(a));
    return largest && ((hidden(root) <= 20 && !isHeld) || size(largest) > (innerWidth * innerHeight) / 2) ? largest : root;
  };
  const page = find();
  if (!page) return null;
  const home = page.ownerDocument;
  const start = page.scrollTop;
  // Some chats begin at their end, and count backwards from there. Everything else has nothing above 0.
  page.scrollTo({ top: -hidden(page), behavior: 'instant' });
  const isBackwards = page.scrollTop < 0;
  /** How far down it is. */
  const depth = (): number => page.scrollTop + (isBackwards ? hidden(page) : 0);
  const where = (): Place => ({ y: depth(), end: hidden(page), step: Math.min(page.clientHeight, extent(page)[1] || innerHeight) * 0.7 });
  /** The document that the page is in, and those around it. */
  const documents = [home];
  for (let frame = frameOf(page); frame; frame = frameOf(frame)) documents.push(frame.ownerDocument);

  const pause = (time: number): Promise<void> => new Promise((done) => setTimeout(done, time));
  const drawn = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

  /** Everything that puts something back. */
  const undo: (() => void)[] = [];
  const change = (e: HTMLElement, styles: Record<string, string>): (() => void) => {
    const before = Object.keys(styles).map((name) => [name, e.style.getPropertyValue(name), e.style.getPropertyPriority(name)]);
    const isBare = !e.hasAttribute('style');
    for (const [name, value] of Object.entries(styles)) e.style.setProperty(name, value, 'important');
    return () => {
      for (const [name, value, priority] of before) e.style.setProperty(name, value, priority);
      if (isBare && !e.getAttribute('style')) e.removeAttribute('style');
    };
  };
  undo.push(change(page, { 'scroll-snap-type': 'none' }));
  /** All documents that somebody can look into. */
  const everywhere = (all = elements(document)): (Document | ShadowRoot)[] => [document, ...all.flatMap((e) => within(e) ?? [])];
  const addRule = (from: Document | ShadowRoot, rule: string): void => {
    const sheet = new ((from.ownerDocument ?? from).defaultView as typeof window).CSSStyleSheet();
    sheet.replaceSync(rule);
    from.adoptedStyleSheets = [...from.adoptedStyleSheets, sheet];
    undo.push(() => {
      from.adoptedStyleSheets = from.adoptedStyleSheets.filter((own) => own !== sheet);
    });
  };
  // For `insist`. A picture looks the same with it.
  for (const from of everywhere()) addRule(from, ':where(img[decoding=sync]){object-view-box:inset(0)}');
  // Where somebody can write, a line blinks.
  for (const from of everywhere()) addRule(from, '*{caret-color:transparent!important}');
  // What fits is gone, even if it only comes later.
  if (hide) for (const from of everywhere()) addRule(from, `${hide}{display:none!important}`);

  /** Whether there is something to see of an element itself, and not only of what is in it. */
  const isPainted = (e: Element): boolean => {
    const { backgroundColor, backgroundImage, visibility } = getComputedStyle(e);
    const hasText = [...e.childNodes].some(({ nodeType, nodeValue }) => nodeType === Node.TEXT_NODE && nodeValue!.trim() !== '');
    const isPicture = /^(img|svg|canvas|video|iframe|object|embed)$/i.test(e.tagName);
    return visibility !== 'hidden' && (hasText || isPicture || backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor));
  };
  const partsOf = (e: Element): Box[] => {
    if (!e.checkVisibility()) return [];
    const box = e.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && isPainted(e)) return [box];
    return [...(e.shadowRoot?.children ?? []), ...e.children].filter((inner) => getComputedStyle(inner).position !== 'fixed').flatMap(partsOf);
  };
  /** What all of them are in. */
  const unite = (boxes: Box[]): Box | null => {
    const all = (side: keyof Box): number[] => boxes.map((box) => box[side]);
    return boxes.length > 0 ? { left: Math.min(...all('left')), top: Math.min(...all('top')), right: Math.max(...all('right')), bottom: Math.max(...all('bottom')) } : null;
  };
  /** Whether something lies over all of the part that scrolls, or almost all of it. */
  const covers = (e: Element, own: Box): boolean => {
    const [box, area] = [onScreen(e, own), onScreen(page, areaOf(page))];
    const share = (from: 'left' | 'top', to: 'right' | 'bottom'): number => (Math.min(box[to], area[to]) - Math.max(box[from], area[from])) / (area[to] - area[from]);
    return share('left', 'right') > 0.9 && share('top', 'bottom') > 0.9;
  };
  /**
   * Where something stays on the screen. Often that is in an empty element that something hangs out of, or in one that
   * lies over everything only to show something in a corner. Then what is in there counts.
   */
  const boxOf = (e: Element): Box | null => {
    const own = e.getBoundingClientRect();
    if (own.width > 0 && own.height > 0 && !covers(e, own)) return own;
    return unite(partsOf(e));
  };

  /** Some components let nobody look into them. Where something hangs out of one can only be tried, wherever such things usually are. */
  const spots = new Map<Element, Box>();
  const tryOut = (closed: Element[]): [Element, Box][] => {
    const found = new Map<Element, Box[]>(closed.map((e) => [e, []]));
    for (const y of closed.length > 0 ? [20, 60, innerHeight / 2, innerHeight - 100, innerHeight - 60, innerHeight - 20] : []) {
      for (let x = 20; x < innerWidth; x += 40) found.get(document.elementFromPoint(x, y)!)?.push({ left: x, top: y, right: x + 1, bottom: y + 1 });
    }
    return closed.flatMap((e): [Element, Box][] => {
      // What is hidden cannot be found, but is still where it was.
      const box = unite(found.get(e)!) ?? (gone.has(e) ? spots.get(e) : null);
      if (!box) return [];
      while (document.elementFromPoint((box.left + box.right) / 2, box.top) === e) box.top -= 8;
      spots.set(e, box);
      return [[e, box]];
    });
  };

  /** Everything that the page is in. */
  const outer = (e: Element | null, found = new Set<Element>()): Set<Element> => {
    if (!e || found.has(e)) return found;
    found.add(e);
    outer(e.assignedSlot, found);
    return outer(around(e), found);
  };
  /**
   * What cannot be seen at the moment. A page may be fading it in or out by its own styles right now. A rule of a style
   * sheet is stronger than that. But some advertisements insist on being seen, and then only their own styles help.
   */
  const gone = new Set<Element>();
  const insisting = new Map<Element, () => void>();
  const GONE = 'data-dachshot-gone';
  const ready = new Set<Node>();
  const toggle = (e: Element, isGone: boolean): void => {
    const from = e.getRootNode() as Document | ShadowRoot;
    if (!ready.has(from)) addRule(from, `[${GONE}]:not(#a#b#c){opacity:0!important;pointer-events:none!important;transition-property:none!important;animation-name:none!important}`);
    ready.add(from);
    e.toggleAttribute(GONE, isGone);
    gone[isGone ? 'add' : 'delete'](e);
    if (!isGone) insisting.get(e)?.();
    if (!isGone) insisting.delete(e);
    else if (!insisting.has(e) && getComputedStyle(e).opacity !== '0') insisting.set(e, change(e as HTMLElement, { opacity: '0', 'pointer-events': 'none' }));
  };
  /**
   * Whatever moves by itself is shown as it is after so many milliseconds, so that a page always looks the same. By then, much
   * that turns or blinks is where it has begun, and of pictures that take turns, there is the first one.
   */
  const MOMENT = 2000;
  const hold = (animation: Animation): void => {
    // Much only fades in when it is scrolled to.
    if (animation.effect?.getComputedTiming().endTime !== Infinity) return animation.finish();
    const { currentTime } = animation;
    animation.pause();
    animation.currentTime = MOMENT;
    undo.push(() => {
      animation.play();
      animation.currentTime = currentTime;
    });
  };
  const drawings = new Set<Element>();
  /** The same for videos, and for what moves in a drawing. */
  const freeze = async (e: HTMLElement): Promise<void> => {
    if (e.localName === 'svg' && !drawings.has(e) && e.querySelector('animate,animateTransform,animateMotion,set')) {
      const drawing = e as unknown as SVGSVGElement;
      const time = drawing.getCurrentTime();
      drawings.add(e);
      drawing.pauseAnimations();
      drawing.setCurrentTime(MOMENT / 1000);
      undo.push(() => {
        drawing.setCurrentTime(time);
        drawing.unpauseAnimations();
      });
    }
    if (e.localName !== 'video') return;
    const video = e as HTMLVideoElement;
    const { paused, ended, playbackRate, currentTime, duration, buffered } = video;
    if (paused || ended || playbackRate === 0) return;
    // If it was stopped, many a player would show that. This way, it plays, but does not get any further.
    video.playbackRate = 0;
    undo.push(() => {
      video.playbackRate = playbackRate;
      video.currentTime = currentTime;
    });
    const moment = Math.min(MOMENT / 1000, duration / 2);
    if (!Array.from({ length: buffered.length }, (_, k) => k).some((k) => buffered.start(k) <= moment && moment <= buffered.end(k))) return;
    video.currentTime = moment;
    await Promise.race([new Promise((done) => video.addEventListener('seeked', done, { once: true })), pause(1000)]);
    await drawn();
  };
  /**
   * What stays on the screen while somebody scrolls is there only once: at its own place on the page, or on the first
   * screenshot. If it is in the lower half of the screen, it is on the last one. That also goes for a menu beside an app.
   */
  const settle = async (isFirst: boolean, isEnough: boolean): Promise<Settled> => {
    const { top, bottom } = onScreen(page, areaOf(page));
    const isEnd = depth() >= hidden(page) - 1;
    const path = outer(page);
    const beside = new Set([...path].flatMap((e) => [...(e.parentElement ?? (e.getRootNode() as Document | ShadowRoot)).children]));
    let below = Math.max(0, innerHeight - bottom);
    const all = elements(document);
    const place = (e: Element, own: Box): void => {
      const box = onScreen(e, own);
      // Above or below the part that scrolls, it is not in the way. Outside of the window, nobody sees it.
      if (Math.min(box.bottom, bottom) - Math.max(box.top, top) < 1 || box.right < 1 || box.left > innerWidth - 1) return;
      const isBelow = box.top > (top + bottom) / 2;
      // A background belongs to everything in front of it.
      if (covers(e, own) && !gone.has(e) && !e.contains((e.getRootNode() as Document | ShadowRoot).elementFromPoint((own.left + own.right) / 2, (own.top + own.bottom) / 2))) return;
      const isWanted = isBelow ? isEnd || isEnough : isFirst;
      toggle(e, !isWanted);
      if (isWanted && isBelow && getComputedStyle(e).visibility !== 'hidden') below = Math.max(below, innerHeight - box.top);
    };
    const closed: Element[] = [];
    for (const e of all) {
      // What stays in a frame further down on the page goes along with that frame.
      if (!documents.includes(e.ownerDocument)) continue;
      const { position } = getComputedStyle(e);
      if (position === 'sticky' && holds(page, e)) undo.push(change(e, { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto' }));
      if ((position !== 'fixed' && !beside.has(e)) || path.has(e)) continue;
      const own = boxOf(e);
      if (own) place(e, own);
      else if (position === 'fixed' && e.childElementCount === 0 && e.checkVisibility() && !(isFirst && isEnough)) closed.push(e);
    }
    for (const [e, box] of tryOut(closed)) place(e, box);
    // A document does not know what moves in those inside of it.
    for (const from of everywhere(all)) {
      const { timeline } = from.ownerDocument ?? (from as Document);
      for (const animation of from.getAnimations()) if (animation.timeline === timeline && animation.playState === 'running') hold(animation);
    }
    await Promise.all(all.map(freeze));
    return { isLast: isEnd, below, share: Math.min(1, (depth() + page.clientHeight) / page.scrollHeight), pixels: devicePixelRatio * (visualViewport?.scale ?? 1) };
  };

  /** Pictures that did not come although somebody has waited for them. */
  const missing = new Set<HTMLImageElement>();
  /** Milliseconds until another picture has to come in, and until all of them have to be there. Whoever has waited in vain waits less the next time. */
  let [patience, longest] = [3000, 12_000];
  /** How long somebody has waited for pictures on the whole page. */
  let waited = 0;
  const hope = (): void => {
    if (waited > 60_000) return;
    missing.clear();
    [patience, longest] = [3000, 12_000];
  };
  const isSeen = (e: Element): boolean => {
    const { left, right, top, bottom } = onScreen(e, e.getBoundingClientRect());
    // What waits beside the screen, as in a row of pictures that somebody can push along, never comes.
    return right > Math.max(left, 0) && left < innerWidth && bottom > 0 && top < innerHeight;
  };
  /** Waits for all pictures that can be seen. On a slow connection, that goes on for as long as they come in. */
  const arrive = async (all: HTMLImageElement[]): Promise<void> => {
    // Some have come after all. So it is right to wait.
    if ([...missing].some((image) => image.complete)) hope();
    const open = all.filter((image) => !image.complete);
    const late = open.filter((image) => !missing.has(image) && isSeen(image));
    const start = performance.now();
    let [last, count] = [start, open.length];
    while (late.some((image) => !image.complete)) {
      const [now, left] = [performance.now(), open.filter((image) => !image.complete).length];
      // Another one has come in, wherever it is. Or the size of one is known, and so the rest of it is on its way.
      if (left < count || late.some((image) => !image.complete && image.naturalWidth > 0)) last = now;
      count = left;
      const isInVain = now - last > patience;
      if (isInVain || now - start > longest) {
        for (const image of late) missing.add(image);
        if (isInVain) patience /= 2;
        else longest /= 2;
        break;
      }
      await pause(20);
    }
    waited += performance.now() - start;
  };
  /**
   * Many pages allow the browser to show everything else before their pictures, and nobody knows when those follow.
   * Here, it has to wait for them. Chrome only notices that if something else about a picture changes, too.
   */
  const insist = (image: HTMLImageElement): void => {
    if (image.decoding !== 'async') return;
    image.decoding = 'sync';
    undo.push(() => {
      image.decoding = 'async';
    });
  };
  /** Everything at one place, from the front to the back. */
  const stack = (x: number, y: number, from: Document | ShadowRoot = home): Element[] =>
    from.elementsFromPoint(x, y).flatMap((e) => {
      // Some browsers also name what is around the document.
      if (e.getRootNode() !== from) return [];
      const inner = e.shadowRoot ? stack(x, y, e.shadowRoot) : [];
      return inner.length > 0 ? inner : [e];
    });
  const said = (e: Element): string | null => (e.childElementCount < 20 ? e.textContent : null);
  /**
   * Scrolls, and waits until that is drawn, with all pictures that can be seen. What was in the lower half before
   * says how far it went. Long lists use their lines again for something else, so it has to say the same as before.
   */
  const move = async (y: number): Promise<Step> => {
    const { left, right, top, bottom } = areaOf(page);
    /** Whether something stays where it is. Then it may cover the page, even if nobody can see it at the moment. */
    const known = new Map<Element, boolean>([[page, false]]);
    const stays = (e: Element): boolean => {
      if (!known.has(e)) known.set(e, getComputedStyle(e).position === 'fixed' || stays(around(e)!));
      return known.get(e)!;
    };
    const marks: { mark: Element; text: string | null; y: number }[] = [];
    for (let across = 0.05; across < 1; across += 0.1) {
      for (let down = 0.5; down < 1; down += 0.04) {
        const mark = stack(left + (right - left) * across, top + (bottom - top) * down).find((e) => e !== page && holds(page, e) && !stays(e));
        if (mark) marks.push({ mark, text: said(mark), y: mark.getBoundingClientRect().top });
      }
    }
    const from = depth();
    page.scrollTo({ top: isBackwards ? y - hidden(page) : y, behavior: 'instant' });
    await drawn();
    const pictures = elements(document).filter((e) => e.localName === 'img') as HTMLImageElement[];
    pictures.forEach(insist);
    await arrive(pictures);
    await drawn();
    const went = marks.filter(({ mark, text }) => mark.isConnected && said(mark) === text).map(({ mark, y }) => y - mark.getBoundingClientRect().top);
    const share = (moved: number): number => went.filter((own) => Math.abs(own - moved) <= 1).length / marks.length;
    // Beside the page, there can be things that stay, or that go their own way.
    const own = depth() - from;
    const [other] = [...new Set(went.map((moved) => Math.round(moved * 4) / 4))].sort((a, b) => share(b) - share(a));
    const moved = marks.length === 0 || share(own) >= 0.1 ? own : share(other) >= 0.5 && other !== 0 ? other : null;
    return { ...where(), from, moved };
  };
  const goOn = (): Promise<Step> => {
    const { y, end, step } = where();
    // If almost nothing would be left for a screenshot of its own, it goes on to the end.
    return move(end - y <= step * 1.1 ? end : y + step);
  };

  const isCurrent = (): boolean => find() === page;

  let hasWaited = false;
  const open = async (): Promise<boolean> => {
    // Often, a script can still scroll it, although nobody else can.
    const isStuck = (): boolean => page === root && hidden(root) <= 20 && isLocked();
    if (hasWaited || !isStuck()) return false;
    // Many pages open up by themselves after a moment. All others wait for an answer that nobody gives here, so what holds them is taken away.
    for (const end = performance.now() + 4000; isStuck() && performance.now() < end; ) await pause(100);
    hasWaited = isStuck();
    if (hasWaited) for (const e of [root, document.body]) undo.push(change(e, { overflow: 'visible', ...(getComputedStyle(e).position === 'fixed' && { position: 'relative', inset: 'auto' }) }));
    return true;
  };

  const elsewhere = (): string | null => {
    const frame = elements(document).find((e) => /^i?frame$/i.test(e.tagName) && !within(e) && size(e) > (innerWidth * innerHeight) / 2) as HTMLIFrameElement | undefined;
    return frame && hidden(page) <= 20 && /^http/.test(frame.src) ? frame.src : null;
  };

  const restore = (): void => {
    for (const e of [...gone]) toggle(e, false);
    for (const back of undo.reverse()) back();
    page.scrollTo({ top: start, behavior: 'instant' });
  };
  return { where, move, goOn, hope, settle, isCurrent, open, elsewhere, restore };
}
