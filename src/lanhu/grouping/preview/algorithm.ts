/**
 * 当前分组算法的唯一接入点。
 *
 * 平台契约是 `ImageSummary[] -> ImageSummary[][]`，即每组就是一个画板数组，不带行列信息。
 * 换算法时，只需让这个函数返回新的 `ImageSummary[][]`。
 */
import { groupItemsByGrid } from '../group';
import type { GroupAlgorithm } from './model';

export const runGroupAlgorithm: GroupAlgorithm = (items) => {
  return groupItemsByGrid(items, { eps: 5 }).map((group) => group.items);
};
