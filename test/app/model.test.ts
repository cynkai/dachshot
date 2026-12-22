import { describe, expect, it } from 'vitest';
import { asTheyAre, directionOf, type Doc, evenSides, type HiddenItem, History, isEvened, isLaidLike, joinKey, movedItems, movedPlace, movedTrim, offsetsFor, openJoins, planOf, SHOW_ALL, trimWithout, withoutHalves } from '../../src/app/model.ts';
import { placesIn } from '../../src/app/preview.ts';
import type { Join } from '../../src/core/layout.ts';
import type { Found as Person } from '../../src/core/people.ts';
import { type Place, type Span, UNCUT } from '../../src/core/plan.ts';
import { NO_COLUMNS } from '../../src/core/sides.ts';

const join = (upper: number, lower: number, confidence: Join['confidence'] = 'exact'): Join => ({ upper, lower, offset: 600, seam: 800, confidence, alternatives: [], still: NO_COLUMNS });

const span = (left: number, width: number): Span => ({ left, width, top: 0, color: [255, 255, 255] });

function makeDoc(joins: Join[], more: Partial<Doc> = {}): Doc {
  const order = joins.length > 0 ? [joins[0].upper, ...joins.map((j) => j.lower)] : [1];
  return {
    ids: order,
    turned: false,
    chosen: false,
    plain: false,
    width: 400,
    rows: Object.fromEntries(order.map((id) => [id, 1000])),
    order,
    joins,
    bars: Object.fromEntries(order.map((id) => [id, { top: 100, bottom: 50, softTop: 0, softBottom: 0 }])),
    duplicates: [],
    hidden: [],
    approved: [],
    options: SHOW_ALL,
    trim: UNCUT,
    ...more,
  };
}

describe('openJoins', () => {
  it('lists every join that is neither certain nor approved', () => {
    const joins = [join(1, 2), join(2, 3, 'check'), join(3, 4, 'none'), join(4, 5, 'check')];
    expect(openJoins(makeDoc(joins))).toEqual([1, 2, 3]);
    expect(openJoins(makeDoc(joins, { approved: [joinKey(joins[1]), joinKey(joins[2])] }))).toEqual([3]);
  });

  it('does not ask about joins that were cut away', () => {
    const joins = [join(1, 2, 'check'), join(2, 3, 'check')];
    const trim = { ...UNCUT, cuts: [{ from: { image: 1, row: 700 }, to: { image: 2, row: 300 } }] };
    expect(openJoins(makeDoc(joins, { trim }))).toEqual([1]);
  });

  it('asks again once an approved join has moved', () => {
    const before = join(1, 2, 'check');
    expect(openJoins(makeDoc([{ ...before, offset: 612 }], { approved: [joinKey(before)] }))).toEqual([0]);
  });
});

describe('offsetsFor', () => {
  it('keeps what is known and looks up new neighbours', () => {
    const doc = makeDoc([join(1, 2), join(2, 3, 'none'), join(3, 4)]);
    expect(offsetsFor([1, 2, 3, 4], doc)).toEqual([600, null, 600]);
    expect(offsetsFor([1, 3, 4], doc)).toEqual(['auto', 600]);
    expect(offsetsFor([2, 1], doc)).toEqual(['auto']);
  });
});

describe('cuts', () => {
  const trim = { cuts: [{ from: { image: 1, row: 500 }, to: { image: 2, row: 300 } }], left: 20, right: 10 };

  it('stay where they are when a screenshot is taken out', () => {
    // Every screenshot starts 600 rows after the one before.
    const doc = makeDoc([join(1, 2), join(2, 3)], { trim });
    expect(trimWithout(2, doc).cuts).toEqual([{ from: { image: 1, row: 500 }, to: { image: 3, row: -300 } }]);
    expect(trimWithout(1, doc).cuts).toEqual([{ from: { image: 2, row: -100 }, to: { image: 2, row: 300 } }]);
    expect(trimWithout(3, doc).cuts).toEqual(trim.cuts);
  });

  it('grow and shrink with the screenshots', () => {
    const doc = makeDoc([join(1, 2)], { trim });
    expect(movedTrim(trim, doc, { ...doc, width: 200, rows: { 1: 500, 2: 500 } })).toEqual({ cuts: [{ from: { image: 1, row: 250 }, to: { image: 2, row: 150 } }], left: 10, right: 5 });
  });

  it('stay where they are when a picture comes in that reaches further to the side', () => {
    const doc = makeDoc([join(1, 2)], { trim });
    const next = { ...doc, width: 440, spans: { 1: span(30, 400), 2: span(30, 400), 3: span(0, 440) } };
    expect(movedTrim(trim, doc, next)).toMatchObject({ left: 50, right: 20 });
    // Where nothing was cut off, all of the new one is shown.
    expect(movedTrim(UNCUT, doc, next)).toEqual(UNCUT);
  });

  it('are counted in when something is hidden', () => {
    const plan = planOf(makeDoc([join(1, 2)], { trim }));
    expect(placesIn(plan, { x: 5, y: 100, w: 50, h: 20 })).toEqual([{ image: 1, rect: { x: 25, y: 100, w: 50, h: 20 } }]);
  });
});

