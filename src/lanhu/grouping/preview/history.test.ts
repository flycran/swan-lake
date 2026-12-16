import { describe, expect, it } from 'vitest';
import { type HistorySnapshot, historyReducer } from './history';

type State = { value: number };
type Snapshot = HistorySnapshot<State>;

const state = (value: number, past: State[] = [], future: State[] = []): Snapshot => ({
  present: { value },
  past,
  future,
});

describe('historyReducer', () => {
  it('记录修改并清空 redo 栈', () => {
    const next = historyReducer(state(1, [{ value: 0 }], [{ value: 9 }]), {
      type: 'update',
      updater: (present) => ({ value: present.value + 1 }),
    });

    expect(next.present).toEqual({ value: 2 });
    expect(next.past).toEqual([{ value: 0 }, { value: 1 }]);
    expect(next.future).toEqual([]);
  });

  it('reset 清空 undo / redo', () => {
    const next = historyReducer(state(1, [{ value: 0 }], [{ value: 2 }]), {
      type: 'reset',
      present: { value: 3 },
    });

    expect(next.present).toEqual({ value: 3 });
    expect(next.past).toEqual([]);
    expect(next.future).toEqual([]);
  });

  it('undo / redo 在两个栈之间移动状态', () => {
    const updated = historyReducer(state(1), {
      type: 'update',
      updater: () => ({ value: 2 }),
    });
    const undone = historyReducer(updated, { type: 'undo' });

    expect(undone.present).toEqual({ value: 1 });
    expect(undone.future).toEqual([{ value: 2 }]);

    const redone = historyReducer(undone, { type: 'redo' });
    expect(redone.present).toEqual({ value: 2 });
    expect(redone.past).toEqual([{ value: 1 }]);
    expect(redone.future).toEqual([]);
  });

  it('空栈时不改变状态', () => {
    expect(historyReducer(state(1), { type: 'undo' })).toEqual(state(1));
    expect(historyReducer(state(1), { type: 'redo' })).toEqual(state(1));
  });
});
