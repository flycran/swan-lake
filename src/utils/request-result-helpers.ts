// request-result-helpers.ts
import type { Envelope } from '../api';
import type { RequestResult } from '../api/client';
import { ToolError } from '../tool-result';

/**
 * 限定：ThrowOnError = false，TResponseStyle = 'fields'
 * 这个类型才一定包含 error 字段
 */
type AwaitedFieldsNoThrow<TData, TError> = Awaited<RequestResult<TData, TError, false, 'fields'>>;

/** fields 模式非抛错 - 成功分支 */
export type SuccessFieldsResult<TData, TError = unknown> = Extract<
  AwaitedFieldsNoThrow<TData, TError>,
  { error: undefined }
>;

/** fields 模式非抛错 - 失败分支：data 为 undefined */
export type FailureFieldsResult<TData, TError = unknown> = Extract<
  AwaitedFieldsNoThrow<TData, TError>,
  { data: undefined }
>;

/**
 * 类型守卫：判断是否为 成功结果
 */
export function isSuccessResult<TData, TError>(
  res: unknown,
): res is SuccessFieldsResult<TData, TError> {
  return typeof res === 'object' && res !== null && 'error' in res && res.error === undefined;
}

/**
 * 类型守卫：判断是否为 失败结果
 */
export function isFailureResult<TData, TError>(
  res: unknown,
): res is FailureFieldsResult<TData, TError> {
  return typeof res === 'object' && res !== null && 'error' in res && res.error !== undefined;
}

/**
 * 类型守卫：业务封套 code 为成功码 '00000' 且 data 负载存在。
 * 窄化后 res.data 为完整封套，res.data.data 可直接访问，无需非空断言。
 */
export function isBusinessSuccess<TBody extends { code?: unknown; data?: unknown }>(res: {
  data?: TBody | undefined;
}): res is { data: TBody & { code: '00000'; data: NonNullable<TBody['data']> } } {
  const body = res.data;
  return body !== undefined && body.code === '00000' && body.data !== undefined;
}

/** 把 api 层的传输/业务失败塌缩为抛出，成功时直接返回响应 */
export function unwrap<T extends Envelope = Envelope>(
  res: (
    | {
        data: undefined;
        error: unknown;
      }
    | {
        data: T;
        error: undefined;
      }
  ) & {
    request?: Request;
    response?: Response;
  },
) {
  if (isFailureResult(res)) {
    throw new ToolError(`接口请求失败：${String(res.error)}`);
  }
  if (!isBusinessSuccess(res)) {
    throw new ToolError(res.data.msg ?? '接口返回业务失败');
  }
  return res.data.data;
}
