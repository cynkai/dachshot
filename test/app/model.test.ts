import { describe, expect, it } from 'vitest';
import { type Doc, type HiddenItem, History, joinKey, offsetsFor, openJoins, planOf, scaledPlace } from '../../src/app/model.ts';
import { placesIn } from '../../src/app/preview.ts';
import type { Join } from '../../src/core/layout.ts';

const join = (upper: number, lower: number, confidence: Join['confidence'] = 'exact'): Join => ({ upper, lower, offset: 600, seam: 800, confidence, alternatives: [] });

function makeDoc(joins: Join[], more: Partial<Doc> = {}): Doc {
  const order = joins.length > 0 ? [joins[0].upper, ...joins.map((j) => j.lower)] : [1];
  return {
    ids: order,
    width: 400,
    rows: Object.fromEntries(order.map((id) => [id, 1000])),
    order,
    joins,
    bars: Object.fromEntries([1, 2, 3].map((id) => [id, { top: 100, bottom: 50, softTop: 0, softBottom: 0 }])),
    duplicates: [],
    hidden: [],
    approved: [],
    options: { topBar: true, bottomBar: true, marks: true },
    ...more,
  };
}

describe('openJoins', () => {
  it('lists every join that is neither certain nor approved', () => {
    const joins = [join(1, 2), join(2, 3, 'check'), join(3, 4, 'none'), join(4, 5, 'check')];
    expect(openJoins(makeDoc(joins))).toEqual([1, 2, 3]);
    expect(openJoins(makeDoc(joins, { approved: [joinKey(joins[1]), joinKey(joins[2])] }))).toEqual([3]);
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

describe('scaledPlace', () => {
  it('covers at least as much as before', () => {
    const { rect } = scaledPlace({ image: 1, rect: { x: 11, y: 21, w: 31, h: 13 } }, 0.5);
    expect(rect.x).toBeLessThanOrEqual(5.5);
    expect(rect.y).toBeLessThanOrEqual(10.5);
    expect(rect.x + rect.w).toBeGreaterThanOrEqual(21);
    expect(rect.y + rect.h).toBeGreaterThanOrEqual(17);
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
