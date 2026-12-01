import { describe, expect, it } from 'vitest';
import { mergeConstraints, validateConstraintOverrides } from '../../src/validation/constraints.js';
import { validateValue } from '../../src/validation/datatype.js';

describe('datatype validation', () => {
  it('rejects unknown constraint keys', () => expect(() => validateConstraintOverrides({ nope: true })).toThrow('unknown constraint'));
  it('rejects inverted bounds', () => expect(() => validateConstraintOverrides({ min: 4, max: 2 })).toThrow('min cannot exceed max'));
  it('merges overrides over defaults', () => expect(mergeConstraints({ min: 1 }, { max: 4 }, 'number')).toEqual({ min: 1, max: 4 }));
  it('validates number constraints', () => expect(() => validateValue({ id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'number' }, defaultConstraints: { min: 2 } }, {}, 1)).toThrow('number below min'));
  it('validates explicit null separately', () => expect(() => validateValue({ id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'text' }, defaultConstraints: { notNull: true } }, {}, null)).toThrow('null is not allowed'));
});
