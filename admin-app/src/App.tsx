import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  FileText,
  FolderOpen,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { api } from './api';
import { CategoriesView } from './components/CategoriesView';
import { PostEditor } from './components/PostEditor';
import { PostsDashboard } from './components/PostsDashboard';
import { SettingsView } from './components/SettingsView';
import { SubscribersView } from './components/SubscribersView';
import type {
  AdminSession,
  IntegrationsStatus,
  NotebookSettings,
  PostRecord,
  TagRecord,
} from './types';

type RouteState =
  | { view: 'posts' }
  | { view: 'new' }
  | { view: 'edit'; postId: string; mode: 'write' | 'markdown' | 'preview' }
  | { view: 'categories' }
  | { view: 'subscribers' }
  | { view: 'settings' };

const DEFAULT_SETTINGS: NotebookSettings = {
  notebook_title: "Njorda's Notebook",
  notebook_tagline: 'notebook.open // essays, field notes & builds',
  reply_email: 'nick@njorda.net',
  giscus_repo: '',
  giscus_repo_id: '',
  giscus_category: 'General',
  giscus_category_id: '',
};

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('njorda_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage errors
  }
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}

function parseHashRoute(hashRaw: string, searchRaw: string): RouteState {
  const hash = (hashRaw || '').replace(/^#/, '');
  const [pathPart, queryPart] = hash.split('?');
  const cleanPath = (pathPart || '/').replace(/\/+$/, '') || '/';
  const hashParams = new URLSearchParams(queryPart || '');
  const modeParam = hashParams.get('mode');
  const initialMode: 'write' | 'markdown' | 'preview' =
    modeParam === 'preview' || modeParam === 'markdown' ? modeParam : 'write';

  if (cleanPath === '/new') return { view: 'new' };
  if (cleanPath.startsWith('/edit/')) {
    const id = decodeURIComponent(cleanPath.slice('/edit/'.length));
    if (id) return { view: 'edit', postId: id, mode: initialMode };
  }
  if (cleanPath === '/categories') return { view: 'categories' };
  if (cleanPath === '/subscribers') return { view: 'subscribers' };
  if (cleanPath === '/settings') return { view: 'settings' };

  if (cleanPath === '/' || !cleanPath) {
    const searchParams = new URLSearchParams(searchRaw || '');
    if (searchParams.get('tab') === 'settings') {
      return { view: 'settings' };
    }
  }

  return { view: 'posts' };
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [route, setRoute] = useState<RouteState>(() =>
    parseHashRoute(window.location.hash, window.location.search)
  );

  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [settings, setSettings] = useState<NotebookSettings>(DEFAULT_SETTINGS);
  const [integrations, setIntegrations] = useState<IntegrationsStatus | null>(null);
  const [confirmedCount, setConfirmedCount] = useState<number | null>(null);
  const [oauthNotice, setOauthNotice] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  // Sync theme to documentElement + localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('njorda_theme', theme);
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('njorda:theme-change', { detail: { theme } }));
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Hash navigation listener
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash, window.location.search));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Redirect to login gate if session expires mid-session
  useEffect(() => {
    const onUnauthorized = () => {
      window.location.assign('/blog/admin');
    };
    window.addEventListener('njorda:unauthorized', onUnauthorized);
    return () => window.removeEventListener('njorda:unauthorized', onUnauthorized);
  }, []);

  const refreshTags = useCallback(async () => {
    const res = await api.listTags();
    setTags(res.tags);
  }, []);

  const refreshIntegrations = useCallback(async () => {
    const status = await api.getIntegrationsStatus();
    setIntegrations(status);
  }, []);

  // Bootstrap studio data
  useEffect(() => {
    let cancelled = false;

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('threads') === 'connected') {
      setOauthNotice({ ok: true, message: 'Meta Threads account connected successfully.' });
    } else if (searchParams.get('threads_error')) {
      setOauthNotice({
        ok: false,
        message: `Threads connection failed: ${searchParams.get('threads_error')}`,
      });
    }

    void Promise.all([
      api.getAuthMe(),
      api.listTags(),
      api.getSettings(),
      api.getIntegrationsStatus(),
      api.listSubscribers(),
    ])
      .then(([meRes, tagsRes, settingsRes, intRes, subsRes]) => {
        if (cancelled) return;
        if (!meRes.authenticated) {
          window.location.assign('/blog/admin');
          return;
        }
        setSession(meRes.session);
        setTags(tagsRes.tags);
        setSettings(settingsRes.settings);
        setIntegrations(intRes);
        setConfirmedCount(subsRes.counts.confirmed);
      })
      .catch((err) => {
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : 'Failed to load Studio.');
      })
      .finally(() => {
        if (!cancelled) setBootingFalse();
      });

    function setBootingFalse() {
      setBootstrapping(false);
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const navigate = (hash: string) => {
    window.location.hash = hash;
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      window.location.assign('/blog/admin');
    }
  };

  const isPostsActive = route.view === 'posts';
  const isNewActive = route.view === 'new';
  const isCategoriesActive = route.view === 'categories';
  const isSubscribersActive = route.view === 'subscribers';
  const isSettingsActive = route.view === 'settings';

  return (
    <div className="nb-studio-page">
      {/* Studio Masthead & Top Bar */}
      <header className="box nb-studio-topbar">
        <div className="box-header box-header--dotgrid nb-studio-header-row">
          <div className="nb-studio-brand">
            <a
              href="#/"
              className="nb-studio-title"
              onClick={(e) => {
                e.preventDefault();
                navigate('#/');
              }}
            >
              {settings.notebook_title || "Njorda's Notebook"}
            </a>
            <span className="nb-admin-badge">Studio</span>
            {session?.name && (
              <span className="nb-studio-author">{session.name}</span>
            )}
          </div>

          <div className="nb-studio-utility">
            <a
              href="/blog"
              target="_blank"
              rel="noopener noreferrer"
              className="nb-btn-secondary nb-cms-btn-xs"
              title="View public notebook"
            >
              <BookOpen size={13} />
              <span>View Blog</span>
            </a>

            <button
              type="button"
              className="nb-studio-theme-btn"
              onClick={toggleTheme}
              title={
                theme === 'dark' ? 'Switch to warm daylight' : 'Switch to cozy midnight'
              }
              aria-label={
                theme === 'dark' ? 'Switch to warm daylight' : 'Switch to cozy midnight'
              }
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              type="button"
              className="nb-btn-secondary nb-cms-btn-xs"
              onClick={() => void handleLogout()}
              title="Sign out"
            >
              <LogOut size={13} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Studio Navigation Tabs */}
        <nav className="nb-studio-nav" aria-label="CMS navigation">
          <button
            type="button"
            className={`nb-studio-nav-btn${isPostsActive ? ' active' : ''}`}
            onClick={() => navigate('#/')}
          >
            <FileText size={14} />
            <span>Entries</span>
          </button>
          <button
            type="button"
            className={`nb-studio-nav-btn${isCategoriesActive ? ' active' : ''}`}
            onClick={() => navigate('#/categories')}
          >
            <FolderOpen size={14} />
            <span>Categories</span>
          </button>
          <button
            type="button"
            className={`nb-studio-nav-btn${isSubscribersActive ? ' active' : ''}`}
            onClick={() => navigate('#/subscribers')}
          >
            <Users size={14} />
            <span>Subscribers</span>
            {confirmedCount !== null && (
              <span className="nb-studio-nav-count">{confirmedCount}</span>
            )}
          </button>
          <button
            type="button"
            className={`nb-studio-nav-btn${isSettingsActive ? ' active' : ''}`}
            onClick={() => navigate('#/settings')}
          >
            <Settings size={14} />
            <span>Settings</span>
          </button>
          <button
            type="button"
            className={`nb-studio-nav-btn nb-studio-nav-btn--cta${isNewActive ? ' active' : ''}`}
            onClick={() => navigate('#/new')}
          >
            <Plus size={14} />
            <span>New Entry</span>
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="nb-studio-main">
        {bootstrapping ? (
          <div className="nb-empty-state">
            <Loader2 size={20} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
            Opening Njorda&rsquo;s Notebook Studio…
          </div>
        ) : bootError ? (
          <div className="box">
            <div className="box-body">
              <div className="nb-alert-error">{bootError}</div>
              <button
                type="button"
                className="nb-btn-primary"
                onClick={() => window.location.reload()}
              >
                Retry
              </button>
            </div>
          </div>
        ) : route.view === 'posts' ? (
          <PostsDashboard
            tags={tags}
            onNewPost={() => navigate('#/new')}
            onEditPost={(id, mode) =>
              navigate(mode && mode !== 'write' ? `#/edit/${id}?mode=${mode}` : `#/edit/${id}`)
            }
          />
        ) : route.view === 'new' || route.view === 'edit' ? (
          <PostEditor
            postId={route.view === 'edit' ? route.postId : null}
            initialMode={route.view === 'edit' ? route.mode : 'write'}
            tags={tags}
            settings={settings}
            integrations={integrations}
            confirmedCount={confirmedCount}
            theme={theme}
            onBack={() => navigate('#/')}
            onPostCreated={(created: PostRecord) => {
              navigate(`#/edit/${created.id}`);
            }}
            onTagCreated={(tag) => {
              setTags((prev) =>
                [...prev, tag].sort((a, b) => a.name.localeCompare(b.name))
              );
            }}
            onGoToSettings={() => navigate('#/settings')}
          />
        ) : route.view === 'categories' ? (
          <CategoriesView tags={tags} onRefreshTags={refreshTags} />
        ) : route.view === 'subscribers' ? (
          <SubscribersView onConfirmedCountChange={setConfirmedCount} />
        ) : (
          <SettingsView
            settings={settings}
            integrations={integrations}
            oauthNotice={oauthNotice}
            onSettingsUpdated={setSettings}
            onRefreshIntegrations={refreshIntegrations}
          />
        )}
      </main>
    </div>
  );
}
