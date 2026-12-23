import { Building2, LifeBuoy, Rocket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, request, session, type MyAccess } from './api.ts';
import { SessionContext, toApiError, useSession } from './hooks.ts';
import { ACCESS_NAV, DASHBOARD, PRODUCT_NAV, type NavItem } from './nav.ts';
import { AuditLogs } from './pages/AuditLogs.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Features } from './pages/Features.tsx';
import { Organizations } from './pages/Organizations.tsx';
import { Records } from './pages/Records.tsx';
import { Releases } from './pages/Releases.tsx';
import { Roles } from './pages/Roles.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { SupportAccess } from './pages/SupportAccess.tsx';
import { UserAccounts } from './pages/UserAccounts.tsx';
import type { Profile, Workspace, WorkspaceList } from './platform.ts';
import './platform.css';

const AUDIT_LOGS = ACCESS_NAV.find(({ path }) => path === 'audit-logs')!;
const PLATFORM_NAV: readonly NavItem[] = [
  { path: '', name: 'Organizations', icon: Building2, tone: 'pink', feature: 'tenants' },
  { path: 'releases', name: 'Releases', icon: Rocket, tone: 'amber', feature: 'platform-features' },
  AUDIT_LOGS,
];
const SUPPORT = { path: 'support', name: 'Support Access', icon: LifeBuoy, tone: 'violet' } as const;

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

function NotFound() {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <a href="#/">Go to the first page</a>
    </div>
  );
}

function PlatformPage({ path }: { path: string }) {
  if (path === '') return <Organizations />;
  if (path === 'releases') return <Releases />;
  if (path === 'audit-logs') return <AuditLogs />;
  return <NotFound />;
}

function TenantPage({ path }: { path: string }) {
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
    case 'support':
      return <SupportAccess />;
    case 'audit-logs':
      return <AuditLogs />;
    default:
      return <NotFound />;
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

function TenantNav({ path }: { path: string }) {
  const { access, can, workspace } = useSession();
  const product = PRODUCT_NAV.filter(({ feature }) => can(feature, 'view'));
  const admin = ACCESS_NAV.filter(({ feature }) => can(feature, 'view'));
  return (
    <>
      <NavLink item={DASHBOARD} path={path} />
      {product.length > 0 && <h2>Workspace</h2>}
      {product.map((item) => (
        <NavLink key={item.path} item={item} path={path} />
      ))}
      {admin.length > 0 && <h2>Access</h2>}
      {admin.map((item) => (
        <NavLink key={item.path} item={item} path={path} />
      ))}
      {access.isSystemAdmin && !workspace.isSuspended && <NavLink item={SUPPORT} path={path} />}
    </>
  );
}

function PlatformNav({ path }: { path: string }) {
  const { can } = useSession();
  return PLATFORM_NAV.filter(({ feature }) => can(feature, 'view')).map((item) => (
    <NavLink key={item.path} item={item} path={path} />
  ));
}

interface ShellProps {
  readonly workspaces: readonly Workspace[];
  readonly onOpen: (base: string) => void;
}

function Shell({ workspaces, onOpen }: ShellProps) {
  const { person, access, workspace, signOut } = useSession();
  const path = usePath();
  return (
    <div className="shell">
      <aside>
        <a className="brand" href="#/">
          <img src="/favicon.svg" alt="" width="24" height="24" />
          Propylon
          <small>Multi-tenant</small>
        </a>
        <label className="field switcher">
          <span>Organization</span>
          <select value={workspace.base} onChange={(event) => onOpen(event.target.value)}>
            {workspaces.map(({ base, name }) => (
              <option key={base} value={base}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label="Main">{workspace.isPlatform ? <PlatformNav path={path} /> : <TenantNav path={path} />}</nav>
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
      {/* The key drops the data of the last organization when the person opens another one. */}
      <main key={workspace.base}>
        {workspace.isSuspended && (
          <p className="refusal" role="status">
            {workspace.name} is suspended. Its data is kept, and nobody can use it until the platform team reactivates
            it.
          </p>
        )}
        {workspace.isPlatform ? <PlatformPage path={path} /> : <TenantPage path={path} />}
      </main>
    </div>
  );
}

async function loadProfile(base: string | null): Promise<Profile> {
  const list = await request<WorkspaceList>('GET', 'workspaces');
  const workspace = list.workspaces.find((candidate) => candidate.base === base) ?? list.workspaces[0] ?? null;
  if (!workspace) return { ...list, workspace, access: null };
  const { access } = await request<{ access: MyAccess }>('GET', `${workspace.base}me`);
  return { ...list, workspace, access };
}

export function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(session.read() !== null);
  const base = profile?.workspace?.base ?? null;

  const signOut = useCallback(() => {
    session.clear();
    setProfile(null);
  }, []);

  const open = useCallback(
    async (next: string | null) => {
      try {
        setProfile(await loadProfile(next));
        setError(null);
      } catch (cause) {
        const refusal = toApiError(cause);
        // A restarted server has forgotten the session.
        if (refusal.status === 401) signOut();
        else setError(refusal);
      } finally {
        setIsLoading(false);
      }
    },
    [signOut],
  );
  const refresh = useCallback(() => open(base), [open, base]);

  useEffect(() => {
    if (session.read() !== null) void open(null);
  }, [open]);

  const value = useMemo(
    () =>
      profile?.workspace && profile.access
        ? { person: profile.person, workspace: profile.workspace, access: profile.access, refresh, signOut }
        : null,
    [profile, refresh, signOut],
  );

  if (profile && value) {
    return (
      <SessionContext value={value}>
        <Shell
          workspaces={profile.workspaces}
          onOpen={(next) => {
            location.hash = '#/';
            void open(next);
          }}
        />
      </SessionContext>
    );
  }
  if (profile) {
    return (
      <main className="sign-in">
        <h1>No organization</h1>
        <p>{profile.person.name} does not belong to an active organization. An administrator can add the account.</p>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </main>
    );
  }
  if (isLoading) return <p className="empty">Loading…</p>;
  return (
    <SignIn
      loadError={error}
      onSignedIn={() => {
        location.hash = '#/';
        return open(null);
      }}
    />
  );
}
