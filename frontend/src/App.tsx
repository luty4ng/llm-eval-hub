import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  type GuestPublic,
  type MeResp,
  type PublicAuthConfig,
  type UserPublic,
} from './api';
import { AuthModal } from './components/AuthModal';
import { CreateTopicModal } from './components/CreateTopicModal';
import { McpGuideModal } from './components/McpGuideModal';
import { Navbar } from './components/Navbar';
import { AdminPage } from './pages/AdminPage';
import { ExplorePage } from './pages/ExplorePage';
import { InstancePage } from './pages/InstancePage';
import { ModelViewPage } from './pages/ModelViewPage';
import { SettingsPage } from './pages/SettingsPage';
import { DashboardPage, type DashboardView } from './pages/DashboardPage';
import { EditInstancePage } from './pages/EditInstancePage';
import { EditTopicPage } from './pages/EditTopicPage';
import {
  applyThemeConfig,
  loadThemeConfig,
  saveThemeConfig,
  type ThemeConfig,
} from './theme';

type Route =
  | { page: 'explore' }
  | { page: 'topic'; slug: string }
  | { page: 'models'; model: string | null }
  | { page: 'instance'; id: string }
  | { page: 'edit-instance'; id: string }
  | { page: 'edit-topic'; slug: string }
  | { page: 'dashboard'; view: DashboardView }
  | { page: 'settings' }
  | { page: 'admin' };

