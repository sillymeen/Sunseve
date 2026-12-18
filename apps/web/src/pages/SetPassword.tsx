// Optional set-password screen for a signed-in user.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { Topbar } from '../components/Topbar';
import { useToast } from '../components/ui';

export function SetPassword() {
  const { t } = useI18n();
  const { user, setPassword } = useSession();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [password, setPasswordValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await setPassword(password);
      notify(t('auth.passwordSaved'));
      setPasswordValue('');
      navigate('/');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar active="none" />
      <div className="dash-wrap">
        <div className="dash-head">
          <div>
            <h1>{t('auth.setPasswordTitle')}</h1>
            <p>{t('auth.setPasswordLead')}</p>
          </div>
        </div>
        <form className="od-stack" style={{ '--od-gap': '12px', maxWidth: 380 } as React.CSSProperties} onSubmit={submit}>
          <div className="f2">
            <label htmlFor="newPassword">{t('auth.newPassword')}</label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPasswordValue(event.target.value)}
            />
          </div>
          {error ? <p className="field-error" role="alert" style={{ padding: 0 }}>{error}</p> : null}
          <button type="submit" className="btn btn-primary" disabled={busy || password.length < 8}>
            {t('auth.savePassword')}
          </button>
          {user?.hasPassword ? (
            <p className="mono" style={{ color: 'var(--color-faint)' }}>
              This replaces the current password.
            </p>
          ) : null}
        </form>
      </div>
    </>
  );
}
