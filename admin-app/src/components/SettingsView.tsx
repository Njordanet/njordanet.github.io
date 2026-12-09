import { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  MessageCircle,
  Save,
  Share2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type { IntegrationsStatus, NotebookSettings } from '../types';
import { formatDateShort } from '../utils/format';

interface SettingsViewProps {
  settings: NotebookSettings;
  integrations: IntegrationsStatus | null;
  oauthNotice?: { ok: boolean; message: string } | null;
  onSettingsUpdated: (next: NotebookSettings) => void;
  onRefreshIntegrations: () => Promise<void>;
}

export function SettingsView({
  settings,
  integrations,
  oauthNotice,
  onSettingsUpdated,
  onRefreshIntegrations,
}: SettingsViewProps) {
  const [form, setForm] = useState<NotebookSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [testingBsky, setTestingBsky] = useState(false);
  const [bskyTestResult, setBskyTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [internalExcluded, setInternalExcluded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('njorda_internal_traffic') === '1';
    } catch {
      return true;
    }
  });

  const handleToggleInternalTraffic = () => {
    const next = !internalExcluded;
    try {
      if (next) {
        window.localStorage.setItem('njorda_internal_traffic', '1');
      } else {
        window.localStorage.removeItem('njorda_internal_traffic');
      }
    } catch {
      // Ignore storage errors
    }
    setInternalExcluded(next);
  };

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await api.updateSettings({
        notebook_title: form.notebook_title,
        notebook_tagline: form.notebook_tagline,
        reply_email: form.reply_email,
        giscus_repo: form.giscus_repo,
        giscus_repo_id: form.giscus_repo_id,
        giscus_category: form.giscus_category,
        giscus_category_id: form.giscus_category_id,
      });
      onSettingsUpdated(res.settings);
      setSaveMessage({ ok: true, text: 'Notebook & Giscus settings saved.' });
    } catch (err) {
      setSaveMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestBluesky = async () => {
    setTestingBsky(true);
    setBskyTestResult(null);
    try {
      const res = await api.testBluesky();
      if (res.ok) {
        setBskyTestResult({
          ok: true,
          text: `Connected as @${res.handle} (${res.did})`,
        });
      } else {
        setBskyTestResult({
          ok: false,
          text: res.error || 'Bluesky connection failed.',
        });
      }
    } catch (err) {
      setBskyTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Bluesky test failed.',
      });
    } finally {
      setTestingBsky(false);
      void onRefreshIntegrations();
    }
  };

  return (
    <div className="nb-cms-stack">
      {oauthNotice && (
        <div
          className={oauthNotice.ok ? 'nb-drawer-feedback-ok' : 'nb-alert-error'}
          style={{ marginBottom: 0 }}
        >
          {oauthNotice.message}
        </div>
      )}

      {/* Notebook Identity & Giscus */}
      <section className="box">
        <div className="box-header box-header--dotgrid">
          <h2>notebook &amp; giscus settings</h2>
          <p className="nb-cms-card-sub">
            Masthead copy, newsletter reply-to address, and GitHub Discussions marginalia.
          </p>
        </div>
        <div className="box-body">
          <form className="nb-cms-form-grid" onSubmit={(e) => void handleSave(e)}>
            <div className="nb-cms-form-row-2">
              <div>
                <label className="nb-cms-label" htmlFor="setTitle">
                  Notebook Title
                </label>
                <input
                  id="setTitle"
                  type="text"
                  className="nb-cms-input"
                  value={form.notebook_title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notebook_title: e.target.value }))
                  }
                  required
                />
              </div>
              <div>
                <label className="nb-cms-label" htmlFor="setReplyEmail">
                  Reply-To Email
                </label>
                <input
                  id="setReplyEmail"
                  type="email"
                  className="nb-cms-input"
                  value={form.reply_email}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, reply_email: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            <div>
              <label className="nb-cms-label" htmlFor="setTagline">
                Masthead Tagline
              </label>
              <input
                id="setTagline"
                type="text"
                className="nb-cms-input"
                value={form.notebook_tagline}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notebook_tagline: e.target.value }))
                }
              />
            </div>

            <div className="nb-cms-form-divider">Giscus Comments</div>

            <div className="nb-cms-form-row-2">
              <div>
                <label className="nb-cms-label" htmlFor="setGiscusRepo">
                  Repository (owner/name)
                </label>
                <input
                  id="setGiscusRepo"
                  type="text"
                  className="nb-cms-input"
                  value={form.giscus_repo}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, giscus_repo: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className="nb-cms-label" htmlFor="setGiscusRepoId">
                  Repository ID
                </label>
                <input
                  id="setGiscusRepoId"
                  type="text"
                  className="nb-cms-input"
                  value={form.giscus_repo_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, giscus_repo_id: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="nb-cms-form-row-2">
              <div>
                <label className="nb-cms-label" htmlFor="setGiscusCat">
                  Discussion Category
                </label>
                <input
                  id="setGiscusCat"
                  type="text"
                  className="nb-cms-input"
                  value={form.giscus_category}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, giscus_category: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className="nb-cms-label" htmlFor="setGiscusCatId">
                  Category ID
                </label>
                <input
                  id="setGiscusCatId"
                  type="text"
                  className="nb-cms-input"
                  value={form.giscus_category_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, giscus_category_id: e.target.value }))
                  }
                />
              </div>
            </div>

            {saveMessage && (
              <div
                className={saveMessage.ok ? 'nb-drawer-feedback-ok' : 'nb-alert-error'}
              >
                {saveMessage.text}
              </div>
            )}

            <div className="nb-cms-form-actions">
              <button type="submit" className="nb-btn-primary nb-cms-btn-sm" disabled={saving}>
                {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                <span>{saving ? 'Saving…' : 'Save Settings'}</span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Integrations Status */}
      <section className="box">
        <div className="box-header">
          <h2>integrations &amp; syndication</h2>
        </div>
        <div className="box-body">
          <div className="nb-integrations-grid">
            {/* Apple Auth */}
            <div className="nb-integration-card">
              <div className="nb-integration-head">
                <span className="nb-integration-title">
                  <ShieldCheck size={16} /> Sign in with Apple
                </span>
                <span
                  className={`nb-integration-pill ${
                    integrations?.appleConfigured ? 'is-ok' : 'is-warn'
                  }`}
                >
                  {integrations?.appleConfigured ? (
                    <>
                      <CheckCircle2 size={12} /> Configured
                    </>
                  ) : (
                    <>
                      <XCircle size={12} /> Not set
                    </>
                  )}
                </span>
              </div>
              <p className="nb-integration-desc">
                Owner-only authentication gated by <code>APPLE_ALLOWED_SUB</code>.
                {integrations?.devAuthBypass
                  ? ' Local dev bypass is active on localhost.'
                  : ''}
              </p>
            </div>

            {/* Resend */}
            <div className="nb-integration-card">
              <div className="nb-integration-head">
                <span className="nb-integration-title">
                  <Mail size={16} /> Resend Newsletter
                </span>
                <span
                  className={`nb-integration-pill ${
                    integrations?.resendConfigured && integrations?.resendAudienceConfigured
                      ? 'is-ok'
                      : 'is-warn'
                  }`}
                >
                  {integrations?.resendConfigured && integrations?.resendAudienceConfigured ? (
                    <>
                      <CheckCircle2 size={12} /> Ready
                    </>
                  ) : integrations?.resendConfigured ? (
                    <>
                      <KeyRound size={12} /> Missing Audience ID
                    </>
                  ) : (
                    <>
                      <XCircle size={12} /> Not configured
                    </>
                  )}
                </span>
              </div>
              <p className="nb-integration-desc">
                Powers double opt-in confirmations, test emails, and subscriber broadcasts.
              </p>
            </div>

            {/* Bluesky */}
            <div className="nb-integration-card">
              <div className="nb-integration-head">
                <span className="nb-integration-title">
                  <Share2 size={16} /> Bluesky (AT Protocol)
                </span>
                <span
                  className={`nb-integration-pill ${
                    integrations?.blueskyConfigured ? 'is-ok' : 'is-warn'
                  }`}
                >
                  {integrations?.blueskyConfigured ? (
                    <>
                      <CheckCircle2 size={12} /> @{integrations.blueskyHandle}
                    </>
                  ) : (
                    <>
                      <XCircle size={12} /> Not configured
                    </>
                  )}
                </span>
              </div>
              <p className="nb-integration-desc">
                Automatically attaches link preview cards and cover thumbnails from R2.
              </p>
              <div className="nb-integration-actions">
                <button
                  type="button"
                  className="nb-btn-secondary nb-cms-btn-xs"
                  onClick={() => void handleTestBluesky()}
                  disabled={testingBsky || !integrations?.blueskyConfigured}
                >
                  {testingBsky ? <Loader2 size={12} className="spin" /> : null}
                  <span>{testingBsky ? 'Testing…' : 'Test Bluesky Connection'}</span>
                </button>
              </div>
              {bskyTestResult && (
                <div
                  className={
                    bskyTestResult.ok ? 'nb-drawer-feedback-ok' : 'nb-alert-error'
                  }
                  style={{ marginTop: 10, marginBottom: 0 }}
                >
                  {bskyTestResult.text}
                </div>
              )}
            </div>

            {/* Threads */}
            <div className="nb-integration-card">
              <div className="nb-integration-head">
                <span className="nb-integration-title">
                  <MessageCircle size={16} /> Meta Threads
                </span>
                <span
                  className={`nb-integration-pill ${
                    integrations?.threadsConnected ? 'is-ok' : 'is-warn'
                  }`}
                >
                  {integrations?.threadsConnected ? (
                    <>
                      <CheckCircle2 size={12} /> @{integrations.threadsUsername || 'connected'}
                    </>
                  ) : (
                    <>
                      <XCircle size={12} /> Not connected
                    </>
                  )}
                </span>
              </div>
              <p className="nb-integration-desc">
                {integrations?.threadsConnected && integrations.threadsTokenExpiresAt
                  ? `Long-lived token expires ${formatDateShort(integrations.threadsTokenExpiresAt)} (auto-refreshed weekly).`
                  : 'Connect your Meta Threads account via 1-click OAuth to cross-post essays.'}
              </p>
              <div className="nb-integration-actions">
                {integrations?.threadsAppConfigured ? (
                  <a
                    href={api.getThreadsStartUrl()}
                    className="nb-btn-primary nb-cms-btn-xs"
                  >
                    <ExternalLink size={12} />
                    <span>
                      {integrations.threadsConnected
                        ? 'Reconnect Threads'
                        : 'Connect Threads'}
                    </span>
                  </a>
                ) : (
                  <span className="nb-cms-hint" style={{ margin: 0 }}>
                    Set <code>THREADS_APP_ID</code> &amp; <code>THREADS_APP_SECRET</code> secrets to
                    enable OAuth.
                  </span>
                )}
              </div>
            </div>

            {/* Google Analytics 4 */}
            <div className="nb-integration-card">
              <div className="nb-integration-head">
                <span className="nb-integration-title">
                  <BarChart3 size={16} /> Google Analytics 4
                </span>
                <span
                  className={`nb-integration-pill ${
                    integrations?.analytics?.configured ? 'is-ok' : 'is-warn'
                  }`}
                >
                  {integrations?.analytics?.configured ? (
                    <>
                      <CheckCircle2 size={12} /> {integrations.analytics.measurementId}
                    </>
                  ) : (
                    <>
                      <XCircle size={12} /> Not configured
                    </>
                  )}
                </span>
              </div>
              <p className="nb-integration-desc">
                First-party proxy via Cloudflare Google Tag Gateway (
                <code>{integrations?.analytics?.gatewayPath || '/metrics'}</code>). Excludes{' '}
                <code>/blog/admin</code>, previews, and <code>/plex.html</code>.
              </p>
              <div className="nb-integration-actions">
                <button
                  type="button"
                  className="nb-btn-secondary nb-cms-btn-xs"
                  onClick={handleToggleInternalTraffic}
                >
                  <span>
                    {internalExcluded
                      ? 'Internal Traffic Excluded (This Browser)'
                      : 'Exclude This Browser as Internal'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