function decodeSeg(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function parseRoute(pathname: string): Route {
  if (/^\/admin\/?$/.test(pathname)) return { page: 'admin' };
  if (/^\/settings\/?$/.test(pathname)) return { page: 'settings' };
  if (/^\/dashboard\/?$/.test(pathname)) return { page: 'dashboard', view: 'instances' };
  if (/^\/dashboard\/topics\/?$/.test(pathname)) return { page: 'dashboard', view: 'topics' };
  const editMatch = /^\/instances\/([^/]+)\/edit\/?$/.exec(pathname);
  if (editMatch) return { page: 'edit-instance', id: decodeSeg(editMatch[1]) };
  const modelMatch = /^\/models\/([^/]+)\/?$/.exec(pathname);
  if (modelMatch) return { page: 'models', model: decodeSeg(modelMatch[1]) };
  if (/^\/models\/?$/.test(pathname)) return { page: 'models', model: null };
  const instMatch = /^\/(?:t\/[^/]+\/)?instances\/([^/]+)\/?$/.exec(pathname);
  if (instMatch) return { page: 'instance', id: decodeSeg(instMatch[1]) };
  const topicEditMatch = /^\/t\/([^/]+)\/edit\/?$/.exec(pathname);
  if (topicEditMatch) return { page: 'edit-topic', slug: decodeSeg(topicEditMatch[1]) };
  const topicMatch = /^\/t\/([^/]+)\/?$/.exec(pathname);
  if (topicMatch) return { page: 'topic', slug: decodeSeg(topicMatch[1]) };
  return { page: 'explore' };
}

const DEFAULT_AUTH_CONFIG: PublicAuthConfig = {
  github_enabled: false,
  github_allow_registration: true,
  github_allowed_org: '',
};

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(() => loadThemeConfig());
  const [user, setUser] = useState<UserPublic | null>(null);
  const [guest, setGuest] = useState<GuestPublic | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authConfig, setAuthConfig] = useState<PublicAuthConfig>(DEFAULT_AUTH_CONFIG);
  const [searchQuery, setSearchQuery] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [showCreateTopic, setShowCreateTopic] = useState(false);
  const [showMcpGuide, setShowMcpGuide] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    applyThemeConfig(themeConfig);
    saveThemeConfig(themeConfig);
  }, [themeConfig]);

  const updateThemeConfig = useCallback((patch: Partial<ThemeConfig>) => {
    setThemeConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const navigate = useCallback((path: string, replace = false) => {
    if (window.location.pathname !== path) {
      if (replace) window.history.replaceState(null, '', path);
      else window.history.pushState(null, '', path);
    }
    setRoute(parseRoute(path));
    window.scrollTo({ top: 0 });
  }, []);

  const refreshMe = useCallback(() => {
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setGuest(res.guest);
      })
      .catch(() => {})
      .finally(() => setAuthLoading(false));
  }, []);

  const refreshAuthConfig = useCallback(() => {
    api
      .authConfig()
      .then(setAuthConfig)
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshMe();
    refreshAuthConfig();
  }, [refreshMe, refreshAuthConfig]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    const ok = params.get('auth_ok');
    if (err || ok) {
      setBanner(err ? { kind: 'error', text: err } : { kind: 'ok', text: ok! });
      params.delete('auth_error');
      params.delete('auth_ok');
      const rest = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  async function handleLogout() {
    try {
      const res = await api.logout();
      setUser(res.user);
      setGuest(res.guest);
      if (route.page === 'admin') navigate('/');
      setRefreshKey((k) => k + 1);
    } catch {
      setBanner({ kind: 'error', text: '退出登录失败，请重试' });
    }
  }

  function handleAuthSuccess(res: MeResp) {
    setUser(res.user);
    setGuest(res.guest);
    setRefreshKey((k) => k + 1);
    if (res.claimed_count > 0) {
      setBanner({
        kind: 'ok',
        text: `登录成功。已自动将你此前游客身份下的 ${res.claimed_count} 条记录绑定到当前账号。`,
      });
    } else if (res.user) {
      setBanner({
        kind: 'ok',
        text: `已登录 ${res.user.display_name}${res.user.is_founder ? '（创建者权限已开启）' : res.user.is_admin ? '（管理员拖拽调级权限已开启）' : ''}。`,
      });
    }
  }

  const requiresLogin = route.page === 'admin' || route.page === 'dashboard' || route.page === 'edit-instance';

  return (
    <div className="app-shell flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink">
      <Navbar
        user={user}
        guest={guest}
        activeView={
          route.page === 'models' ? 'models' :
          route.page === 'explore' || route.page === 'topic' ? 'topics' :
          ['dashboard', 'edit-instance', 'edit-topic'].includes(route.page) ? 'dashboard' : 'other'
        }
        themeMode={themeConfig.mode}
        onToggleThemeMode={() =>
          updateThemeConfig({ mode: themeConfig.mode === 'dark' ? 'light' : 'dark' })
        }
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (route.page !== 'explore' && route.page !== 'topic' && route.page !== 'models') {
            navigate('/');
          }
        }}
        onNavigate={navigate}
        onOpenAuth={(m) => setAuthMode(m)}
        onOpenCreateTopic={() => setShowCreateTopic(true)}
        onOpenMcpGuide={() => setShowMcpGuide(true)}
        onLogout={handleLogout}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-top-toast="true"
          className="fixed left-1/2 top-[68px] z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-md border border-ok-border bg-surface px-4 py-2 text-xs font-semibold text-ok-ink shadow-xl"
        >
          <span>{toast}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setToast(null)}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-ink-3 hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      {banner && (
        <div className="mx-auto w-full max-w-[1200px] px-4 pt-4 sm:px-6">
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-center justify-between gap-3 rounded-md border px-4 py-2.5 text-xs font-medium ${
              banner.kind === 'error'
                ? 'border-err-border bg-err-bg text-err-ink'
                : 'border-ok-border bg-ok-bg text-ok-ink'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="关闭提示"
              className="inline-flex h-8 w-8 items-center justify-center rounded font-bold hover:bg-surface/40"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {(route.page === 'explore' || route.page === 'topic') && (
        <ExplorePage
          selectedSlug={route.page === 'topic' ? route.slug : null}
          searchQuery={searchQuery}
          refreshKey={refreshKey}
          user={user}
          guest={guest}
          onSelectTopic={(slug) => {
            const targetPath = `/t/${slug}`;
            if (window.location.pathname !== targetPath) {
              window.history.replaceState(null, '', targetPath);
            }
            setRoute({ page: 'topic', slug });
          }}
          onOpenInstance={(id) => navigate(`/instances/${id}`)}
          onEditTopic={(slug) => navigate('/t/' + encodeURIComponent(slug) + '/edit')}
          onOpenCreateTopic={() => setShowCreateTopic(true)}
          onActorMayHaveChanged={refreshMe}
          onToast={showToast}
        />
      )}

      {route.page === 'models' && (
        <ModelViewPage
          selectedModel={route.model}
          searchQuery={searchQuery}
          refreshKey={refreshKey}
          onSelectModel={(modelName) => {
            const targetPath = modelName ? `/models/${encodeURIComponent(modelName)}` : '/models';
            if (window.location.pathname !== targetPath) {
              window.history.replaceState(null, '', targetPath);
            }
            setRoute({ page: 'models', model: modelName });
          }}
          onOpenTopic={(slug) => navigate(`/t/${slug}`)}
          onOpenInstance={(id) => navigate(`/instances/${id}`)}
        />
      )}

      {route.page === 'instance' && (
        <InstancePage
          key={route.id}
          instanceId={route.id}
          user={user}
          guest={guest}
          refreshKey={refreshKey}
          onNavigate={navigate}
          onOpenMcpGuide={() => setShowMcpGuide(true)}
          onActorMayHaveChanged={refreshMe}
        />
      )}

      {route.page === 'settings' && (
        <SettingsPage
          user={user}
          authConfig={authConfig}
          themeConfig={themeConfig}
          onUpdateTheme={updateThemeConfig}
          onNavigate={navigate}
          onUserUpdated={setUser}
          onOpenAuth={(m) => setAuthMode(m)}
        />
      )}

      {route.page === 'dashboard' && user && (
        <DashboardPage key={user.id + ':' + route.view} view={route.view}
          onNavigate={navigate} onCreateTopic={() => setShowCreateTopic(true)} />
      )}

      {route.page === 'edit-instance' && user && (
        <EditInstancePage key={user.id + ':' + route.id} id={route.id} onNavigate={navigate} />
      )}

      {route.page === 'edit-topic' && (
        <EditTopicPage key={route.slug + ':' + (user?.id ?? guest?.id ?? '')}
          slug={route.slug} onNavigate={navigate} />
      )}

      {requiresLogin && !user && (
        <main className="mx-auto max-w-2xl px-4 py-16 text-center">
          {authLoading ? (
            <p role="status" className="text-sm text-ink-2">
              正在确认登录状态...
            </p>
          ) : (
            <>
              <h1 className="font-display text-xl font-bold text-ink">请先登录后继续</h1>
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className="mt-4 min-h-11 rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
              >
                登录账号
              </button>
            </>
          )}
        </main>
      )}

      {route.page === 'admin' &&
        user &&
        (user.is_admin ? (
          <AdminPage
            user={user}
            onNavigate={navigate}
            onSettingsSaved={refreshAuthConfig}
          />
        ) : (
          <main className="mx-auto max-w-2xl px-4 py-16 text-center text-sm font-semibold text-err-ink">
            仅管理员账号可访问此页面。
          </main>
        ))}

      <footer className="mt-auto border-t border-line bg-surface py-5">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 text-xs text-ink-3 sm:px-6">
          <span className="font-semibold text-ink-2">从夯到拉，大模型测评</span>
          <span className="font-mono-num">Rust / Poem / SQLx / rmcp / React / Vite</span>
        </div>
      </footer>

      {authMode && (
        <AuthModal
          initialMode={authMode}
          authConfig={authConfig}
          guest={guest}
          onClose={() => setAuthMode(null)}
          onSuccess={handleAuthSuccess}
        />
      )}

      {showCreateTopic && (
        <CreateTopicModal
          user={user}
          guest={guest}
          onClose={() => setShowCreateTopic(false)}
          onCreated={(topic) => {
            refreshMe();
            setRefreshKey((k) => k + 1);
            navigate(`/t/${topic.slug}`);
          }}
        />
      )}

      {showMcpGuide && (
        <McpGuideModal
          onClose={() => setShowMcpGuide(false)}
          onOpenSettings={() => {
            setShowMcpGuide(false);
            navigate('/settings');
          }}
        />
      )}
    </div>
  );
}
