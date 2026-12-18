import { DomainError } from './errors.js';

// Keyset pagination shared by the list routes. The cursor is opaque: the
// client must send back whatever the `X-Next-Cursor` header gave it.
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

export interface PageQuery {
  limit?: number;
  cursor?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const pageQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: MAX_PAGE_LIMIT },
    cursor: { type: 'string', minLength: 1, maxLength: 2048 },
  },
};

export function readPage(query: PageQuery | undefined): { limit: number; cursor: Array<string | number> | null } {
  return {
    limit: query?.limit ?? DEFAULT_PAGE_LIMIT,
    cursor: query?.cursor ? decodeCursor(query.cursor) : null,
  };
}

export function encodeCursor(...values: Array<string | number>): string {
  return Buffer.from(JSON.stringify(values), 'utf8').toString('base64url');
}

function invalidCursor(): DomainError {
  return new DomainError('invalid cursor', 400, 'invalid_request');
}

export function decodeCursor(cursor: string): Array<string | number> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((value) => typeof value === 'string' || typeof value === 'number')) {
    throw invalidCursor();
  }
  return parsed as Array<string | number>;
}

// Every list cursor is a (sortKeyA, sortKeyB) pair. Anything else is a cursor
// from another endpoint or a damaged value, so reject it instead of guessing.
export function cursorPair(cursor: Array<string | number> | null): [string, string] | null {
  if (!cursor) return null;
  if (cursor.length !== 2) throw invalidCursor();
  return [String(cursor[0]), String(cursor[1])];
}

// The repository fetches `limit + 1` rows so it can tell whether another page
// exists without a second query.
export function slicePage<T>(rows: T[], limit: number, cursorOf: (row: T) => Array<string | number>): Page<T> {
  if (rows.length <= limit) return { items: rows, nextCursor: null };
  const items = rows.slice(0, limit);
  return { items, nextCursor: encodeCursor(...cursorOf(items[items.length - 1])) };
}

export function sendPage<T>(reply: { header(name: string, value: string): unknown }, page: Page<T>): T[] {
  if (page.nextCursor) reply.header('x-next-cursor', page.nextCursor);
  return page.items;
}
