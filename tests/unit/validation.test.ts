import { describe, expect, it } from 'vitest';
import { mergeConstraints, validateConstraintOverrides } from '../../src/validation/constraints.js';
import { validateValue, effectiveConstraints, validateRequiredValue } from '../../src/validation/datatype.js';
import { extractReferences } from '../../src/validation/references.js';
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

describe('datatype version pinning', () => {
  it('validates against specific version definition', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'number' },
      defaultConstraints: { min: 0, max: 100 }
    };
    expect(() => validateValue(version, {}, 150)).toThrow('number above max');
    expect(effectiveConstraints(version, {})).toEqual({ min: 0, max: 100 });
  });

});

describe('constraint_overrides merging logic', () => {
  it('overrides default min/max constraints', () => {
    const defaults = { min: 0, max: 10, minLength: 1, maxLength: 50 };
    const overrides = { min: 5, maxLength: 20 };
    const merged = mergeConstraints(defaults, overrides, 'text');
    expect(merged).toEqual({ min: 5, max: 10, minLength: 1, maxLength: 20 });
  });

  it('rejects invalid constraint key in overrides', () => {
    expect(() => validateConstraintOverrides({ invalidKey: true })).toThrow('unknown constraint');
  });

  it('rejects inverted minLength/maxLength', () => {
    expect(() => validateConstraintOverrides({ minLength: 10, maxLength: 5 })).toThrow('minLength cannot exceed maxLength');
  });

  it('rejects inverted minItems/maxItems', () => {
    expect(() => validateConstraintOverrides({ minItems: 10, maxItems: 5 })).toThrow('minItems cannot exceed maxItems');
  });

  it('handles scale/precision validation', () => {
    expect(() => validateConstraintOverrides({ scale: 10, precision: 5 })).toThrow('scale cannot exceed precision');
  });

  it('rejects non-boolean constraint values', () => {
    expect(() => validateConstraintOverrides({ required: 'true' as any })).toThrow('required must be boolean');
    expect(() => validateConstraintOverrides({ notNull: 'false' as any })).toThrow('notNull must be boolean');
  });

  it('rejects non-finite number constraints', () => {
    expect(() => validateConstraintOverrides({ min: NaN as any })).toThrow('min must be finite number');
    expect(() => validateConstraintOverrides({ max: Infinity as any })).toThrow('max must be finite number');
  });

  it('validates selection constraint values', () => {
    expect(() => validateConstraintOverrides({ selection: 'invalid' as any })).toThrow('invalid selection');
    expect(validateConstraintOverrides({ selection: 'single' })).toEqual({ selection: 'single' });
    expect(validateConstraintOverrides({ selection: 'multiple' })).toEqual({ selection: 'multiple' });
    expect(validateConstraintOverrides({ selection: 'none' })).toEqual({ selection: 'none' });
  });

  it('validates regex constraint', () => {
    expect(() => validateConstraintOverrides({ regex: 123 as any })).toThrow('regex must be string');
    expect(validateConstraintOverrides({ regex: '^[a-z]+$' })).toEqual({ regex: '^[a-z]+$' });
  });

  it('validates defaultValue is JSON', () => {
    expect(() => mergeConstraints({}, { defaultValue: (() => {}) as any }, 'text')).toThrow('defaultValue must be JSON');
    expect(mergeConstraints({}, { defaultValue: { nested: 'value' } }, 'text').defaultValue).toEqual({ nested: 'value' });
    expect(mergeConstraints({}, { defaultValue: 0 }, 'text').defaultValue).toBe(0);
    expect(mergeConstraints({}, { defaultValue: [] }, 'text').defaultValue).toEqual([]);
  });

  it('handles integer with scale conflict', () => {
    expect(() => mergeConstraints({}, { integer: true, scale: 2 }, 'number')).toThrow('integer numbers cannot have scale');
  });
});

describe('effective constraints resolution', () => {
  it('resolves effective constraints from defaults', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'number' },
      defaultConstraints: { min: 1, max: 10, integer: true }
    };
    const effective = effectiveConstraints(version, {});
    expect(effective).toEqual({ min: 1, max: 10, integer: true });
  });

  it('resolves effective constraints with overrides', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'number' },
      defaultConstraints: { min: 1, max: 10 }
    };
    const effective = effectiveConstraints(version, { max: 9, min: 5 });
    expect(effective).toEqual({ min: 5, max: 9 });
  });

  it('resolves effective constraints for text kind', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'text' },
      defaultConstraints: { minLength: 2, maxLength: 100, notNull: true }
    };
    const effective = effectiveConstraints(version, { maxLength: 50 });
    expect(effective).toEqual({ minLength: 2, maxLength: 50, notNull: true });
  });
});

