// Overview: what this instance holds, straight from the API (no mock data).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { request, requestAll } from '../lib/api';
import { formatDate } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { DatatypeFamily, Event, HealthInfo, VersionInfo } from '../lib/types';
import { Topbar } from '../components/Topbar';
import { ErrorNote, Icon, Spinner } from '../components/ui';

export function Dashboard() {
  const { t, lang } = useI18n();
  const { user } = useSession();
  const navigate = useNavigate();
  const [roots, setRoots] = useState<Event[]>([]);
  const [families, setFamilies] = useState<DatatypeFamily[]>([]);
  const [version, setVersion] = useState<VersionInfo | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [rootList, familyList, versionInfo, healthInfo] = await Promise.all([
          requestAll<Event>('/events'),
          requestAll<DatatypeFamily>('/datatypes'),
          request<VersionInfo>('/version', { auth: false }),
          request<HealthInfo>('/health', { auth: false }),
        ]);
        if (!active) return;
        setRoots(rootList);
        setFamilies(familyList);
        setVersion(versionInfo);
        setHealth(healthInfo);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : t('dash.loadFailed'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [t]);

  const sortedRoots = [...roots].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <Topbar
        active="dashboard"
        health={health ? (health.database ? 'ok' : 'degraded') : 'unknown'}
        hostLabel={window.location.host}
      />
      <div className="shell solo">
        <main className="main-col" id="mainRegion" tabIndex={-1}>
          <div className="dash-wrap">
            <div className="dash-head">
              <div>
                <h1>{t('dash.title')}</h1>
                <p>{t('dash.lead')}</p>
              </div>
              <span style={{ flex: 1 }} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/workspace')}>
                {t('dash.open')}
              </button>
            </div>

            {loading ? <Spinner label={t('common.loading')} /> : null}
            {error ? <ErrorNote message={error} onRetry={() => navigate(0)} retryLabel={t('common.retry')} /> : null}

            {!loading && !error ? (
              <>
                <div className="stat-row" role="group" aria-label={t('dash.title')}>
                  <button type="button" className="stat-cell" onClick={() => navigate('/workspace')}>
                    <span className="stat-label">{t('dash.roots')}</span>
                    <span className="stat-num num">{roots.length}</span>
                    <span className="stat-sub">{t('dash.rootsSub')}</span>
                  </button>
                  <button type="button" className="stat-cell" onClick={() => navigate('/admin/datatypes')}>
                    <span className="stat-label">{t('dash.families')}</span>
                    <span className="stat-num num">{families.length}</span>
                    <span className="stat-sub">{t('dash.familiesSub')}</span>
                  </button>
                  <div className="stat-cell">
                    <span className="stat-label">{t('dash.version')}</span>
                    <span className="stat-num num">{version?.version ?? '—'}</span>
                    <span className="stat-sub mono">{version?.commit?.slice(0, 8) ?? 'dev'}</span>
                  </div>
                  <div className="stat-cell">
                    <span className="stat-label">{t('dash.health')}</span>
                    <span className="stat-num num">{health?.database ? 'OK' : '—'}</span>
                    <span className="stat-sub">{version?.nodeVersion ?? ''}</span>
                  </div>
                </div>

                <div className="dash-grid">
                  <div className="dash-sec">
                    <h2>
                      {t('dash.recent')}
                      <span className="spacer" />
                      <span className="mono" style={{ color: 'var(--color-faint)' }}>{t('dash.recentSub')}</span>
                    </h2>
                    {sortedRoots.length === 0 ? (
                      <p className="missing-val">{t('dash.empty')}</p>
                    ) : (
                      sortedRoots.map((root) => (
                        <button
                          key={root.id}
                          type="button"
                          className="evt-row"
                          onClick={() => navigate(`/workspace/${root.id}`)}
                          aria-label={`Open ${root.typeKey}`}
                        >
                          <span className="evt-date">
                            <strong>{formatDate(root.createdAt, lang)}</strong>
                            {t('event.created')}
                          </span>
                          <span className="evt-meta">
                            <span className="evt-title od-truncate">{root.typeKey}</span>
                            <span className="evt-sub">{root.typeKey} · {root.visibility}</span>
                          </span>
                          <span className={`badge ${root.visibility === 'public' ? 'badge-public' : 'badge-private'}`}>
                            <Icon name={root.visibility === 'public' ? 'globe' : 'lock'} />
                            {root.visibility === 'public' ? t('event.public') : t('event.private')}
                          </span>
                        </button>
                      ))
                    )}
                  </div>

                  <div style={{ display: 'grid', gap: 'var(--space-xl)', alignContent: 'start' }}>
                    <div className="dash-sec">
                      <h2>{t('dash.user')}</h2>
                      <div className="detail-row">
                        <span className="k">{t('dash.userSub')}</span>
                        <span className="v">{user?.email}</span>
                      </div>
                      <div className="detail-row">
                        <span className="k">{t('event.owner')}</span>
                        <span className="v">{user?.isAdmin ? 'admin' : 'member'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="k">{t('auth.password')}</span>
                        <span className="v">{user?.hasPassword ? 'set' : 'not set'}</span>
                      </div>
                      <div style={{ marginTop: 'var(--space-md)' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/set-password')}>
                          <Icon name="lock" />
                          {t('auth.setPasswordTitle')}
                        </button>
                      </div>
                    </div>

                    <div className="dash-sec">
                      <h2>{t('dash.version')}</h2>
                      <div className="detail-row">
                        <span className="k">version</span>
                        <span className="v">{version?.version ?? '—'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="k">commit</span>
                        <span className="v">{version?.commit ?? '—'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="k">node</span>
                        <span className="v">{version?.nodeVersion ?? '—'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="k">{t('dash.health')}</span>
                        <span className="v">{health?.status ?? '—'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </main>
      </div>
    </>
  );
}
