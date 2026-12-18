import { Navigate, Route, Routes } from 'react-router-dom';
import { useI18n } from './lib/i18n';
import { useSession } from './lib/session';
import { Dashboard } from './pages/Dashboard';
import { Datatypes } from './pages/Datatypes';
import { Login } from './pages/Login';
import { SetPassword } from './pages/SetPassword';
import { Verify } from './pages/Verify';
import { Workspace } from './pages/Workspace';

function Booting() {
  const { t } = useI18n();
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          Sunseve
        </div>
        <p className="lead mono" role="status">
          {t('common.loading')}
        </p>
      </div>
    </div>
  );
}

function Guard({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  if (status === 'loading') return <Booting />;
  if (status === 'anonymous') return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/auth/verify" element={<Verify />} />
      <Route
        path="/set-password"
        element={
          <Guard>
            <SetPassword />
          </Guard>
        }
      />
      <Route
        path="/"
        element={
          <Guard>
            <Dashboard />
          </Guard>
        }
      />
      {/* Client routes stay off the API paths: GET /events/:id belongs to the
          API, so the workspace lives at /workspace/:id. */}
      <Route
        path="/workspace"
        element={
          <Guard>
            <Workspace />
          </Guard>
        }
      />
      <Route
        path="/workspace/:id"
        element={
          <Guard>
            <Workspace />
          </Guard>
        }
      />
      <Route
        path="/admin/datatypes"
        element={
          <Guard>
            <Datatypes />
          </Guard>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