describe('validateRequiredValue', () => {
  it('returns defaultValue when value is undefined', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'text' },
      defaultConstraints: { defaultValue: 'default text' }
    };
    const result = validateRequiredValue(version, {}, undefined);
    expect(result).toBe('default text');
  });

  it('throws error when required and undefined', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'text' },
      defaultConstraints: { required: true }
    };
    expect(() => validateRequiredValue(version, {}, undefined)).toThrow('required field is missing');
  });

  it('validates provided value against constraints', () => {
    const version = {
      id: 'v1',
      datatypeFamilyId: 'f',
      version: 1,
      definition: { baseKind: 'number' },
      defaultConstraints: { min: 0, max: 100 }
    };
    expect(() => validateRequiredValue(version, {}, 200)).toThrow('number above max');
    expect(validateRequiredValue(version, {}, 50)).toBe(50);
  });
});

describe('reference index extraction', () => {
  it('extracts entity_reference from simple object', () => {
    const value = { entityType: 'user', id: 'user123', name: 'John' } as any;
    const refs = extractReferences(value);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'user123', valueFragment: value }
    ]);
  });

  it('extracts userId as user reference', () => {
    const value = { userId: 'u123', action: 'login' } as any;
    const refs = extractReferences(value);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'u123', valueFragment: { userId: 'u123', action: 'login' } }
    ]);
  });

  it('extracts eventId as event reference', () => {
    const value = { eventId: 'e456', timestamp: '2024-01-01T00:00:00Z' } as any;
    const refs = extractReferences(value);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'event', targetId: 'e456', valueFragment: { eventId: 'e456', timestamp: '2024-01-01T00:00:00Z' } }
    ]);
  });

  it('extracts references from nested objects', () => {
    const value = {
      user: { userId: 'u1' } as any,
      parent: { eventId: 'e1' } as any,
      nested: {
        child: { entityType: 'organization', id: 'org1' } as any
      }
    } as any;
    const refs = extractReferences(value);
    expect(refs).toHaveLength(3);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
      { arrayIndex: null, targetKind: 'event', targetId: 'e1', valueFragment: { eventId: 'e1' } },
      { arrayIndex: null, targetKind: 'organization', targetId: 'org1', valueFragment: { entityType: 'organization', id: 'org1' } }
    ]);
  });

  it('extracts references from arrays', () => {
    const value = [
      { userId: 'u1', eventId: undefined, entityType: undefined, id: undefined },
      { eventId: 'e1', userId: undefined, entityType: undefined, id: undefined },
      { entityType: 'group', id: 'g1', userId: undefined, eventId: undefined }
    ] as any;
    const refs = extractReferences(value);
    expect(refs).toEqual([
      { arrayIndex: 0, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
      { arrayIndex: 1, targetKind: 'event', targetId: 'e1', valueFragment: { eventId: 'e1' } },
      { arrayIndex: 2, targetKind: 'group', targetId: 'g1', valueFragment: { entityType: 'group', id: 'g1' } }
    ]);
  });

  it('extracts references from deeply nested arrays', () => {
    const value = {
      items: [
        { user: { userId: 'u1' } as any },
        { parent: { eventId: 'e1' } as any }
      ]
    } as any;
    const refs = extractReferences(value);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toEqual({ arrayIndex: 0, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } });
    expect(refs[1]).toEqual({ arrayIndex: 1, targetKind: 'event', targetId: 'e1', valueFragment: { eventId: 'e1' } });
  });

  it('ignores non-reference objects', () => {
    const value = {
      name: 'test',
      count: 5,
      active: true,
      nested: { other: 'data' }
    };
    const refs = extractReferences(value);
    expect(refs).toEqual([]);
  });

  it('handles null and undefined values', () => {
    const value = { userId: 'u1', nullValue: null, undefinedValue: undefined as any, nested: null };
    const refs = extractReferences(value);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1', nullValue: null, undefinedValue: undefined, nested: null } }
    ]);
  });

  it('handles entity_reference with string id', () => {
    const value = { entityType: 'user', id: 'abc123' };
    const refs = extractReferences(value as any);
    expect(refs).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'abc123', valueFragment: value }
    ]);
  });

  it('ignores partial reference objects', () => {
    const value = {
      entityType: 'user' as const,
      id: undefined,
      userId: undefined,
      eventId: null
    };
    const refs = extractReferences(value as any);
    expect(refs).toEqual([]);
  });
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

describe('tighten-only overrides', () => {
  it('rejects a looser bound', () => {
    expect(() => mergeConstraints({ min: 5, max: 10 }, { min: 1 }, 'number')).toThrow('override cannot weaken min');
    expect(() => mergeConstraints({ min: 5, max: 10 }, { max: 20 }, 'number')).toThrow('override cannot weaken max');
    expect(() => mergeConstraints({ maxLength: 10 }, { maxLength: 20 }, 'text')).toThrow('override cannot weaken maxLength');
    expect(() => mergeConstraints({ minItems: 2 }, { minItems: 0 }, 'array')).toThrow('override cannot weaken minItems');
  });

  it('rejects turning required or notNull off', () => {
    expect(() => mergeConstraints({ required: true }, { required: false }, 'text')).toThrow('override cannot weaken required');
    expect(() => mergeConstraints({ notNull: true }, { notNull: false }, 'text')).toThrow('override cannot weaken notNull');
    expect(() => mergeConstraints({ integer: true }, { integer: false }, 'number')).toThrow('override cannot weaken integer');
  });

  it('accepts a tighter override', () => {
    expect(mergeConstraints({ min: 0, max: 10 }, { min: 2, max: 8 }, 'number')).toEqual({ min: 2, max: 8 });
  });
});

