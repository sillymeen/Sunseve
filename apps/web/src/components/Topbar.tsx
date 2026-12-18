import { useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { initials } from '../lib/format';
import { Icon } from './ui';

export type NavKey = 'dashboard' | 'events' | 'datatypes' | 'none';

interface Props {
  active: NavKey;
  onToggleTree?: () => void;
  health?: 'ok' | 'degraded' | 'unknown';
  hostLabel?: string;
}

export function Topbar({ active, onToggleTree, health = 'unknown', hostLabel }: Props) {
  const { t } = useI18n();
  const { user, signOut } = useSession();
  const navigate = useNavigate();
  const displayName = user?.displayName?.trim() || user?.email || 'Signed in';
  const statusText =
    health === 'degraded' ? t('top.degraded') : health === 'ok' ? t('top.synced') : t('common.loading');

  return (
    <header className="topbar">
      {onToggleTree ? (
        <button
          type="button"
          className="mobile-toggle"
          aria-label={t('top.menu')}
          onClick={onToggleTree}
        >
          <Icon name="menu" />
        </button>
      ) : null}
      <div className="brand">
        <span className="mark" aria-hidden="true" />
        Sunseve <span className="sub">/ {t('brand.sub')}</span>
      </div>
      <nav className="top-nav" aria-label="Workspace views">
        <button
          type="button"
          aria-current={active === 'dashboard' ? 'page' : undefined}
          onClick={() => navigate('/')}
        >
          {t('nav.dashboard')}
        </button>
        <button
          type="button"
          aria-current={active === 'events' ? 'page' : undefined}
          onClick={() => navigate('/workspace')}
        >
          {t('nav.events')}
        </button>
        <button
          type="button"
          aria-current={active === 'datatypes' ? 'page' : undefined}
          onClick={() => navigate('/admin/datatypes')}
        >
          {t('nav.datatypes')}
        </button>
      </nav>
      <span className="spacer" />
      <div className="top-status">
        <span className={`dot${health === 'degraded' ? ' degraded' : ''}`} aria-hidden="true" />
        <span className="host-txt">
          {hostLabel ? `${hostLabel} · ` : ''}
          {statusText}
        </span>
      </div>
      <div className="user-chip">
        <span className="avatar" title={displayName} aria-hidden="true">
          {initials(displayName)}
        </span>
        <span className="u-name">{displayName}</span>
      </div>
      <button type="button" className="btn btn-quiet btn-sm" onClick={() => void signOut()} title={t('top.signout')}>
        <Icon name="logout" />
        <span className="sr-only">{t('top.signout')}</span>
      </button>
    </header>
  );
}
