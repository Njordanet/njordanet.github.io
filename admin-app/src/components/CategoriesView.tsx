import { useState } from 'react';
import { Check, Edit3, FolderPlus, Loader2, Tag, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { TagRecord } from '../types';
import { slugify } from '../utils/format';

interface CategoriesViewProps {
  tags: TagRecord[];
  onRefreshTags: () => Promise<void>;
}

export function CategoriesView({ tags, onRefreshTags }: CategoriesViewProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingSlug, setSavingSlug] = useState<string | null>(null);

  const [deletingTarget, setDeletingTarget] = useState<TagRecord | null>(null);
  const [reassignSlug, setReassignSlug] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const finalSlug = slugify(slug.trim() || cleanName);
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await api.createTag({
        name: cleanName,
        slug: finalSlug,
        description: description.trim(),
      });
      setName('');
      setSlug('');
      setDescription('');
      await onRefreshTags();
      setNotice(`Category "${cleanName}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category.');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (tag: TagRecord) => {
    setEditingSlug(tag.slug);
    setEditName(tag.name);
    setEditDesc(tag.description || '');
    setError(null);
  };

  const saveEdit = async (targetSlug: string) => {
    const cleanName = editName.trim();
    if (!cleanName) return;
    setSavingSlug(targetSlug);
    setError(null);
    setNotice(null);
    try {
      await api.updateTag(targetSlug, {
        name: cleanName,
        description: editDesc.trim(),
      });
      setEditingSlug(null);
      await onRefreshTags();
      setNotice(`Updated "${cleanName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update category.');
    } finally {
      setSavingSlug(null);
    }
  };

  const openDeleteConfirm = (tag: TagRecord) => {
    const others = tags.filter((t) => t.slug !== tag.slug);
    setDeletingTarget(tag);
    setReassignSlug(others[0]?.slug || '');
    setError(null);
  };

  const confirmDelete = async () => {
    if (!deletingTarget) return;
    const usedByPosts = (deletingTarget.post_count || 0) > 0;
    if (usedByPosts && !reassignSlug) {
      setError('Select another category to reassign existing entries.');
      return;
    }

    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await api.deleteTag(
        deletingTarget.slug,
        usedByPosts ? reassignSlug : undefined
      );
      const removedName = deletingTarget.name;
      setDeletingTarget(null);
      await onRefreshTags();
      setNotice(`Deleted category "${removedName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete category.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="nb-cms-stack">
      <section className="box">
        <div className="box-header box-header--dotgrid">
          <h2>categories</h2>
          <p className="nb-cms-card-sub">
            Organize notebook entries into single-category shelves.
          </p>
        </div>
        <div className="box-body">
          <form className="nb-cms-form-grid" onSubmit={(e) => void handleCreate(e)}>
            <div className="nb-cms-form-row-2">
              <div>
                <label className="nb-cms-label" htmlFor="newCatName">
                  Name
                </label>
                <input
                  id="newCatName"
                  type="text"
                  className="nb-cms-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Field Notes"
                  required
                />
              </div>
              <div>
                <label className="nb-cms-label" htmlFor="newCatSlug">
                  Slug (auto-generated if blank)
                </label>
                <input
                  id="newCatSlug"
                  type="text"
                  className="nb-cms-input"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder={slugify(name || 'field-notes')}
                />
              </div>
            </div>
            <div>
              <label className="nb-cms-label" htmlFor="newCatDesc">
                Description
              </label>
              <input
                id="newCatDesc"
                type="text"
                className="nb-cms-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Shown on category archive pages and RSS metadata…"
              />
            </div>
            <div className="nb-cms-form-actions">
              <button type="submit" className="nb-btn-primary nb-cms-btn-sm" disabled={creating}>
                {creating ? <Loader2 size={14} className="spin" /> : <FolderPlus size={14} />}
                <span>{creating ? 'Adding…' : 'Add Category'}</span>
              </button>
            </div>
          </form>

          {error && <div className="nb-alert-error" style={{ marginTop: 14 }}>{error}</div>}
          {notice && <div className="nb-drawer-feedback-ok" style={{ marginTop: 14 }}>{notice}</div>}
        </div>
      </section>

      {deletingTarget && (
        <section className="box nb-cms-reassign-box">
          <div className="box-header">
            <h2>confirm category deletion</h2>
          </div>
          <div className="box-body">
            {(deletingTarget.post_count || 0) > 0 ? (
              <>
                <p>
                  <strong>{deletingTarget.name}</strong> is currently assigned to{' '}
                  <strong>{deletingTarget.post_count}</strong>{' '}
                  {deletingTarget.post_count === 1 ? 'entry' : 'entries'}. Choose a destination
                  category before deleting:
                </p>
                {tags.filter((t) => t.slug !== deletingTarget.slug).length === 0 ? (
                  <div className="nb-alert-error">
                    Create another category first before deleting the only remaining category.
                  </div>
                ) : (
                  <div className="nb-cms-reassign-row">
                    <select
                      className="nb-cms-select"
                      value={reassignSlug}
                      onChange={(e) => setReassignSlug(e.target.value)}
                      aria-label="Reassign posts to category"
                    >
                      {tags
                        .filter((t) => t.slug !== deletingTarget.slug)
                        .map((t) => (
                          <option key={t.slug} value={t.slug}>
                            {t.name} (/blog/tag/{t.slug})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      className="nb-cms-btn-danger nb-cms-btn-sm"
                      onClick={() => void confirmDelete()}
                      disabled={deleting}
                    >
                      {deleting ? 'Deleting…' : 'Reassign & Delete'}
                    </button>
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-sm"
                      onClick={() => setDeletingTarget(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="nb-cms-reassign-row">
                <span>
                  Delete empty category <strong>{deletingTarget.name}</strong>?
                </span>
                <button
                  type="button"
                  className="nb-cms-btn-danger nb-cms-btn-sm"
                  onClick={() => void confirmDelete()}
                  disabled={deleting}
                >
                  {deleting ? 'Deleting…' : 'Delete Category'}
                </button>
                <button
                  type="button"
                  className="nb-btn-secondary nb-cms-btn-sm"
                  onClick={() => setDeletingTarget(null)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="box">
        <div className="box-header">
          <h2>all categories ({tags.length})</h2>
        </div>
        <div className="box-body">
          <div className="nb-cms-list-cards">
            {tags.map((tag) => {
              const isEditing = editingSlug === tag.slug;
              return (
                <div key={tag.slug} className="nb-cms-cat-row">
                  {isEditing ? (
                    <div className="nb-cms-cat-edit">
                      <input
                        type="text"
                        className="nb-cms-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label="Category name"
                      />
                      <input
                        type="text"
                        className="nb-cms-input"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Description…"
                        aria-label="Category description"
                      />
                      <div className="nb-cms-cat-actions">
                        <button
                          type="button"
                          className="nb-btn-primary nb-cms-btn-xs"
                          onClick={() => void saveEdit(tag.slug)}
                          disabled={savingSlug === tag.slug}
                        >
                          <Check size={13} />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          className="nb-btn-secondary nb-cms-btn-xs"
                          onClick={() => setEditingSlug(null)}
                        >
                          <X size={13} />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="nb-cms-cat-info">
                        <div className="nb-cms-cat-title-row">
                          <Tag size={14} className="nb-cms-cat-icon" />
                          <strong>{tag.name}</strong>
                          <code>/blog/tag/{tag.slug}</code>
                          <span className="nb-category-pill">
                            {tag.post_count ?? 0}{' '}
                            {(tag.post_count ?? 0) === 1 ? 'entry' : 'entries'}
                          </span>
                        </div>
                        {tag.description && (
                          <p className="nb-cms-cat-desc">{tag.description}</p>
                        )}
                      </div>
                      <div className="nb-cms-cat-actions">
                        <button
                          type="button"
                          className="nb-btn-secondary nb-cms-btn-xs"
                          onClick={() => startEdit(tag)}
                        >
                          <Edit3 size={13} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="nb-btn-secondary nb-cms-btn-xs nb-cms-btn-icon-danger"
                          onClick={() => openDeleteConfirm(tag)}
                          title="Delete category"
                          aria-label={`Delete ${tag.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