describe('pictures that have nothing in common', () => {
  const apart = makeDoc([join(1, 2, 'none'), join(2, 3, 'none')]);

  it('are shown as a whole once somebody has said so', () => {
    // Until then, bars are left out, and something could be missing.
    expect(planOf(apart).breaks).toHaveLength(2);
    expect(openJoins(apart)).toEqual([0, 1]);
    const doc = asTheyAre({ ...apart, plain: true });
    const plan = planOf(doc);
    expect([plan.breaks, plan.height]).toEqual([[], 3000]);
    expect(plan.slices.map(({ image, from, to }) => [image, from, to])).toEqual([[1, 0, 1000], [2, 0, 1000], [3, 0, 1000]]);
    expect(openJoins(doc)).toEqual([]);
  });

  it('are no longer that when one fits after all', () => {
    const doc = makeDoc([join(1, 2, 'none'), join(2, 3)], { plain: true });
    expect(asTheyAre(doc)).toEqual({ ...doc, plain: false });
  });

  it('leave it open in which direction they belong', () => {
    expect(directionOf(makeDoc([]))).toBeNull();
    expect(directionOf(apart)).toBeNull();
    expect(directionOf({ ...apart, chosen: true })).toBe(false);
    expect(directionOf(makeDoc([join(1, 2, 'none'), join(2, 3)], { turned: true }))).toBe(true);
  });
});

describe('what is hidden', () => {
  it('is found again when the pictures are put side by side, and have another size then', () => {
    const place: Place = { image: 1, rect: { x: 40, y: 300, w: 100, h: 20 } };
    const item: HiddenItem = { origin: place, places: [place, { ...place, image: 2 }], style: 'mosaic', tone: [0, 0, 0], everywhere: true } as HiddenItem;
    // Both are 400 wide. Side by side, both are 1000 high, so the second one grows to twice its size.
    const below = { turned: false, width: 400, rows: { 1: 1000, 2: 500 } };
    const beside = { turned: true, width: 1000, rows: { 1: 400, 2: 800 } };
    const [moved] = movedItems([item], below, beside);
    expect(moved.origin.rect).toEqual({ x: 300, y: 40, w: 20, h: 100 });
    expect(moved.places[1].rect).toEqual({ x: 600, y: 80, w: 41, h: 201 });
    const [back] = movedItems([moved], beside, below);
    expect(back.origin.rect).toEqual(place.rect);
    // Never smaller than before.
    const { x, y, w, h } = back.places[1].rect;
    expect([x <= 40, y <= 300, x + w >= 140, y + h >= 320]).toEqual([true, true, true, true]);
  });

  it('covers at least as much as before', () => {
    const { rect } = movedPlace({ image: 1, rect: { x: 11, y: 21, w: 31, h: 13 } }, { turned: false, width: 400, rows: { 1: 1000 } }, { turned: false, width: 200, rows: { 1: 500 } });
    expect(rect.x).toBeLessThanOrEqual(5.5);
    expect(rect.y).toBeLessThanOrEqual(10.5);
    expect(rect.x + rect.w).toBeGreaterThanOrEqual(21);
    expect(rect.y + rect.h).toBeGreaterThanOrEqual(17);
  });

  it('moves along when a picture lies further to the side, to the pixel', () => {
    const place: Place = { image: 1, rect: { x: 40, y: 300, w: 100, h: 20 } };
    const before = { turned: false, width: 400, rows: { 1: 1000 } };
    const next = { turned: false, width: 440, rows: { 1: 1000 }, spans: { 1: span(25, 400) } };
    expect(movedPlace(place, before, next).rect).toEqual({ x: 65, y: 300, w: 100, h: 20 });
    expect(movedPlace(movedPlace(place, before, next), next, before)).toEqual(place);
    // One that has been taken out in the meantime has no place there.
    expect(movedPlace({ ...place, image: 9 }, before, next)).toEqual({ ...place, image: 9 });
  });
});

