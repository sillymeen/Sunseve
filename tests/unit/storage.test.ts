import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDiskStorage } from '../../src/storage/local.js';
import { isStorageKey, newStorageKey } from '../../src/storage/storage.js';

describe('local disk storage', () => {
  let root: string;
  let storage: LocalDiskStorage;

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sunseve-storage-'));
    storage = new LocalDiskStorage(root);
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('makes sharded, uuid-based keys', () => {
    const key = newStorageKey();
    expect(key).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f-]{36}$/);
    expect(isStorageKey(key)).toBe(true);
    expect(newStorageKey()).not.toBe(key);
  });

  it('writes, reads and deletes bytes', async () => {
    const key = newStorageKey();
    await storage.put(key, Buffer.from('hello'));
    expect((await storage.get(key)).toString()).toBe('hello');

    await storage.delete(key);
    await expect(access(path.join(root, ...key.split('/')))).rejects.toThrow();
    // Delete is idempotent.
    await expect(storage.delete(key)).resolves.toBeUndefined();
  });

  it('replaces an existing object', async () => {
    const key = newStorageKey();
    await storage.put(key, Buffer.from('first'));
    await storage.put(key, Buffer.from('second'));
    expect((await storage.get(key)).toString()).toBe('second');
  });

  it('rejects keys that could escape the root', async () => {
    for (const key of ['../escape', 'aa/bb/../../etc/passwd', '/etc/passwd', 'aa/bb/not-a-uuid']) {
      await expect(storage.get(key)).rejects.toThrow(/invalid storage key/);
      await expect(storage.put(key, Buffer.from('x'))).rejects.toThrow(/invalid storage key/);
    }
  });

  it('fails to read a missing object', async () => {
    await expect(storage.get(newStorageKey())).rejects.toThrow();
  });

  it('keeps the bytes inside the configured root', async () => {
    const key = newStorageKey();
    await storage.put(key, Buffer.from('scoped'));
    expect((await readFile(path.join(root, ...key.split('/')))).toString()).toBe('scoped');
  });
});
