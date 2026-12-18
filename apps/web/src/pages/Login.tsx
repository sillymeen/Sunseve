// Sign in: magic link is the primary flow, password is the optional fallback.
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { Icon } from '../components/ui';
import { ApiError } from '../lib/api';

type Mode = 'link' | 'password';

export function Login() {
  const { t } = useI18n();
  const { status, requestMagicLink, loginWithPassword } = useSession();
  const [mode, setMode] = useState<Mode>('link');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'authenticated') return <Navigate to="/" replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'link') {
        await requestMagicLink(email.trim());
        setSent(true);
      } else {
        await loginWithPassword(email.trim(), password);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) setError(t('auth.badCredentials'));
      else setError(cause instanceof Error ? cause.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          Sunseve <span className="sub">/ {t('brand.sub')}</span>
        </div>
        <div>
          <h1>{t('auth.requestTitle')}</h1>
          <p className="lead">{mode === 'link' ? t('auth.requestLead') : t('auth.setPasswordLead')}</p>
        </div>

        {sent ? (
          <div className="notice ok" role="status">{t('auth.sent')}</div>
        ) : (
          <form className="od-stack" style={{ '--od-gap': '12px' } as React.CSSProperties} onSubmit={submit} noValidate>
            <div className="f2">
              <label htmlFor="loginEmail">{t('auth.email')}</label>
              <input
                id="loginEmail"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            {mode === 'password' ? (
              <div className="f2">
                <label htmlFor="loginPassword">{t('auth.password')}</label>
                <input
                  id="loginPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
            ) : null}
            {error ? <p className="field-error" role="alert" style={{ padding: 0 }}>{error}</p> : null}
            <button type="submit" className="btn btn-primary" disabled={busy || !email}>
              <Icon name={mode === 'link' ? 'share' : 'lock'} />
              {busy ? (mode === 'link' ? t('auth.sending') : t('auth.signingIn')) : mode === 'link' ? t('auth.sendLink') : t('auth.signIn')}
            </button>
          </form>
        )}

        <p className="auth-alt">
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'link' ? 'password' : 'link');
              setError(null);
              setSent(false);
            }}
          >
            {mode === 'link' ? t('auth.usePassword') : t('auth.useMagicLink')}
          </button>
        </p>
        <p className="auth-alt" style={{ fontSize: 'var(--text-xs)' }}>{t('auth.inviteOnly')}</p>
      </div>
    </div>
  );
}
