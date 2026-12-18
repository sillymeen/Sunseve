import { describe, expect, it } from 'vitest';
import { dedupeReferences, extractReferences } from '../../src/validation/references.js';

describe('reference extraction', () => {
  it('extracts user and event references from nested values', () => {
    expect(extractReferences([{ userId: 'u1' }, { eventId: 'e1' }])).toEqual([
      { arrayIndex: 0, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
      { arrayIndex: 1, targetKind: 'event', targetId: 'e1', valueFragment: { eventId: 'e1' } },
    ]);
  });
});

describe('reference dedupe', () => {
  it('collapses the same target repeated in one slot', () => {
    const refs = extractReferences({ primary: { userId: 'u1' }, secondary: { userId: 'u1' } });
    expect(dedupeReferences(refs)).toEqual([
      { arrayIndex: null, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
    ]);
  });

  it('keeps the same target at different array indexes', () => {
    const refs = extractReferences([{ userId: 'u1' }, { userId: 'u1' }]);
    expect(dedupeReferences(refs)).toHaveLength(2);
  });

  it('collapses a user and event pair that resolve to the same target kind and id', () => {
    const refs = extractReferences({ attendees: [{ entityType: 'user', id: 'u1' }, { userId: 'u1' }] });
    expect(dedupeReferences(refs)).toEqual([
      { arrayIndex: 0, targetKind: 'user', targetId: 'u1', valueFragment: { entityType: 'user', id: 'u1' } },
      { arrayIndex: 1, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
    ]);
  });
});
