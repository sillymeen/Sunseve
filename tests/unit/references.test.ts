import { describe, expect, it } from 'vitest';
import { extractReferences } from '../../src/validation/references.js';

describe('reference extraction', () => {
  it('extracts user and event references from nested values', () => {
    expect(extractReferences([{ userId: 'u1' }, { eventId: 'e1' }])).toEqual([
      { arrayIndex: 0, targetKind: 'user', targetId: 'u1', valueFragment: { userId: 'u1' } },
      { arrayIndex: 1, targetKind: 'event', targetId: 'e1', valueFragment: { eventId: 'e1' } },
    ]);
  });
});