describe('constraint validity', () => {
  it('rejects a regex that does not compile', () => {
    expect(() => validateConstraintOverrides({ regex: '[' })).toThrow('regex does not compile');
  });

  it('enforces selection cardinality on arrays', () => {
    expect(() => validateValue(versionFor('array'), { selection: 'single' }, [1, 2])).toThrow('selection single allows at most one item');
    expect(() => validateValue(versionFor('array'), { selection: 'none' }, [1])).toThrow('selection none allows no items');
    expect(() => validateValue(versionFor('array'), { selection: 'multiple' }, [1, 2])).not.toThrow();
    expect(() => validateValue(versionFor('array'), { selection: 'single' }, [1])).not.toThrow();
  });
});

describe('datetime, duration, interval, coordinates', () => {
  it('accepts RFC 3339 and rejects a date without time or offset', () => {
    expect(() => validateValue(versionFor('datetime'), {}, '2026-12-12T10:00:00Z')).not.toThrow();
    expect(() => validateValue(versionFor('datetime'), {}, '2026-12-12')).toThrow('expected RFC 3339 datetime');
    expect(() => validateValue(versionFor('datetime'), {}, '2026-12-12T10:00:00')).toThrow('expected RFC 3339 datetime');
  });

  it('checks min and max instants', () => {
    const min = Date.parse('2026-01-01T00:00:00Z');
    const max = Date.parse('2026-12-31T23:59:59Z');
    expect(() => validateValue(versionFor('datetime'), { min }, '2025-12-31T00:00:00Z')).toThrow('datetime before min');
    expect(() => validateValue(versionFor('datetime'), { max }, '2027-01-01T00:00:00Z')).toThrow('datetime after max');
    expect(() => validateValue(versionFor('datetime'), { min, max }, '2026-06-01T00:00:00Z')).not.toThrow();
  });

  it('rejects NaN and Infinity where a number is expected', () => {
    expect(() => validateValue(versionFor('coordinates'), {}, { latitude: NaN, longitude: 0 })).toThrow('expected valid coordinates');
    expect(() => validateValue(versionFor('coordinates'), {}, { latitude: 0, longitude: Infinity })).toThrow('expected valid coordinates');
    expect(() => validateValue(versionFor('duration'), {}, NaN)).toThrow('expected duration');
    expect(() => validateValue(versionFor('duration'), {}, { milliseconds: Infinity })).toThrow('expected duration');
    expect(() => validateValue(versionFor('interval'), {}, { start: 'not-a-date', end: '2026-12-12T10:00:00Z' })).toThrow('expected valid interval');
  });

  it('applies min and max to duration milliseconds', () => {
    expect(() => validateValue(versionFor('duration'), { min: 100 }, 50)).toThrow('duration below min');
    expect(() => validateValue(versionFor('duration'), { max: 100 }, 500)).toThrow('duration above max');
  });
});

describe('object property schemas', () => {
  const version = { id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'object', properties: { age: { baseKind: 'number', constraints: { integer: true } }, name: { baseKind: 'text' } } }, defaultConstraints: {} } as unknown as DatatypeVersion;

  it('validates each declared property', () => {
    expect(() => validateValue(version, {}, { age: 2.5, name: 'x' })).toThrow('expected integer');
    expect(() => validateValue(version, {}, { age: 3, name: 7 })).toThrow('expected string');
    expect(() => validateValue(version, {}, { age: 3, name: 'x' })).not.toThrow();
  });

  it('ignores properties without a baseKind', () => {
    const loose = { id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'object', properties: { anything: {} } }, defaultConstraints: {} } as unknown as DatatypeVersion;
    expect(() => validateValue(loose, {}, { anything: [1, 2] })).not.toThrow();
  });
});

describe('materialized defaults', () => {
  it('rejects a null default when notNull is set', () => {
    const version = { id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'text' }, defaultConstraints: { defaultValue: null, notNull: true } } as unknown as DatatypeVersion;
    expect(() => validateRequiredValue(version, {}, undefined)).toThrow('null is not allowed');
  });

  it('rejects a default that fails the contract', () => {
    const version = { id: 'v', datatypeFamilyId: 'f', version: 1, definition: { baseKind: 'number' }, defaultConstraints: { defaultValue: 5, min: 10 } } as unknown as DatatypeVersion;
    expect(() => validateRequiredValue(version, {}, undefined)).toThrow('number below min');
  });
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
