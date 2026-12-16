import { useCallback, useReducer } from 'react';

export interface HistorySnapshot<T> {
  present: T;
  past: T[];
  future: T[];
}

export type HistoryAction<T> =
  | { type: 'update'; updater: (present: T) => T }
  | { type: 'reset'; present: T }
  | { type: 'undo' }
  | { type: 'redo' };

/** 每次 update 记录上一份数据；reset 用于加载新输入并清空历史。 */
export function historyReducer<T>(
  state: HistorySnapshot<T>,
  action: HistoryAction<T>,
): HistorySnapshot<T> {
  switch (action.type) {
    case 'update': {
      const present = action.updater(state.present);
      if (Object.is(present, state.present)) return state;
      return { present, past: [...state.past, state.present], future: [] };
    }
    case 'reset': {
      if (Object.is(action.present, state.present)) {
        return { present: state.present, past: [], future: [] };
      }
      return { present: action.present, past: [], future: [] };
    }
    case 'undo': {
      const past = [...state.past];
      const present = past.pop();
      if (!present) return state;
      return { present, past, future: [state.present, ...state.future] };
    }
    case 'redo': {
      const [present, ...future] = state.future;
      if (!present) return state;
      return { present, past: [...state.past, state.present], future };
    }
  }
}

export function useHistory<T>(initial: T) {
  const [snapshot, dispatch] = useReducer(historyReducer<T>, {
    present: initial,
    past: [],
    future: [],
  });

  const update = useCallback((updater: (present: T) => T) => {
    dispatch({ type: 'update', updater });
  }, []);

  const reset = useCallback((present: T) => {
    dispatch({ type: 'reset', present });
  }, []);

  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  return {
    current: snapshot.present,
    canUndo: snapshot.past.length > 0,
    canRedo: snapshot.future.length > 0,
    update,
    reset,
    undo,
    redo,
  };
}
