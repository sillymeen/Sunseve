import { describe, expect, it } from 'vitest';
import { mergeConstraints, validateConstraintOverrides } from '../../src/validation/constraints.js';
import { validateValue } from '../../src/validation/datatype.js';
import { BASE_KINDS } from '../../src/domain/types.js';
import type { DatatypeVersion } from '../../src/domain/types.js';

function versionFor(baseKind: string, defaultConstraints: object = {}): DatatypeVersion {
  return { id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind }, defaultConstraints } as DatatypeVersion;
}

describe('datatype validation', () => {
  it('rejects unknown constraint keys', () => expect(() => validateConstraintOverrides({ nope: true })).toThrow('unknown constraint'));
  it('rejects inverted bounds', () => expect(() => validateConstraintOverrides({ min: 4, max: 2 })).toThrow('min cannot exceed max'));
  it('merges overrides over defaults', () => expect(mergeConstraints({ min: 1 }, { max: 4 }, 'number')).toEqual({ min: 1, max: 4 }));
  it('validates number constraints', () => expect(() => validateValue({ id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'number' }, defaultConstraints: { min: 2 } }, {}, 1)).toThrow('number below min'));
  it('validates explicit null separately', () => expect(() => validateValue({ id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'text' }, defaultConstraints: { notNull: true } }, {}, null)).toThrow('null is not allowed'));
});

describe('generic baseKind seeds', () => {
  it('rejects missing baseKind', () => expect(() => validateValue(versionFor(''), {}, 'x')).toThrow('unknown baseKind'));
  it('rejects legacy empty-object definition', () => {
    const legacy = { id: 'v', datatypeFamilyId: 'f', version: 1, definition: {}, defaultConstraints: {} } as unknown as DatatypeVersion;
    expect(() => validateValue(legacy, {}, 'x')).toThrow('unknown baseKind');
  });
  it('rejects unknown baseKind', () => expect(() => validateValue(versionFor('nope'), {}, 'x')).toThrow('unknown baseKind'));
  it('seeds all 15 families with known baseKinds', () => expect(BASE_KINDS).toHaveLength(15));
});

describe('seeded generic kinds', () => {
  it('number accepts numbers, rejects strings', () => {
    expect(() => validateValue(versionFor('number'), {}, 42)).not.toThrow();
    expect(() => validateValue(versionFor('number'), {}, '42')).toThrow();
  });
  it('text accepts strings, rejects numbers', () => {
    expect(() => validateValue(versionFor('text'), {}, 'hello')).not.toThrow();
    expect(() => validateValue(versionFor('text'), {}, 7)).toThrow();
  });
  it('boolean accepts booleans, rejects strings', () => {
    expect(() => validateValue(versionFor('boolean'), {}, true)).not.toThrow();
    expect(() => validateValue(versionFor('boolean'), {}, 'true')).toThrow();
  });
  it('array_of_objects accepts object arrays, rejects scalar arrays', () => {
    expect(() => validateValue(versionFor('array_of_objects'), {}, [{ a: 1 }])).not.toThrow();
    expect(() => validateValue(versionFor('array_of_objects'), {}, [1, 2])).toThrow();
  });
  it('entity_reference accepts {entityType,id}, rejects empty objects', () => {
    expect(() => validateValue(versionFor('entity_reference'), {}, { entityType: 'user', id: 'u1' })).not.toThrow();
    expect(() => validateValue(versionFor('entity_reference'), {}, {})).toThrow();
  });
});
