/** Where a page is after it was scrolled. Lengths are in pixels of the page. */
export interface Place {
  y: number;
  /** How much of the page can be seen. */
  view: number;
  /** How far everything went up. A page can get shorter while it is scrolled, so that is not always what it says itself. */
  moved: number | null;
}

/** What a page is like when a screenshot can be taken. */
export interface Settled {
  /** Whether the page ends here. Only now is that known: some pages get longer when somebody comes near their end. */
  isLast: boolean;
  /** How much of the lower end of the screen is not a part of the page. For what scrolls inside of a page, that is not known. */
  below: number | null;
  /** How much of the page is above the lower end of the screen, from 0 to 1. */
  share: number;
  /** Pixels of the screenshot for one of the page. A page that was not made for phones is shown smaller there. */
  pixels: number;
}

/** What can be asked of a page while it is photographed. */
export interface Inside {
  move(y: number): Promise<Place>;
  settle(isFirst: boolean, isEnough: boolean): Settled;
  restore(): void;
}

/**
 * Runs inside of the page that is photographed. It goes there as text, so it cannot use anything from around it.
 * After `restore`, the page is as it was. Without a selector, it looks for what scrolls by itself.
 */
export function inside(selector: string | null, hide: string | null): Inside | null {
  const root = (document.scrollingElement ?? document.documentElement) as HTMLElement;

  const hidden = (e: Element): number => e.scrollHeight - e.clientHeight;
  const find = (): HTMLElement | null => {
    if (selector) return document.querySelector<HTMLElement>(selector);
    // Around an app that scrolls inside, the page itself may do it for a few pixels.
    const isShort = hidden(root) < innerHeight / 2;
    if (!isShort && getComputedStyle(root).overflowY !== 'hidden') return root;
    const size = (e: Element): number => e.clientWidth * e.clientHeight;
    const [largest] = [...document.querySelectorAll<HTMLElement>('*')]
      .filter((e) => e !== root && hidden(e) > Math.max(20, isShort ? hidden(root) : 0) && e.clientHeight > innerHeight * 0.25 && /auto|scroll/.test(getComputedStyle(e).overflowY))
      .sort((a, b) => size(b) - size(a));
    return largest && (hidden(root) <= 20 || size(largest) > (innerWidth * innerHeight) / 2) ? largest : root;
  };
  const page = find();
  if (!page) return null;
  const isRoot = page === root;
  const start = page.scrollTop;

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
  if (hide) {
    // What fits is gone, even if it only comes later.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${hide}{display:none!important}`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    undo.push(() => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((own) => own !== sheet);
    });
  }

  /** The part of the screen in which it scrolls. */
  const frame = (): { left: number; top: number; right: number; bottom: number } => (isRoot ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : page.getBoundingClientRect());
  const elements = (from: Document | ShadowRoot): HTMLElement[] => [...from.querySelectorAll<HTMLElement>('*')].flatMap((e) => (e.shadowRoot ? [e, ...elements(e.shadowRoot)] : [e]));

  /** What cannot be seen at the moment, and how it comes back. */
  const gone = new Map<Element, () => void>();
  /**
   * What goes along with somebody who scrolls is there only once: at its own place on the page, or on the first
   * screenshot. If it is at the bottom of the screen, it is on the last one.
   */
  const settle = (isFirst: boolean, isEnough: boolean): Settled => {
    const { left, right, top, bottom } = frame();
    const isEnd = page.scrollTop >= hidden(page) - 1;
    let below = 0;
    for (const e of elements(document)) {
      const { position, visibility } = getComputedStyle(e);
      if (position === 'sticky' && (isRoot || page.contains(e))) undo.push(change(e, { position: 'relative', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto' }));
      if (position !== 'fixed' || e.contains(page)) continue;
      const box = e.getBoundingClientRect();
      // What is beside the part that scrolls belongs to the page around it.
      if (box.width === 0 || box.height === 0 || Math.min(box.right, right) - Math.max(box.left, left) < 1 || Math.min(box.bottom, bottom) - Math.max(box.top, top) < 1) continue;
      const isBelow = box.top > (top + bottom) / 2;
      // A background belongs to everything in front of it.
      const isAll = box.width > innerWidth * 0.9 && box.height > innerHeight * 0.9;
      if (isAll && !gone.has(e) && !e.contains((e.getRootNode() as Document | ShadowRoot).elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2))) continue;
      const isWanted = isBelow ? isEnd || isEnough : isFirst;
      if (isWanted) {
        gone.get(e)?.();
        gone.delete(e);
        if (isBelow && visibility !== 'hidden') below = Math.max(below, innerHeight - box.top);
      } else if (!gone.has(e)) gone.set(e, change(e, { opacity: '0', 'pointer-events': 'none', 'transition-property': 'none', 'animation-name': 'none' }));
    }
    // Much only fades in when it is scrolled to.
    for (const animation of document.getAnimations()) {
      if (animation.timeline === document.timeline && animation.playState === 'running' && animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    }
    return { isLast: isEnd, below: isRoot ? below : null, share: Math.min(1, (page.scrollTop + page.clientHeight) / page.scrollHeight), pixels: devicePixelRatio * (visualViewport?.scale ?? 1) };
  };

  const drawn = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  /** Pictures that did not come although somebody has waited for them. */
  const missing = new Set<HTMLImageElement>();
  const isSeen = (e: Element): boolean => {
    const { top, bottom, width } = e.getBoundingClientRect();
    return width > 0 && bottom > 0 && top < innerHeight;
  };
  const said = (e: Element): string | null => (e.childElementCount < 20 ? e.textContent : null);
  /**
   * Scrolls, and waits until that is drawn, with all pictures that can be seen. What was in the lower half before
   * says how far it went. Long lists use their lines again for something else, so it has to say the same as before.
   */
  const move = async (y: number): Promise<Place> => {
    const { left, right, top, bottom } = frame();
    const marks: { mark: Element; text: string | null; y: number }[] = [];
    for (let across = 0.05; across < 1; across += 0.1) {
      for (let down = 0.5; down < 1; down += 0.04) {
        const mark = document.elementFromPoint(left + (right - left) * across, top + (bottom - top) * down);
        if (mark && mark !== page && page.contains(mark)) marks.push({ mark, text: said(mark), y: mark.getBoundingClientRect().top });
      }
    }
    const before = page.scrollTop;
    page.scrollTo({ top: y, behavior: 'instant' });
    await drawn();
    const late = [...document.images].filter((image) => !image.complete && !missing.has(image) && isSeen(image));
    for (const image of late) missing.add(image);
    await Promise.race([Promise.all(late.map((image) => image.decode().catch(() => {}))), new Promise((done) => setTimeout(done, 3000))]);
    await drawn();
    const went = marks.filter(({ mark, text }) => mark.isConnected && said(mark) === text).map(({ mark, y }) => y - mark.getBoundingClientRect().top);
    const share = (moved: number): number => went.filter((own) => Math.abs(own - moved) <= 1).length / marks.length;
    // Beside the page, there can be things that stay, or that go their own way.
    const own = page.scrollTop - before;
    const [other] = [...new Set(went.map((moved) => Math.round(moved * 4) / 4))].sort((a, b) => share(b) - share(a));
    const moved = share(own) >= 0.1 ? own : share(other) >= 0.5 && other !== 0 ? other : null;
    return { y: page.scrollTop, view: Math.min(page.clientHeight, innerHeight), moved };
  };

  const restore = (): void => {
    for (const back of [...gone.values(), ...undo.reverse()]) back();
    page.scrollTo({ top: start, behavior: 'instant' });
  };
  return { move, settle, restore };
}
