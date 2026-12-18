// Landing page for magic links: /auth/verify?token=...
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

export function Verify() {
  const { t } = useI18n();
  const { verifyMagicLink } = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError(t('auth.verifyFailed'));
      return;
    }
    let active = true;
    (async () => {
      try {
        await verifyMagicLink(token);
        if (active) navigate('/', { replace: true });
      } catch {
        if (active) setError(t('auth.verifyFailed'));
      }
    })();
    return () => {
      active = false;
    };
  }, [token, verifyMagicLink, navigate, t]);

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          Sunseve <span className="sub">/ {t('brand.sub')}</span>
        </div>
        {error ? (
          <>
            <div className="notice bad" role="alert">{error}</div>
            <p className="auth-alt">
              <Link to="/login">{t('auth.backToSignIn')}</Link>
            </p>
          </>
        ) : (
          <p className="lead mono" role="status">{t('auth.verifying')}</p>
        )}
      </div>
    </div>
  );
}
