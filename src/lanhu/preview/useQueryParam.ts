/**
 * 单个 URL query 参数与组件状态的双向同步。
 *
 * 只负责读写一个参数；默认值、参数组合和业务规则都由调用方处理。
 */
import { useCallback, useEffect, useState } from 'react';

export type QueryParamType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'number[]'
  | 'string[]'
  | 'boolean[]';

export type QueryParamValue<T extends QueryParamType> = T extends 'number'
  ? number
  : T extends 'boolean'
    ? boolean
    : T extends 'number[]'
      ? number[]
      : T extends 'string[]'
        ? string[]
        : T extends 'boolean[]'
          ? boolean[]
          : string;

export function useQueryParam<T extends QueryParamType = 'string'>(
  name: string,
  type?: T,
): [QueryParamValue<T> | undefined, (value: QueryParamValue<T> | undefined) => void] {
  const kind = (type ?? 'string') as T;
  const [value, setValue] = useState<QueryParamValue<T> | undefined>(() =>
    readQueryParam(name, kind, new URL(location.href).searchParams),
  );

  useEffect(() => {
    const url = new URL(location.href);
    writeQueryParam(url.searchParams, name, value);
    history.replaceState(null, '', url);
  }, [name, value]);

  const syncFromUrl = useCallback(() => {
    setValue(readQueryParam(name, kind, new URL(location.href).searchParams));
  }, [name, kind]);

  useEffect(() => {
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [syncFromUrl]);

  return [value, setValue];
}

function readQueryParam<T extends QueryParamType>(
  name: string,
  type: T,
  params: URLSearchParams,
): QueryParamValue<T> | undefined {
  const raw = params.get(name);
  if (raw === null) return undefined;

  switch (type) {
    case 'number': {
      const value = Number(raw);
      return (Number.isNaN(value) ? undefined : value) as QueryParamValue<T> | undefined;
    }
    case 'boolean':
      return parseBoolean(raw) as QueryParamValue<T> | undefined;
    case 'number[]':
      return parseNumberList(raw) as QueryParamValue<T> | undefined;
    case 'boolean[]':
      return parseBooleanList(raw) as QueryParamValue<T> | undefined;
    case 'string[]':
      return raw.split(',').filter(Boolean) as QueryParamValue<T> | undefined;
    default:
      return raw as QueryParamValue<T>;
  }
}

function writeQueryParam(
  params: URLSearchParams,
  name: string,
  value: QueryParamValue<QueryParamType> | undefined,
): void {
  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    params.delete(name);
    return;
  }
  params.set(name, Array.isArray(value) ? value.join(',') : String(value));
}

function parseBoolean(raw: string): boolean | undefined {
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return undefined;
}

function parseNumberList(raw: string): number[] {
  return raw
    .split(',')
    .filter(Boolean)
    .map(Number)
    .filter((value) => !Number.isNaN(value));
}

function parseBooleanList(raw: string): boolean[] {
  return raw
    .split(',')
    .filter(Boolean)
    .map((value) => value === 'true' || value === '1');
}
