// Value formatting and editor conversions for the dynamic field renderer.
import type { BaseKind, JsonValue } from './types';

export function formatDate(iso: string, lang: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang, { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

export function formatDateTime(iso: string, lang: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds)) return String(milliseconds);
  const totalMinutes = Math.round(milliseconds / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours && minutes) return `${hours} h ${minutes} min`;
  if (hours) return `${hours} h`;
  if (minutes) return `${minutes} min`;
  return `${milliseconds} ms`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

function isRecord(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Local datetime string for <input type="datetime-local">. */
export function toDatetimeLocal(value: JsonValue): string {
  if (typeof value !== 'string') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** RFC 3339 with offset, which the API requires for datetime fields. */
export function fromDatetimeLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** Best guess of the base kind when the datatype version is unknown. */
export function inferBaseKind(value: JsonValue): BaseKind {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'text';
  if (Array.isArray(value)) return value.every(isRecord) && value.length > 0 ? 'array_of_objects' : 'array';
  if (isRecord(value)) {
    if ('start' in value && 'end' in value) return 'interval';
    if ('latitude' in value && 'longitude' in value) return 'coordinates';
    if ('entityType' in value && 'id' in value) return 'entity_reference';
    if ('assetId' in value) return 'file';
    return 'object';
  }
  return 'text';
}

/** Empty editor state for a base kind. */
export function emptyValue(kind: BaseKind): JsonValue {
  switch (kind) {
    case 'boolean':
      return false;
    case 'number':
      return 0;
    case 'array':
    case 'array_of_objects':
      return [];
    case 'object':
      return {};
    case 'duration':
      return 0;
    case 'coordinates':
      return { latitude: 0, longitude: 0 };
    case 'interval':
      return { start: new Date().toISOString(), end: new Date().toISOString() };
    case 'entity_reference':
      return { entityType: 'event', id: '' };
    case 'file':
    case 'image':
      return null;
    default:
      return '';
  }
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

export function titleFor(event: { typeKey: string }): string {
  return event.typeKey;
}
