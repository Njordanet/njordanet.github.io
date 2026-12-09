import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  IntegrationsStatus,
  NotebookSettings,
  PostRecord,
  PublishResponse,
} from '../types';
import {
  countGraphemes,
  formatDatePartsUtc,
  formatDateTimeReadable,
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from '../utils/format';

interface PublishDrawerProps {
  isOpen: boolean;
  post: PostRecord | null;
  draftTitle: string;
  draftSubtitle: string;
  draftSlug: string;
  draftPublishedAtLocal: string;
  settings: NotebookSettings;
  integrations: IntegrationsStatus | null;
  confirmedCount: number | null;
  onClose: () => void;
  onEnsureSaved: (publishedAtIsoOverride?: string) => Promise<PostRecord>;
  onPublished: (res: PublishResponse) => void;
  onGoToSettings: () => void;
}

function buildSocialSnippet(
  title: string,
  subtitle: string,
  url: string,
  maxLen: number,
  measure: (s: string) => number
): string {
  const cleanTitle = (title || 'Untitled Entry').trim();
  const cleanSub = (subtitle || '').trim();
  const fullWithSub = cleanSub
    ? `${cleanTitle}\n\n${cleanSub}\n\n${url}`
    : `${cleanTitle}\n\n${url}`;
  if (measure(fullWithSub) <= maxLen) return fullWithSub;

  const titleAndUrl = `${cleanTitle}\n\n${url}`;
  if (measure(titleAndUrl) <= maxLen) return titleAndUrl;

  const suffix = `…\n\n${url}`;
  const budget = Math.max(20, maxLen - measure(suffix));
  return `${cleanTitle.slice(0, budget).trim()}${suffix}`;
}

export function PublishDrawer({
  isOpen,
  post,
  draftTitle,
  draftSubtitle,
  draftSlug,
  draftPublishedAtLocal,
  settings,
  integrations,
  confirmedCount,
  onClose,
  onEnsureSaved,
  onPublished,
  onGoToSettings,
}: PublishDrawerProps) {
  const [publishDateLocal, setPublishDateLocal] = useState(
    draftPublishedAtLocal || toDatetimeLocalValue(null)
  );
  const [sendNewsletter, setSendNewsletter] = useState(false);
  const [newsletterMode, setNewsletterMode] = useState<'full' | 'excerpt'>('full');
  const [testEmail, setTestEmail] = useState(settings.reply_email || '');
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [postToBluesky, setPostToBluesky] = useState(false);
  const [blueskyText, setBlueskyText] = useState('');

  const [postToThreads, setPostToThreads] = useState(false);
  const [threadsText, setThreadsText] = useState('');

  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishOutcome, setPublishOutcome] = useState<PublishResponse | null>(null);

  const targetIso = useMemo(
    () => fromDatetimeLocalValue(publishDateLocal) || new Date().toISOString(),
    [publishDateLocal]
  );

  const targetDateParts = useMemo(() => formatDatePartsUtc(targetIso), [targetIso]);

  const targetPath = `/blog/${targetDateParts.pub_year}/${targetDateParts.pub_month}/${targetDateParts.pub_day}/${draftSlug || post?.slug || 'post'}`;
  const targetFullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${targetPath}` : targetPath;

  useEffect(() => {
    if (!isOpen) return;
    setPublishDateLocal(
      draftPublishedAtLocal || toDatetimeLocalValue(post?.published_at || null)
    );
    setTestEmail(settings.reply_email || '');
    setTestFeedback(null);
    setError(null);
    setPublishOutcome(null);

    const alreadyNewsletter = Boolean(post?.newsletter_sent_at);
    const canResend = Boolean(
      integrations?.resendConfigured && integrations?.resendAudienceConfigured
    );
    setSendNewsletter(canResend && !alreadyNewsletter && post?.status !== 'published');
    setNewsletterMode('full');

    const bskyDefault = buildSocialSnippet(
      draftTitle,
      draftSubtitle,
      targetFullUrl,
      300,
      countGraphemes
    );
    const thDefault = buildSocialSnippet(
      draftTitle,
      draftSubtitle,
      targetFullUrl,
      500,
      (s) => s.length
    );
    setBlueskyText(bskyDefault);
    setThreadsText(thDefault);
    setPostToBluesky(false);
    setPostToThreads(false);
  }, [isOpen]); // Reset cleanly on drawer open

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const bskyGraphemes = countGraphemes(blueskyText);
  const bskyTooLong = postToBluesky && bskyGraphemes > 300;
  const threadsLength = threadsText.length;
  const threadsTooLong = postToThreads && threadsLength > 500;

  const resendReady = Boolean(
    integrations?.resendConfigured && integrations?.resendAudienceConfigured
  );
  const bskyReady = Boolean(integrations?.blueskyConfigured);
  const threadsReady = Boolean(integrations?.threadsConnected);

  const handleSendTest = async () => {
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const saved = await onEnsureSaved(targetIso);
      const res = await api.sendNewsletterTest(saved.id, testEmail.trim() || undefined);
      setTestFeedback({
        ok: true,
        text: res.simulated
          ? `Test email simulated locally for ${res.toEmail} (check worker logs).`
          : `Test email sent to ${res.toEmail}.`,
      });
    } catch (err) {
      setTestFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to send test email.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (bskyTooLong || threadsTooLong) return;
    setPublishing(true);
    setError(null);
    try {
      const saved = await onEnsureSaved(targetIso);
      const res = await api.publishPost(saved.id, {
        publishedAt: targetIso,
        sendNewsletter: sendNewsletter ? newsletterMode : 'none',
        postToBluesky,
        blueskyText: postToBluesky ? blueskyText : undefined,
        postToThreads,
        threadsText: postToThreads ? threadsText : undefined,
      });
      setPublishOutcome(res);
      onPublished(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className="nb-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="publishDrawerTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nb-drawer-panel box">
        <div className="box-header box-header--dotgrid nb-drawer-header">
          <div>
            <h2 id="publishDrawerTitle">
              {post?.status === 'published' ? 'Update & Distribute' : 'Publish Entry'}
            </h2>
            <p className="nb-cms-card-sub" style={{ marginTop: 4 }}>
              {targetPath}
            </p>
          </div>
          <button
            type="button"
            className="nb-node-icon-btn"
            onClick={onClose}
            aria-label="Close publish drawer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="box-body nb-drawer-body">
          {publishOutcome ? (
            <div className="nb-publish-results">
              <div className="nb-publish-success-banner">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Published!</strong> Your entry is now live on Njorda&rsquo;s Notebook.
                </div>
              </div>

              <div className="nb-publish-result-list">
                <div className="nb-publish-result-row">
                  <span className="nb-publish-result-channel">Notebook Permalink</span>
                  <a
                    href={`/blog/${publishOutcome.post.pub_year}/${publishOutcome.post.pub_month}/${publishOutcome.post.pub_day}/${publishOutcome.post.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nb-cms-sync-badge is-linked"
                  >
                    <ExternalLink size={12} />
                    <span>Open entry</span>
                  </a>
                </div>

                <div className="nb-publish-result-row">
                  <span className="nb-publish-result-channel">Newsletter (Resend)</span>
                  <span
                    className={`nb-publish-result-status is-${publishOutcome.results.newsletter.status}`}
                  >
                    {publishOutcome.results.newsletter.status === 'sent'
                      ? `Broadcast sent (${publishOutcome.results.newsletter.broadcastId || 'ok'})`
                      : publishOutcome.results.newsletter.status === 'failed'
                        ? publishOutcome.results.newsletter.error || 'Failed'
                        : 'Skipped'}
                  </span>
                </div>

                <div className="nb-publish-result-row">
                  <span className="nb-publish-result-channel">Bluesky</span>
                  {publishOutcome.results.bluesky.url ? (
                    <a
                      href={publishOutcome.results.bluesky.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nb-cms-sync-badge is-linked"
                    >
                      <ExternalLink size={12} />
                      <span>View post</span>
                    </a>
                  ) : (
                    <span
                      className={`nb-publish-result-status is-${publishOutcome.results.bluesky.status}`}
                    >
                      {publishOutcome.results.bluesky.status === 'failed'
                        ? publishOutcome.results.bluesky.error || 'Failed'
                        : 'Skipped'}
                    </span>
                  )}
                </div>

                <div className="nb-publish-result-row">
                  <span className="nb-publish-result-channel">Threads</span>
                  {publishOutcome.results.threads.url ? (
                    <a
                      href={publishOutcome.results.threads.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nb-cms-sync-badge is-linked"
                    >
                      <ExternalLink size={12} />
                      <span>View post</span>
                    </a>
                  ) : (
                    <span
                      className={`nb-publish-result-status is-${publishOutcome.results.threads.status}`}
                    >
                      {publishOutcome.results.threads.status === 'failed'
                        ? publishOutcome.results.threads.error || 'Failed'
                        : publishOutcome.results.threads.status === 'sent'
                          ? 'Posted'
                          : 'Skipped'}
                    </span>
                  )}
                </div>
              </div>

              <div className="nb-drawer-footer">
                <button type="button" className="nb-btn-primary" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Publish Date */}
              <div className="nb-drawer-section">
                <label className="nb-cms-label" htmlFor="publishDatetimeInput">
                  Publish Date &amp; Time
                </label>
                <input
                  id="publishDatetimeInput"
                  type="datetime-local"
                  className="nb-cms-input"
                  value={publishDateLocal}
                  onChange={(e) => setPublishDateLocal(e.target.value)}
                />
              </div>

              {/* Resend Newsletter Section */}
              <div className="nb-drawer-section nb-drawer-card">
                <div className="nb-drawer-section-head">
                  <label className="nb-cms-checkbox-label">
                    <input
                      type="checkbox"
                      checked={sendNewsletter}
                      disabled={!resendReady}
                      onChange={(e) => setSendNewsletter(e.target.checked)}
                    />
                    <Mail size={15} />
                    <span>Send Newsletter via Resend</span>
                  </label>
                  <span className="nb-category-pill">
                    {confirmedCount !== null
                      ? `${confirmedCount} confirmed`
                      : 'Checking subscribers…'}
                  </span>
                </div>

                {post?.newsletter_sent_at && (
                  <div className="nb-drawer-notice">
                    <AlertCircle size={13} />
                    <span>
                      Already sent on {formatDateTimeReadable(post.newsletter_sent_at)}. Leave
                      unchecked unless you want to send again.
                    </span>
                  </div>
                )}

                {!resendReady && (
                  <p className="nb-cms-hint">
                    Resend broadcast requires <code>RESEND_API_KEY</code> and{' '}
                    <code>RESEND_AUDIENCE_ID</code>. You can still send a test email locally.
                  </p>
                )}

                {sendNewsletter && resendReady && (
                  <div className="nb-drawer-radio-row">
                    <label className="nb-cms-radio-label">
                      <input
                        type="radio"
                        name="newsletterMode"
                        value="full"
                        checked={newsletterMode === 'full'}
                        onChange={() => setNewsletterMode('full')}
                      />
                      <span>Full Post</span>
                    </label>
                    <label className="nb-cms-radio-label">
                      <input
                        type="radio"
                        name="newsletterMode"
                        value="excerpt"
                        checked={newsletterMode === 'excerpt'}
                        onChange={() => setNewsletterMode('excerpt')}
                      />
                      <span>Excerpt + Read More link</span>
                    </label>
                  </div>
                )}

                <div className="nb-drawer-test-row">
                  <input
                    type="email"
                    className="nb-cms-input"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="Test email address…"
                    aria-label="Test email address"
                  />
                  <button
                    type="button"
                    className="nb-btn-secondary nb-cms-btn-sm"
                    onClick={() => void handleSendTest()}
                    disabled={sendingTest}
                  >
                    {sendingTest ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <Send size={13} />
                    )}
                    <span>{sendingTest ? 'Sending…' : 'Send Test Email'}</span>
                  </button>
                </div>

                {testFeedback && (
                  <div
                    className={
                      testFeedback.ok ? 'nb-drawer-feedback-ok' : 'nb-alert-error'
                    }
                    style={{ marginTop: 8, marginBottom: 0 }}
                  >
                    {testFeedback.text}
                  </div>
                )}
              </div>

              {/* Bluesky Section */}
              <div className="nb-drawer-section nb-drawer-card">
                <div className="nb-drawer-section-head">
                  <label className="nb-cms-checkbox-label">
                    <input
                      type="checkbox"
                      checked={postToBluesky}
                      disabled={!bskyReady}
                      onChange={(e) => setPostToBluesky(e.target.checked)}
                    />
                    <Share2 size={15} />
                    <span>
                      Cross-post to Bluesky
                      {integrations?.blueskyHandle ? ` (@${integrations.blueskyHandle})` : ''}
                    </span>
                  </label>
                  {post?.bluesky_url && (
                    <a
                      href={post.bluesky_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nb-cms-sync-badge is-linked"
                    >
                      Already posted ↗
                    </a>
                  )}
                </div>

                {!bskyReady ? (
                  <p className="nb-cms-hint">
                    Bluesky is not configured. Set <code>BLUESKY_HANDLE</code> and{' '}
                    <code>BLUESKY_APP_PASSWORD</code> in Worker secrets.
                  </p>
                ) : (
                  <>
                    <textarea
                      className="nb-cms-textarea"
                      rows={3}
                      value={blueskyText}
                      onChange={(e) => setBlueskyText(e.target.value)}
                      disabled={!postToBluesky}
                      aria-label="Bluesky post text"
                    />
                    <div
                      className={`nb-char-counter${bskyGraphemes > 300 ? ' is-over' : ''}`}
                    >
                      {bskyGraphemes} / 300 graphemes
                    </div>
                  </>
                )}
              </div>

              {/* Threads Section */}
              <div className="nb-drawer-section nb-drawer-card">
                <div className="nb-drawer-section-head">
                  <label className="nb-cms-checkbox-label">
                    <input
                      type="checkbox"
                      checked={postToThreads}
                      disabled={!threadsReady}
                      onChange={(e) => setPostToThreads(e.target.checked)}
                    />
                    <MessageCircle size={15} />
                    <span>
                      Cross-post to Threads
                      {integrations?.threadsUsername
                        ? ` (@${integrations.threadsUsername})`
                        : ''}
                    </span>
                  </label>
                  {post?.threads_url && (
                    <a
                      href={post.threads_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nb-cms-sync-badge is-linked"
                    >
                      Already posted ↗
                    </a>
                  )}
                </div>

                {!threadsReady ? (
                  <p className="nb-cms-hint">
                    Threads account not connected.{' '}
                    <button
                      type="button"
                      className="nb-inline-link-btn"
                      onClick={() => {
                        onClose();
                        onGoToSettings();
                      }}
                    >
                      Connect Threads in Settings &rarr;
                    </button>
                  </p>
                ) : (
                  <>
                    <textarea
                      className="nb-cms-textarea"
                      rows={3}
                      value={threadsText}
                      onChange={(e) => setThreadsText(e.target.value)}
                      disabled={!postToThreads}
                      aria-label="Threads post text"
                    />
                    <div
                      className={`nb-char-counter${threadsLength > 500 ? ' is-over' : ''}`}
                    >
                      {threadsLength} / 500 characters
                    </div>
                  </>
                )}
              </div>

              {error && (
                <div className="nb-alert-error" style={{ marginTop: 10 }}>
                  {error}
                </div>
              )}

              <div className="nb-drawer-footer">
                <button type="button" className="nb-btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="nb-btn-primary"
                  onClick={() => void handleConfirmPublish()}
                  disabled={publishing || bskyTooLong || threadsTooLong}
                >
                  {publishing ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                  <span>
                    {publishing
                      ? 'Publishing…'
                      : post?.status === 'published'
                        ? 'Update & Distribute'
                        : 'Publish Entry'}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
