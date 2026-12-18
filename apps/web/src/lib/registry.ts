// Datatype registry: every datatype version the UI may render. A field stores a
// version id, so the client needs the version and its family to pick an editor.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { request, requestAll } from './api';
import type { DatatypeFamily, DatatypeVersion } from './types';

export interface RegistryEntry {
  family: DatatypeFamily;
  version: DatatypeVersion;
}

export interface Registry {
  loading: boolean;
  error: string | null;
  families: DatatypeFamily[];
  entryFor: (versionId: string) => RegistryEntry | undefined;
  latestVersion: (familyId: string) => DatatypeVersion | undefined;
  reload: () => void;
}

export function useDatatypeRegistry(enabled: boolean): Registry {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [families, setFamilies] = useState<DatatypeFamily[]>([]);
  const [entries, setEntries] = useState<RegistryEntry[]>([]);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const list = await requestAll<DatatypeFamily>('/datatypes');
        const versions = await Promise.all(
          list.map((family) => request<DatatypeVersion[]>(`/datatypes/${family.id}/versions`)),
        );
        if (!active) return;
        const next: RegistryEntry[] = [];
        list.forEach((family, index) => {
          for (const version of versions[index]) next.push({ family, version });
        });
        setFamilies(list);
        setEntries(next);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : 'registry failed');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled, nonce]);

  const byVersion = useMemo(() => {
    const map = new Map<string, RegistryEntry>();
    for (const entry of entries) map.set(entry.version.id, entry);
    return map;
  }, [entries]);

  const entryFor = useCallback((versionId: string) => byVersion.get(versionId), [byVersion]);
  const latestVersion = useCallback(
    (familyId: string) => {
      const versions = entries.filter((entry) => entry.family.id === familyId).map((entry) => entry.version);
      return versions.sort((a, b) => b.version - a.version)[0];
    },
    [entries],
  );
  const reload = useCallback(() => setNonce((value) => value + 1), []);

  return { loading, error, families, entryFor, latestVersion, reload };
}
