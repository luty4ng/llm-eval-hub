import { useCallback, useEffect, useState } from 'react';
import { api, type GuestPublic, type MeResp, type UserPublic } from './api';
import { AuthModal } from './components/AuthModal';
import { CreateTopicModal } from './components/CreateTopicModal';
import { McpGuideModal } from './components/McpGuideModal';
import { Navbar } from './components/Navbar';
import { AdminPage } from './pages/AdminPage';
import { ExplorePage } from './pages/ExplorePage';
import { InstancePage } from './pages/InstancePage';
import { SettingsPage } from './pages/SettingsPage';
import { TopicPage } from './pages/TopicPage';
import {
  applyThemeConfig,
  loadThemeConfig,
  saveThemeConfig,
  type ThemeConfig,
} from './theme';

type Route =
  | { page: 'explore' }
  | { page: 'topic'; slug: string }
  | { page: 'instance'; id: string }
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
  const instMatch = /^\/(?:t\/[^/]+\/)?instances\/([^/]+)\/?$/.exec(pathname);
  if (instMatch) return { page: 'instance', id: decodeSeg(instMatch[1]) };
  const topicMatch = /^\/t\/([^/]+)\/?$/.exec(pathname);
  if (topicMatch) return { page: 'topic', slug: decodeSeg(topicMatch[1]) };
  return { page: 'explore' };
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(() => loadThemeConfig());
  const [user, setUser] = useState<UserPublic | null>(null);
  const [guest, setGuest] = useState<GuestPublic | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(null);
  const [showCreateTopic, setShowCreateTopic] = useState(false);
  const [showMcpGuide, setShowMcpGuide] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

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

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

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
        text: `已登录 ${res.user.display_name}${res.user.is_admin ? '（管理员拖拽调级权限已开启）' : ''}。`,
      });
    }
  }

  const requiresLogin = route.page === 'admin';

  return (
    <div className="app-shell flex min-h-dvh flex-col overflow-x-clip bg-bg text-ink">
      <Navbar
        user={user}
        guest={guest}
        themeMode={themeConfig.mode}
        onToggleThemeMode={() =>
          updateThemeConfig({ mode: themeConfig.mode === 'dark' ? 'light' : 'dark' })
        }
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (route.page !== 'explore') navigate('/');
        }}
        onNavigate={navigate}
        onOpenAuth={(m) => setAuthMode(m)}
        onOpenCreateTopic={() => setShowCreateTopic(true)}
        onOpenMcpGuide={() => setShowMcpGuide(true)}
        onLogout={handleLogout}
      />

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

      {route.page === 'explore' && (
        <ExplorePage
          searchQuery={searchQuery}
          refreshKey={refreshKey}
          onOpenTopic={(slug) => navigate(`/t/${slug}`)}
          onOpenInstance={(id) => navigate(`/instances/${id}`)}
          onOpenCreateTopic={() => setShowCreateTopic(true)}
          onOpenMcpGuide={() => setShowMcpGuide(true)}
        />
      )}

      {route.page === 'topic' && (
        <TopicPage
          key={route.slug}
          slug={route.slug}
          user={user}
          guest={guest}
          refreshKey={refreshKey}
          onNavigate={navigate}
          onOpenMcpGuide={() => setShowMcpGuide(true)}
          onActorMayHaveChanged={refreshMe}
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
          themeConfig={themeConfig}
          onUpdateTheme={updateThemeConfig}
          onNavigate={navigate}
          onUserUpdated={setUser}
          onOpenAuth={(m) => setAuthMode(m)}
        />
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
          <AdminPage user={user} onNavigate={navigate} />
        ) : (
          <main className="mx-auto max-w-2xl px-4 py-16 text-center text-sm font-semibold text-err-ink">
            仅管理员账号可访问此页面。
          </main>
        ))}

      <footer className="mt-auto border-t border-line bg-surface py-5">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 text-xs text-ink-3 sm:px-6">
          <span className="font-semibold text-ink-2">Eval Hub · 从夯到拉 LLM 实测平台</span>
          <span className="font-mono-num">Rust / Poem / SQLx / rmcp / React / Vite</span>
        </div>
      </footer>

      {authMode && (
        <AuthModal
          initialMode={authMode}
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
