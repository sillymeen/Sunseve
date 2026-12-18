import path from 'node:path';
import { config } from '../config.js';
import { LocalDiskStorage } from './local.js';
import type { StorageDriver } from './storage.js';

let driver: StorageDriver | null = null;

// One process-wide driver. Local disk for now; read the path from config so a
// container can mount a volume without code changes.
export function assetStorage(): StorageDriver {
  driver ??= new LocalDiskStorage(path.resolve(config.ASSET_STORAGE_PATH));
  return driver;
}

// Unit tests use a temp directory and must not keep a driver from a prior test.
export function setAssetStorageForTests(next: StorageDriver | null): void {
  driver = next;
}

export type { StorageDriver } from './storage.js';
export { isStorageKey, newStorageKey } from './storage.js';
