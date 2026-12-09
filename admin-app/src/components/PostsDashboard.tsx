import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import type { PostRecord, TagRecord } from '../types';
import { formatDateShort, getPostPermalinkPath } from '../utils/format';
import {
  buildMarkdownExport,
  parseMarkdownImport,
  triggerFileDownload,
} from '../utils/frontmatter';

interface PostsDashboardProps {
  tags: TagRecord[];
  onNewPost: () => void;
  onEditPost: (id: string, initialMode?: 'write' | 'markdown' | 'preview') => void;
}

type StatusFilter = 'all' | 'published' | 'draft';

export function PostsDashboard({
  tags,
  onNewPost,
  onEditPost,
}: PostsDashboardProps) {
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPosts();
      setPosts(res.posts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load entries.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const counts = useMemo(() => {
    const published = posts.filter((p) => p.status === 'published').length;
    const draft = posts.filter((p) => p.status === 'draft').length;
    return { all: posts.length, published, draft };
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (statusFilter !== 'all' && post.status !== statusFilter) return false;
      if (tagFilter !== 'all' && post.tag_slug !== tagFilter) return false;
      if (!q) return true;
      const haystack = `${post.title} ${post.subtitle} ${post.slug} ${post.excerpt} ${post.tag_name || post.tag_slug}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [posts, statusFilter, tagFilter, searchQuery]);

  const handleImportMarkdown = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      const rawText = await file.text();
      const { draft, frontmatterDate } = parseMarkdownImport(rawText, file.name, tags);
      const { post } = await api.createPost(draft);
      if (frontmatterDate) {
        const dt = new Date(frontmatterDate);
        if (!Number.isNaN(dt.getTime())) {
          await api.updatePost(post.id, { published_at: dt.toISOString() });
        }
      }
      onEditPost(post.id, 'write');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import Markdown file.');
    } finally {
      setImporting(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleExportMarkdown = async (post: PostRecord) => {
    try {
      let fullPost = post;
      if (!post.markdown) {
        const res = await api.getPost(post.id);
        fullPost = res.post;
      }
      const md = buildMarkdownExport(fullPost);
      triggerFileDownload(`${fullPost.slug || 'entry'}.md`, md);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export Markdown.');
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await api.deletePost(id);
      setPosts((prev) => prev.filter((p) => p.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="nb-cms-stack">
      {/* Header Card */}
      <section className="box">
        <div className="box-header box-header--dotgrid nb-cms-card-header">
          <div>
            <h2>notebook entries</h2>
            <p className="nb-cms-card-sub">
              Draft, edit, export, and distribute essays &amp; field notes.
            </p>
          </div>
          <div className="nb-cms-header-actions">
            <input
              ref={importInputRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              hidden
              onChange={(e) => void handleImportMarkdown(e.target.files?.[0])}
            />
            <button
              type="button"
              className="nb-btn-secondary nb-cms-btn-sm"
              onClick={() => importInputRef.current?.click()}
              disabled={importing}
            >
              {importing ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              <span>{importing ? 'Importing…' : 'Import .md'}</span>
            </button>
            <button
              type="button"
              className="nb-btn-primary nb-cms-btn-sm"
              onClick={onNewPost}
            >
              <Plus size={14} />
              <span>New Entry</span>
            </button>
          </div>
        </div>

        <div className="box-body nb-cms-controls">
          <div className="nb-cms-filter-row">
            <div className="nb-cms-pills" role="tablist" aria-label="Filter by status">
              {(
                [
                  { id: 'all', label: 'All', count: counts.all },
                  { id: 'published', label: 'Published', count: counts.published },
                  { id: 'draft', label: 'Drafts', count: counts.draft },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.id}
                  className={`nb-tag-tab nb-cms-filter-btn${statusFilter === tab.id ? ' active' : ''}`}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="nb-tag-count">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="nb-cms-filter-right">
              <select
                className="nb-cms-select"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                aria-label="Filter by category"
              >
                <option value="all">All categories</option>
                {tags.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.name}
                  </option>
                ))}
              </select>

              <div className="nb-cms-search-wrap">
                <Search size={14} className="nb-cms-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="nb-cms-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search entries…"
                  aria-label="Search entries"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="nb-alert-error" style={{ marginTop: 14, marginBottom: 0 }}>
              {error}
            </div>
          )}
        </div>
      </section>

      {/* Entries List */}
      {loading ? (
        <div className="nb-empty-state">
          <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
          Loading notebook entries…
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="nb-empty-state">
          {posts.length === 0 ? (
            <>
              No entries yet.{' '}
              <button type="button" className="nb-inline-link-btn" onClick={onNewPost}>
                Start your first entry &rarr;
              </button>
            </>
          ) : (
            'No entries match the current filters.'
          )}
        </div>
      ) : (
        <div className="nb-post-list">
          {filteredPosts.map((post) => {
            const isPublished = post.status === 'published';
            const permalink = getPostPermalinkPath(post);
            const tagName =
              post.tag_name ||
              tags.find((t) => t.slug === post.tag_slug)?.name ||
              post.tag_slug;
            const dateLabel = isPublished
              ? `Published ${formatDateShort(post.published_at)}`
              : `Updated ${formatDateShort(post.updated_at)}`;

            return (
              <article key={post.id} className="nb-post-card nb-cms-post-card">
                <div className="nb-post-card-body">
                  <div className="nb-post-meta">
                    <span
                      className={
                        isPublished ? 'nb-cms-status-badge is-published' : 'nb-draft-badge'
                      }
                    >
                      {post.status}
                    </span>
                    <span className="nb-category-pill">{tagName}</span>
                    <span>{dateLabel}</span>
                    <span>&bull; {post.word_count || 0} words</span>
                    <span>&bull; {post.reading_time_min || 1} min</span>
                  </div>

                  <h3 className="nb-post-title">
                    <button
                      type="button"
                      className="nb-cms-title-btn"
                      onClick={() => onEditPost(post.id)}
                    >
                      {post.title || 'Untitled Entry'}
                    </button>
                  </h3>

                  {post.subtitle && <p className="nb-post-excerpt">{post.subtitle}</p>}

                  {/* Syndication & Link Badges */}
                  <div className="nb-cms-syndication-row">
                    {post.newsletter_sent_at && (
                      <span
                        className="nb-cms-sync-badge is-sent"
                        title={`Newsletter sent ${formatDateShort(post.newsletter_sent_at)}`}
                      >
                        <Mail size={11} />
                        <span>Newsletter sent</span>
                      </span>
                    )}
                    {post.bluesky_url && (
                      <a
                        href={post.bluesky_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nb-cms-sync-badge is-linked"
                      >
                        <Share2 size={11} />
                        <span>Bluesky</span>
                      </a>
                    )}
                    {post.threads_url && (
                      <a
                        href={post.threads_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="nb-cms-sync-badge is-linked"
                      >
                        <MessageCircle size={11} />
                        <span>Threads</span>
                      </a>
                    )}
                    {isPublished && (
                      <span className="nb-cms-slug-hint">
                        <FileText size={11} /> {permalink}
                      </span>
                    )}
                  </div>
                </div>

                <div className="nb-cms-row-actions">
                  <button
                    type="button"
                    className="nb-btn-primary nb-cms-btn-xs"
                    onClick={() => onEditPost(post.id)}
                  >
                    <Edit3 size={13} />
                    <span>Edit</span>
                  </button>

                  {isPublished ? (
                    <a
                      href={permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nb-btn-secondary nb-cms-btn-xs"
                    >
                      <ExternalLink size={13} />
                      <span>View</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs"
                      onClick={() => onEditPost(post.id, 'preview')}
                    >
                      <ExternalLink size={13} />
                      <span>View</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="nb-btn-secondary nb-cms-btn-xs"
                    onClick={() => void handleExportMarkdown(post)}
                    title="Export Markdown with frontmatter"
                  >
                    <Download size={13} />
                    <span>Export .md</span>
                  </button>

                  {confirmDeleteId === post.id ? (
                    <div className="nb-cms-confirm-group">
                      <button
                        type="button"
                        className="nb-cms-btn-danger nb-cms-btn-xs"
                        onClick={() => void handleDelete(post.id)}
                        disabled={deletingId === post.id}
                      >
                        {deletingId === post.id ? 'Deleting…' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        className="nb-btn-secondary nb-cms-btn-xs"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs nb-cms-btn-icon-danger"
                      onClick={() => setConfirmDeleteId(post.id)}
                      title="Delete entry"
                      aria-label={`Delete ${post.title}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
