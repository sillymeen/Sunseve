import type { JsonValue, ReferenceIndexEntry } from '../domain/types.js';

export function extractReferences(value: JsonValue): ReferenceIndexEntry[] {
  const result: ReferenceIndexEntry[] = [];
  visit(value, null, result);
  return result;
}

function visit(value: JsonValue, arrayIndex: number | null, result: ReferenceIndexEntry[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => visit(item, index, result));
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  if (typeof value.entityType === 'string' && typeof value.id === 'string') {
    result.push({ arrayIndex, targetKind: value.entityType, targetId: value.id, valueFragment: value });
  }
  if (typeof value.userId === 'string') result.push({ arrayIndex, targetKind: 'user', targetId: value.userId, valueFragment: value });
  if (typeof value.eventId === 'string') result.push({ arrayIndex, targetKind: 'event', targetId: value.eventId, valueFragment: value });
  Object.values(value).forEach((child) => visit(child, arrayIndex, result));
}
