import { z } from 'zod';
import { ConflictError, ValidationError } from '../domain/errors.js';
import type { ConstraintSet, JsonValue } from '../domain/types.js';

const constraintKeys = new Set([
  'required', 'notNull', 'defaultValue', 'selection', 'min', 'max', 'minLength',
  'maxLength', 'minItems', 'maxItems', 'regex', 'integer', 'precision', 'scale',
  'timezone', 'looseReferences',
]);

export const constraintSetSchema = z.record(z.unknown()).superRefine((value, ctx) => {
  for (const key of Object.keys(value)) {
    if (!constraintKeys.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `unknown constraint: ${key}` });
  }
  for (const key of ['required', 'notNull', 'integer', 'looseReferences']) {
    if (key in value && typeof value[key] !== 'boolean') ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${key} must be boolean` });
  }
  for (const key of ['min', 'max', 'minLength', 'maxLength', 'minItems', 'maxItems', 'precision', 'scale']) {
    if (key in value && (typeof value[key] !== 'number' || !Number.isFinite(value[key] as number))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${key} must be finite number` });
  }
  if ('selection' in value && !['single', 'multiple', 'none'].includes(String(value.selection))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid selection' });
  if ('regex' in value && typeof value.regex !== 'string') ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'regex must be string' });
  // Compile the pattern once, here, so an invalid regex is rejected when the
  // contract is written instead of throwing on every value check.
  if (typeof value.regex === 'string') {
    try {
      new RegExp(value.regex);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'regex does not compile' });
    }
  }
});

export function validateConstraintOverrides(input: unknown): ConstraintSet {
  const parsed = constraintSetSchema.safeParse(input ?? {});
  if (!parsed.success) throw new ValidationError(parsed.error.issues.map((issue) => issue.message).join('; '));
  const value = parsed.data as ConstraintSet;
  if (value.min !== undefined && value.max !== undefined && value.min > value.max) throw new ConflictError('min cannot exceed max');
  if (value.minLength !== undefined && value.maxLength !== undefined && value.minLength > value.maxLength) throw new ConflictError('minLength cannot exceed maxLength');
  if (value.minItems !== undefined && value.maxItems !== undefined && value.minItems > value.maxItems) throw new ConflictError('minItems cannot exceed maxItems');
  if (value.scale !== undefined && value.precision !== undefined && value.scale > value.precision) throw new ConflictError('scale cannot exceed precision');
  return value;
}

// An override may tighten or specialize a default, but it must not loosen it
// (docs/schema/domain-schema.md, "Effective constraints").
function assertOverridesTighten(defaults: ConstraintSet, overrides: ConstraintSet): void {
  const weakened: string[] = [];
  for (const key of ['required', 'notNull', 'integer'] as const) {
    if (defaults[key] === true && overrides[key] === false) weakened.push(key);
  }
  for (const key of ['min', 'minLength', 'minItems'] as const) {
    const base = defaults[key];
    const next = overrides[key];
    if (typeof base === 'number' && typeof next === 'number' && next < base) weakened.push(key);
  }
  for (const key of ['max', 'maxLength', 'maxItems'] as const) {
    const base = defaults[key];
    const next = overrides[key];
    if (typeof base === 'number' && typeof next === 'number' && next > base) weakened.push(key);
  }
  if (weakened.length > 0) throw new ValidationError(`override cannot weaken ${weakened.join(', ')}`);
}

export function mergeConstraints(defaults: ConstraintSet, overrides: ConstraintSet, baseKind: string): ConstraintSet {
  assertOverridesTighten(defaults, overrides);
  const merged = { ...defaults, ...overrides };
  validateConstraintOverrides(merged);
  if (baseKind === 'number' && merged.integer === true && merged.scale && merged.scale > 0) throw new ConflictError('integer numbers cannot have scale');
  if (merged.defaultValue !== undefined && !isJsonValue(merged.defaultValue)) throw new ValidationError('defaultValue must be JSON');
  return merged;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return true;
  if (Array.isArray(value)) return value.every(isJsonValue);
  return typeof value === 'object' && value !== null && Object.values(value).every(isJsonValue);
}
