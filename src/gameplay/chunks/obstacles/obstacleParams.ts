import type { ObstacleValidationContext } from './ObstacleTypes';

/** 字段读取结果：缺失（undefined）、有值、非法（错误已写入 context.errors） */
export type ParamResult<T> =
  { readonly ok: true; readonly value: T | undefined } | { readonly ok: false };

const ABSENT: ParamResult<never> = { ok: true, value: undefined };
const INVALID: ParamResult<never> = { ok: false };

/** 读取数值字段并做闭区间范围校验 */
export function readNumber(
  entry: Record<string, unknown>,
  key: string,
  context: ObstacleValidationContext,
  range: { readonly min?: number; readonly max?: number } = {},
): ParamResult<number> {
  const raw = entry[key];
  if (raw === undefined || raw === null) return ABSENT;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    context.errors.push(`${context.field}.${key} 必须是数值`);
    return INVALID;
  }
  if (range.min !== undefined && raw < range.min) {
    context.errors.push(`${context.field}.${key} 不能小于 ${range.min}，当前为 ${raw}`);
    return INVALID;
  }
  if (range.max !== undefined && raw > range.max) {
    context.errors.push(`${context.field}.${key} 不能大于 ${range.max}，当前为 ${raw}`);
    return INVALID;
  }
  return { ok: true, value: raw };
}

/** 读取整数字段并做闭区间范围校验 */
export function readInteger(
  entry: Record<string, unknown>,
  key: string,
  context: ObstacleValidationContext,
  range: { readonly min: number; readonly max: number },
): ParamResult<number> {
  const result = readNumber(entry, key, context, range);
  if (!result.ok || result.value === undefined) return result;
  if (!Number.isInteger(result.value)) {
    context.errors.push(`${context.field}.${key} 必须是 ${range.min}–${range.max} 的整数`);
    return INVALID;
  }
  return result;
}

/** 读取枚举字段 */
export function readEnum<T extends string>(
  entry: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  context: ObstacleValidationContext,
): ParamResult<T> {
  const raw = entry[key];
  if (raw === undefined || raw === null) return ABSENT;
  if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
    context.errors.push(
      `${context.field}.${key} 必须是 ${allowed.map((value) => `"${value}"`).join(' / ')}，当前为 ${JSON.stringify(raw)}`,
    );
    return INVALID;
  }
  return { ok: true, value: raw as T };
}
