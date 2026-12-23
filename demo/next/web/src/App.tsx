import { useCallback, useEffect, useMemo, useState } from 'react';
import { FRAMEWORK } from '../../demo.ts';
import { ApiError, request, session, type Profile } from './api.ts';
import { SessionContext, toApiError, useSession } from './hooks.ts';
import { ACCESS_NAV, DASHBOARD, PRODUCT_NAV, type NavItem } from './nav.ts';
import { AuditLogs } from './pages/AuditLogs.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Features } from './pages/Features.tsx';
import { Records } from './pages/Records.tsx';
import { Roles } from './pages/Roles.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { UserAccounts } from './pages/UserAccounts.tsx';

const readPath = () => location.hash.replace(/^#\/?/, '');

function usePath() {
  const [path, setPath] = useState(readPath);
  useEffect(() => {
    const update = () => setPath(readPath());
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return path;
}

function Page({ path }: { path: string }) {
  const records = PRODUCT_NAV.find((item) => item.path === path);
  if (records) return <Records key={path} page={records} />;
  switch (path) {
    case '':
      return <Dashboard />;
    case 'users':
      return <UserAccounts />;
    case 'roles':
      return <Roles />;
    case 'features':
      return <Features />;
    case 'audit-logs':
      return <AuditLogs />;
    default:
      return (
        <div className="empty">
          <h1>Page not found</h1>
          <a href="#/">Go to the dashboard</a>
        </div>
      );
  }
}

function NavLink({ item, path }: { item: Omit<NavItem, 'feature'>; path: string }) {
  const Icon = item.icon;
  return (
    <a href={`#/${item.path}`} aria-current={item.path === path ? 'page' : undefined}>
      <Icon className={`tone-${item.tone}`} size={18} aria-hidden />
      {item.name}
    </a>
  );
}

function Shell() {
  const { person, access, can, signOut } = useSession();
  const path = usePath();
  const product = PRODUCT_NAV.filter(({ feature }) => can(feature, 'view'));
  const admin = ACCESS_NAV.filter(({ feature }) => can(feature, 'view'));
  return (
    <div className="shell">
      <aside>
        <a className="brand" href="#/">
          <img src="/favicon.svg" alt="" width="24" height="24" />
          Propylon
          <small>{FRAMEWORK}</small>
        </a>
        <nav aria-label="Main">
          <NavLink item={DASHBOARD} path={path} />
          {product.length > 0 && <h2>Workspace</h2>}
          {product.map((item) => (
            <NavLink key={item.path} item={item} path={path} />
          ))}
          {admin.length > 0 && <h2>Access</h2>}
          {admin.map((item) => (
            <NavLink key={item.path} item={item} path={path} />
          ))}
        </nav>
        <div className="account">
          <span>
            <b>{person.name}</b>
            <small>{access.roles.map(({ name }) => name).join(', ') || 'No role'}</small>
          </span>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <Page path={path} />
      </main>
    </div>
  );
}

export function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(session.read() !== null);

  const signOut = useCallback(() => {
    session.clear();
    setProfile(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setProfile(await request<Profile>('GET', 'me'));
      setError(null);
    } catch (cause) {
      const refusal = toApiError(cause);
      // A restarted server has forgotten the session, and a suspended account has lost it.
      if (refusal.status === 401 || refusal.status === 403) signOut();
      else setError(refusal);
    } finally {
      setIsLoading(false);
    }
  }, [signOut]);

  useEffect(() => {
    if (session.read() !== null) void refresh();
  }, [refresh]);

  const value = useMemo(() => profile && { ...profile, refresh, signOut }, [profile, refresh, signOut]);

  if (value) {
    return (
      <SessionContext value={value}>
        <Shell />
      </SessionContext>
    );
  }
  if (isLoading) return <p className="empty">Loading…</p>;
  return <SignIn loadError={error} onSignedIn={refresh} />;
}
