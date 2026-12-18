// Datatype admin: list families, add a family, append a version, retire a family.
import { useCallback, useEffect, useState } from 'react';
import { request, requestAll } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { BaseKind, DatatypeFamily, DatatypeFamilyWithVersions, DatatypeVersion, JsonValue } from '../lib/types';
import { Topbar } from '../components/Topbar';
import { Dialog, ErrorNote, Icon, Spinner, useToast } from '../components/ui';

const BASE_KINDS: BaseKind[] = [
  'boolean', 'number', 'text', 'long_text', 'datetime', 'duration', 'interval',
  'coordinates', 'markdown', 'file', 'image', 'array', 'object', 'entity_reference', 'array_of_objects',
];

export function Datatypes() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  const [families, setFamilies] = useState<DatatypeFamily[]>([]);
  const [versions, setVersions] = useState<Record<string, DatatypeVersion[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'family' | 'version' | null>(null);
  const [busy, setBusy] = useState(false);

  const [key, setKey] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [baseKind, setBaseKind] = useState<BaseKind>('text');
  const [targetFamilyId, setTargetFamilyId] = useState('');
  const [definition, setDefinition] = useState('{\n  "baseKind": "text"\n}');
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await requestAll<DatatypeFamily>('/datatypes');
      const versionLists = await Promise.all(list.map((family) => request<DatatypeVersion[]>(`/datatypes/${family.id}/versions`)));
      const map: Record<string, DatatypeVersion[]> = {};
      list.forEach((family, index) => {
        map[family.id] = versionLists[index];
      });
      setFamilies(list);
      setVersions(map);
      setTargetFamilyId((current) => current || list[0]?.id || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('dt.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function parseDefinition(): JsonValue | null {
    try {
      const parsed = JSON.parse(definition) as JsonValue;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
      if (typeof (parsed as Record<string, JsonValue>).baseKind !== 'string') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function createFamily() {
    if (!key.trim() || !displayName.trim()) {
      setFormError(t('dt.definitionError'));
      return;
    }
    const parsed = parseDefinition();
    if (!parsed) {
      setFormError(t('dt.definitionError'));
      return;
    }
    setBusy(true);
    try {
      await request<DatatypeFamilyWithVersions>('/datatypes', {
        method: 'POST',
        body: { key: key.trim(), displayName: displayName.trim(), baseKind, definition: parsed },
      });
      setDialog(null);
      setKey('');
      setDisplayName('');
      setFormError(null);
      await load();
      notify(t('dt.create'));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function createVersion() {
    const parsed = parseDefinition();
    if (!targetFamilyId || !parsed) {
      setFormError(t('dt.definitionError'));
      return;
    }
    setBusy(true);
    try {
      await request(`/datatypes/${targetFamilyId}/versions`, { method: 'POST', body: { definition: parsed } });
      setDialog(null);
      setFormError(null);
      await load();
      notify(t('dt.addVersion'));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function retire(family: DatatypeFamily) {
    if (!window.confirm(`Retire “${family.displayName}”? Existing fields keep working.`)) return;
    try {
      await request<DatatypeFamily>(`/datatypes/${family.id}/retire`, { method: 'POST' });
      await load();
      notify(t('dt.retiredToast'));
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : t('common.error'), 'error');
    }
  }

  return (
    <>
      <Topbar active="datatypes" health="ok" hostLabel={window.location.host} />
      <div className="shell solo">
        <main className="main-col" id="mainRegion" tabIndex={-1}>
          <div className="admin-wrap">
            <div className="dash-head">
              <div>
                <h1>{t('dt.title')}</h1>
                <p>{t('dt.lead')}</p>
              </div>
              <span style={{ flex: 1 }} />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setDialog('version');
                  setFormError(null);
                }}
              >
                {t('dt.addVersion')}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setDialog('family');
                  setFormError(null);
                }}
              >
                <Icon name="plus" />
                {t('dt.create')}
              </button>
            </div>

            {loading ? <Spinner label={t('common.loading')} /> : null}
            {error ? <ErrorNote message={error} onRetry={() => void load()} retryLabel={t('common.retry')} /> : null}

            {!loading && !error ? (
              <table>
                <thead>
                  <tr>
                    <th>{t('dt.name')}</th>
                    <th>{t('dt.key')}</th>
                    <th>{t('dt.baseKind')}</th>
                    <th>{t('dt.versions')}</th>
                    <th>{t('dt.created')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {families.map((family) => (
                    <tr key={family.id}>
                      <td>{family.displayName}</td>
                      <td className="mono">{family.key}</td>
                      <td className="mono">{family.baseKind}</td>
                      <td className="num">{versions[family.id]?.map((version) => `v${version.version}`).join(', ') ?? '—'}</td>
                      <td className="mono">{new Date(family.createdAt).toLocaleDateString(lang)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {family.kind === 'custom' ? (
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void retire(family)}>
                            {t('dt.retire')}
                          </button>
                        ) : (
                          <span className="mono" style={{ color: 'var(--color-faint)' }}>seeded</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        </main>
      </div>

      <Dialog
        open={dialog === 'family'}
        title={t('dt.createTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
              {t('event.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void createFamily()} disabled={busy}>
              {t('dt.create')}
            </button>
          </>
        }
      >
        <div className="f2">
          <label htmlFor="dtKey">{t('dt.key')}</label>
          <input id="dtKey" type="text" value={key} onChange={(event) => setKey(event.target.value)} />
        </div>
        <div className="f2">
          <label htmlFor="dtName">{t('dt.name')}</label>
          <input id="dtName" type="text" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
        </div>
        <div className="f2">
          <label htmlFor="dtKind">{t('dt.baseKind')}</label>
          <select
            id="dtKind"
            value={baseKind}
            onChange={(event) => {
              const next = event.target.value as BaseKind;
              setBaseKind(next);
              setDefinition(`{\n  "baseKind": "${next}"\n}`);
            }}
          >
            {BASE_KINDS.map((kind) => (
              <option key={kind} value={kind}>{kind}</option>
            ))}
          </select>
        </div>
        <div className="f2">
          <label htmlFor="dtDefinition">{t('dt.definition')}</label>
          <textarea id="dtDefinition" value={definition} onChange={(event) => setDefinition(event.target.value)} spellCheck={false} />
          <span className="hint">{t('dt.definitionHint')}</span>
        </div>
        {formError ? <p className="field-error" role="alert">{formError}</p> : null}
      </Dialog>

      <Dialog
        open={dialog === 'version'}
        title={t('dt.versionTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
              {t('event.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void createVersion()} disabled={busy}>
              {t('dt.addVersion')}
            </button>
          </>
        }
      >
        <div className="f2">
          <label htmlFor="dtFamily">{t('dt.name')}</label>
          <select id="dtFamily" value={targetFamilyId} onChange={(event) => setTargetFamilyId(event.target.value)}>
            {families.map((family) => (
              <option key={family.id} value={family.id}>{family.displayName} · {family.key}</option>
            ))}
          </select>
        </div>
        <div className="f2">
          <label htmlFor="dtVersionDefinition">{t('dt.definition')}</label>
          <textarea
            id="dtVersionDefinition"
            value={definition}
            onChange={(event) => setDefinition(event.target.value)}
            spellCheck={false}
          />
        </div>
        {formError ? <p className="field-error" role="alert">{formError}</p> : null}
      </Dialog>
    </>
  );
}
