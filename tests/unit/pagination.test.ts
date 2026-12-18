import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors.js';
import { cursorPair, decodeCursor, encodeCursor, sendPage, slicePage } from '../../src/domain/pagination.js';

describe('pagination cursors', () => {
  it('round-trips string and number keys', () => {
    const cursor = encodeCursor('2026-12-12T10:00:00.000Z', '00000000-0000-0000-0000-000000000001');
    expect(decodeCursor(cursor)).toEqual(['2026-12-12T10:00:00.000Z', '00000000-0000-0000-0000-000000000001']);
    expect(decodeCursor(encodeCursor(3, 'title'))).toEqual([3, 'title']);
  });

  it('rejects values that are not a JSON array of strings and numbers', () => {
    for (const bad of ['not json', Buffer.from('{}').toString('base64url'), Buffer.from('[]').toString('base64url'), Buffer.from('[[1]]').toString('base64url')]) {
      expect(() => decodeCursor(bad)).toThrow(DomainError);
    }
  });

  it('rejects a cursor from another endpoint', () => {
    expect(() => cursorPair(['one'])).toThrow(DomainError);
    expect(() => cursorPair(['x', 1, 'y'])).toThrow(DomainError);
    expect(cursorPair(null)).toBeNull();
    expect(cursorPair([3, 'title'])).toEqual(['3', 'title']);
  });

  it('returns no cursor when the page is not full', () => {
    expect(slicePage([{ id: 'a' }], 5, (row) => [row.id])).toEqual({ items: [{ id: 'a' }], nextCursor: null });
  });

  it('cuts a full page and points the cursor at the last returned row', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const page = slicePage(rows, 2, (row) => [row.id]);
    expect(page.items).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(decodeCursor(page.nextCursor as string)).toEqual(['b']);
  });
});

describe('sendPage', () => {
  it('sets the header only when another page exists', () => {
    const headers: Record<string, string> = {};
    const reply = { header: (name: string, value: string) => (headers[name] = value) };
    expect(sendPage(reply, { items: [1, 2], nextCursor: 'abc' })).toEqual([1, 2]);
    expect(headers).toEqual({ 'x-next-cursor': 'abc' });
    sendPage(reply, { items: [1], nextCursor: null });
    expect(headers).toEqual({ 'x-next-cursor': 'abc' });
  });
});