describe('pictures that were cut out by hand', () => {
  const uneven = { left: 12, right: 0 };
  const spans = { 1: span(0, 400), 2: span(12, 388) };

  it('show at the sides what all of them have, unless that would be a lot less', () => {
    const doc = makeDoc([join(1, 2)], { spans, uneven });
    const evened = { ...doc, trim: evenSides(doc, null) };
    expect(evened.trim).toEqual({ cuts: [], left: 12, right: 0 });
    expect([isEvened(evened), isEvened(doc)]).toEqual([true, false]);
    expect(evenSides({ ...doc, uneven: { left: 90, right: 8 } }, null)).toEqual({ cuts: [], left: 0, right: 8 });
    // Nobody has to be told about it where nothing is missing.
    expect(isEvened(makeDoc([join(1, 2)]))).toBe(false);
  });

  it('leave the sides alone once somebody has changed them', () => {
    const next = makeDoc([join(1, 2), join(2, 3)], { spans: { ...spans, 3: span(20, 380) }, uneven: { left: 20, right: 0 } });
    const before = makeDoc([join(1, 2)], { spans, uneven });
    // As long as nobody has, they follow what all pictures show.
    expect(evenSides(next, { ...before, trim: { ...UNCUT, left: 12 } }).left).toBe(20);
    expect(evenSides(next, before).left).toBe(0);
    expect(evenSides({ ...next, trim: { ...UNCUT, left: 70 } }, { ...before, trim: { ...UNCUT, left: 70 } }).left).toBe(70);
  });

  it('are recognised when the worker lays them out in another way', () => {
    const doc = makeDoc([join(1, 2)], { spans });
    expect(isLaidLike(doc, { ...doc, spans: { ...spans } })).toBe(true);
    expect(isLaidLike(doc, { ...doc, spans: undefined })).toBe(false);
    expect(isLaidLike(doc, { ...doc, rows: { 1: 1000, 2: 999 } })).toBe(false);
    const plain = makeDoc([join(1, 2)]);
    expect(isLaidLike(plain, { ...plain, spans: { 1: span(0, 400), 2: span(0, 400) } })).toBe(true);
  });
});

describe('withoutHalves', () => {
  it('counts nobody twice who is half below a bar', () => {
    const face = (image: number, y: number): Place => ({ image, rect: { x: 10, y, w: 40, h: 40 } });
    const person = (...faces: Place[]): Person => ({ faces, names: [], tone: [0, 0, 0], nameTone: [0, 0, 0] });
    // The second screenshot starts 600 rows below the first, and its bar is 100 rows high.
    const doc = makeDoc([join(1, 2)]);
    const [whole, half] = [person(face(1, 200), face(1, 682)), person(face(2, 80))];
    expect(withoutHalves([whole, half], doc)).toEqual([whole]);
    // Somebody at the very edge is on no other screenshot.
    const edge = person(face(1, 80));
    expect(withoutHalves([whole, edge], doc)).toEqual([whole, edge]);
  });
});

describe('placesIn', () => {
  it('splits an area that crosses a seam', () => {
    const plan = planOf(makeDoc([join(1, 2)]));
    // Image 1 is shown down to row 800, image 2 from its own row 200.
    expect(placesIn(plan, { x: 10, y: 780, w: 100, h: 50 })).toEqual([
      { image: 1, rect: { x: 10, y: 780, w: 100, h: 20 } },
      { image: 2, rect: { x: 10, y: 200, w: 100, h: 30 } },
    ]);
  });

  it('knows which screenshot a column comes from that does not scroll', () => {
    const still = { left: { width: 100, empty: 900, aboveBar: false }, right: null };
    const plan = planOf(makeDoc([{ ...join(1, 2), still }]));
    // Row 850 of the result is row 250 of the second screenshot, but its first 100 columns show the first one.
    expect(placesIn(plan, { x: 60, y: 850, w: 80, h: 40 })).toEqual([
      { image: 2, rect: { x: 100, y: 250, w: 40, h: 40 } },
      { image: 1, rect: { x: 60, y: 850, w: 40, h: 40 } },
    ]);
    expect(placesIn(plan, { x: 60, y: 1200, w: 30, h: 40 })).toEqual([]);
  });

  it('ignores the mark of a gap', () => {
    const plan = planOf(makeDoc([join(1, 2, 'none')]));
    const [mark] = plan.breaks;
    expect(placesIn(plan, { x: 0, y: mark.y + 1, w: 50, h: mark.height - 2 })).toEqual([]);
  });
});

describe('History', () => {
  const [a, b, c] = [1, 2, 3].map((id) => makeDoc([], { ids: [id] }));

  it('goes back and forth', () => {
    const history = new History();
    history.commit(a);
    expect(history.canUndo).toBe(false);
    history.commit(b);
    history.commit(null);
    history.undo();
    expect(history.current).toBe(b);
    history.undo();
    expect(history.current).toBe(a);
    history.redo();
    expect(history.current).toBe(b);
    history.commit(c);
    expect(history.canRedo).toBe(false);
  });

  it('rewrites the states that undo and redo lead to', () => {
    const item: HiddenItem = { group: 1, style: 'solid', tone: [0, 0, 0], places: [], origin: { image: 1, rect: { x: 0, y: 0, w: 1, h: 1 } }, everywhere: true };
    const history = new History();
    history.commit(makeDoc([], { hidden: [item] }));
    history.commit(makeDoc([], { hidden: [item], ids: [2] }));
    history.commit(makeDoc([], { hidden: [item], ids: [3] }));
    history.undo();
    history.rewrite((doc) => ({ ...doc, hidden: doc.hidden.map((i) => ({ ...i, places: [i.origin] })) }));
    const places = (): number => history.current!.hidden[0].places.length;
    expect(places()).toBe(1);
    history.undo();
    expect(places()).toBe(1);
    history.redo();
    history.redo();
    expect(places()).toBe(1);
  });
});
