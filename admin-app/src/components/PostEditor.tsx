import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  ArrowLeft,
  Asterisk,
  Check,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileCode,
  Heading2,
  Heading3,
  ImagePlus,
  Images,
  Info,
  List,
  ListOrdered,
  Loader2,
  Mail,
  Minus,
  PenLine,
  Plus,
  Quote,
  Save,
  Send,
  Settings2,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { api } from '../api';
import { BubbleToolbar } from '../editor/BubbleToolbar';
import { createEditorExtensions } from '../editor/extensions';
import {
  parseMarkdownToTiptap,
  serializeTiptapToMarkdown,
} from '../editor/markdownCodec';
import {
  detectSlashCommand,
  filterSlashCommands,
  insertFootnoteAtCursor,
  SlashCommandMenu,
  type SlashCommandItem,
  type SlashMatch,
} from '../editor/SlashCommandMenu';
import type {
  IntegrationsStatus,
  NotebookSettings,
  PostRecord,
  PublishResponse,
  TagRecord,
} from '../types';
import {
  computeWordStats,
  extractExcerpt,
  formatDatePartsUtc,
  fromDatetimeLocalValue,
  getPostPermalinkPath,
  slugify,
  toDatetimeLocalValue,
} from '../utils/format';
import {
  buildMarkdownExport,
  parseMarkdownImport,
  triggerFileDownload,
} from '../utils/frontmatter';
import { PublishDrawer } from './PublishDrawer';

type EditorMode = 'write' | 'markdown' | 'preview';
type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface PostEditorProps {
  postId: string | null;
  initialMode?: EditorMode;
  tags: TagRecord[];
  settings: NotebookSettings;
  integrations: IntegrationsStatus | null;
  confirmedCount: number | null;
  theme: 'light' | 'dark';
  onBack: () => void;
  onPostCreated: (post: PostRecord) => void;
  onTagCreated: (tag: TagRecord) => void;
  onGoToSettings: () => void;
}

const IMAGE_MIME_SET = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const INITIAL_EMPTY_DOC = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

function applyThemeToPreviewHtml(html: string, theme: 'light' | 'dark'): string {
  const themeInjection = `<script>document.documentElement.setAttribute('data-theme','${theme}');</script>`;
  if (html.includes('</head>')) {
    return html.replace('</head>', `${themeInjection}</head>`);
  }
  return `${themeInjection}${html}`;
}

export function PostEditor({
  postId,
  initialMode = 'write',
  tags,
  settings,
  integrations,
  confirmedCount,
  theme,
  onBack,
  onPostCreated,
  onTagCreated,
  onGoToSettings,
}: PostEditorProps) {
  const defaultTagSlug = useMemo(
    () => tags.find((t) => t.slug === 'writing')?.slug || tags[0]?.slug || 'writing',
    [tags]
  );

  const [loading, setLoading] = useState<boolean>(Boolean(postId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [post, setPost] = useState<PostRecord | null>(null);

  const [mode, setMode] = useState<EditorMode>(initialMode);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [tagSlug, setTagSlug] = useState(defaultTagSlug);
  const [slug, setSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [excerpt, setExcerpt] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverAlt, setCoverAlt] = useState('');
  const [publishedAtLocal, setPublishedAtLocal] = useState('');

  const [showMetaPanel, setShowMetaPanel] = useState(false);
  const [showNewTagPopover, setShowNewTagPopover] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagSlug, setNewTagSlug] = useState('');
  const [newTagDesc, setNewTagDesc] = useState('');
  const [creatingTag, setCreatingTag] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [publishOpen, setPublishOpen] = useState(false);

  // Slash command state
  const [slashMatch, setSlashMatch] = useState<SlashMatch | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashPos, setSlashPos] = useState<{ top: number; left: number }>({
    top: 100,
    left: 100,
  });

  const editorImageInputRef = useRef<HTMLInputElement | null>(null);
  const coverImageInputRef = useRef<HTMLInputElement | null>(null);
  const importMdInputRef = useRef<HTMLInputElement | null>(null);

  // Mutable refs for fresh access inside callbacks, timers, and ProseMirror handlers
  const loadedPostIdRef = useRef<string | null>(postId ? null : '__new_pending__');
  const syncedEditorPostIdRef = useRef<string | null>(null);
  const modeRef = useRef<EditorMode>(mode);
  modeRef.current = mode;

  const editorRef = useRef<Editor | null>(null);
  const lastSlashMatchRef = useRef<SlashMatch | null>(null);

  const formRef = useRef({
    post,
    title,
    subtitle,
    markdown,
    tagSlug,
    slug,
    excerpt,
    coverUrl,
    coverAlt,
    publishedAtLocal,
  });
  formRef.current = {
    post,
    title,
    subtitle,
    markdown,
    tagSlug,
    slug,
    excerpt,
    coverUrl,
    coverAlt,
    publishedAtLocal,
  };

  const slashStateRef = useRef<{
    match: SlashMatch | null;
    items: SlashCommandItem[];
    index: number;
  }>({
    match: null,
    items: [],
    index: 0,
  });

  const slashItems = useMemo(
    () => (slashMatch ? filterSlashCommands(slashMatch.query) : []),
    [slashMatch]
  );

  slashStateRef.current = {
    match: slashMatch,
    items: slashItems,
    index: slashIndex,
  };

  const uploadAndInsertImage = useCallback(
    async (editorInstance: Editor, file: File, insertPos?: number) => {
      if (!IMAGE_MIME_SET.has(file.type)) {
        setMediaError('Unsupported image format. Use JPEG, PNG, WebP, or GIF.');
        return;
      }
      setUploadingMedia(true);
      setMediaError(null);
      try {
        const res = await api.uploadMedia(file);
        const node = {
          type: 'image',
          attrs: { src: res.url, alt: '', title: '' },
        };
        if (typeof insertPos === 'number') {
          editorInstance.chain().focus().insertContentAt(insertPos, node).run();
        } else {
          editorInstance.chain().focus().insertContent(node).run();
        }
      } catch (err) {
        setMediaError(err instanceof Error ? err.message : 'Image upload failed.');
      } finally {
        setUploadingMedia(false);
      }
    },
    []
  );

  const openEditorImagePicker = useCallback(() => {
    editorImageInputRef.current?.click();
  }, []);

  const executeSlashItem = useCallback(
    (editorInstance: Editor, item: SlashCommandItem, match: SlashMatch) => {
      lastSlashMatchRef.current = null;
      setSlashMatch(null);
      setSlashIndex(0);
      editorInstance
        .chain()
        .focus()
        .deleteRange({ from: match.from, to: match.to })
        .run();
      item.run(editorInstance, { openImagePicker: openEditorImagePicker });
    },
    [openEditorImagePicker]
  );

  const syncSlashState = useCallback((ed: Editor) => {
    const found = detectSlashCommand(ed);
    const prev = lastSlashMatchRef.current;
    if (!found) {
      if (prev !== null) {
        lastSlashMatchRef.current = null;
        setSlashMatch(null);
      }
      return;
    }

    try {
      const coords = ed.view.coordsAtPos(found.from);
      const menuWidth = 300;
      const menuHeight = 320;
      const clampedLeft = Math.max(
        12,
        Math.min(coords.left, window.innerWidth - menuWidth - 12)
      );
      const fitsBelow = coords.bottom + menuHeight < window.innerHeight - 12;
      const top = fitsBelow
        ? coords.bottom + 6
        : Math.max(12, coords.top - menuHeight - 6);
      setSlashPos({ top, left: clampedLeft });
    } catch {
      // Ignore if view isn't mounted yet
    }

    if (!prev || prev.query !== found.query) {
      setSlashIndex(0);
    }
    if (
      !prev ||
      prev.from !== found.from ||
      prev.to !== found.to ||
      prev.query !== found.query
    ) {
      lastSlashMatchRef.current = found;
      setSlashMatch(found);
    }
  }, []);

  const uploadAndInsertImageRef = useRef(uploadAndInsertImage);
  uploadAndInsertImageRef.current = uploadAndInsertImage;
  const executeSlashItemRef = useRef(executeSlashItem);
  executeSlashItemRef.current = executeSlashItem;
  const syncSlashStateRef = useRef(syncSlashState);
  syncSlashStateRef.current = syncSlashState;

  const extensions = useMemo(() => createEditorExtensions(), []);

  const editorProps = useMemo(
    () => ({
      attributes: {
        class: 'nb-prose nb-tiptap-prose',
      },
      handleDrop(view: Editor['view'], event: DragEvent) {
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const imageFiles = Array.from(files).filter((f) => IMAGE_MIME_SET.has(f.type));
        if (imageFiles.length === 0) return false;

        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const pos = coords?.pos;
        const ed = editorRef.current;
        if (ed) {
          void (async () => {
            for (const file of imageFiles) {
              await uploadAndInsertImageRef.current(ed, file, pos);
            }
          })();
        }
        return true;
      },
      handlePaste(_view: Editor['view'], event: ClipboardEvent) {
        const items = event.clipboardData?.items;
        if (!items) return false;
        const imageFiles: File[] = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === 'file' && IMAGE_MIME_SET.has(item.type)) {
            const f = item.getAsFile();
            if (f) imageFiles.push(f);
          }
        }
        if (imageFiles.length === 0) return false;

        event.preventDefault();
        const ed = editorRef.current;
        if (ed) {
          void (async () => {
            for (const file of imageFiles) {
              await uploadAndInsertImageRef.current(ed, file);
            }
          })();
        }
        return true;
      },
      handleKeyDown(_view: Editor['view'], event: KeyboardEvent) {
        const state = slashStateRef.current;
        if (!state.match) return false;

        if (event.key === 'ArrowDown') {
          event.preventDefault();
          if (state.items.length > 0) {
            setSlashIndex((prev) => (prev + 1) % state.items.length);
          }
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (state.items.length > 0) {
            setSlashIndex((prev) => (prev - 1 + state.items.length) % state.items.length);
          }
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const ed = editorRef.current;
          if (state.items.length > 0 && ed) {
            event.preventDefault();
            const chosen = state.items[Math.min(state.index, state.items.length - 1)];
            executeSlashItemRef.current(ed, chosen, state.match);
            return true;
          }
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          lastSlashMatchRef.current = null;
          setSlashMatch(null);
          return true;
        }
        return false;
      },
    }),
    []
  );

  const handleEditorUpdate = useCallback(({ editor: ed }: { editor: Editor }) => {
    if (modeRef.current !== 'write') return;
    const nextMd = serializeTiptapToMarkdown(ed.getJSON());
    setMarkdown(nextMd);
    setSaveStatus('dirty');
    syncSlashStateRef.current(ed);
  }, []);

  const handleSelectionUpdate = useCallback(({ editor: ed }: { editor: Editor }) => {
    if (modeRef.current !== 'write') return;
    syncSlashStateRef.current(ed);
  }, []);

  const editor = useEditor({
    extensions,
    content: INITIAL_EMPTY_DOC,
    editorProps,
    onUpdate: handleEditorUpdate,
    onSelectionUpdate: handleSelectionUpdate,
  });

  editorRef.current = editor;

  // Load post or initialize new draft when postId changes
  useEffect(() => {
    if (postId && loadedPostIdRef.current === postId) {
      return;
    }

    if (!postId) {
      if (loadedPostIdRef.current === '__new__') {
        return;
      }
      loadedPostIdRef.current = '__new__';
      syncedEditorPostIdRef.current = null;
      lastSlashMatchRef.current = null;
      setSlashMatch(null);
      setLoading(false);
      setLoadError(null);
      setPost(null);
      setTitle('');
      setSubtitle('');
      setMarkdown('');
      setTagSlug(defaultTagSlug);
      setSlug('');
      setSlugManuallyEdited(false);
      setExcerpt('');
      setCoverUrl('');
      setCoverAlt('');
      setPublishedAtLocal('');
      setSaveStatus('idle');
      setSaveError(null);
      setMode(initialMode);
      if (editor) {
        editor.commands.setContent(INITIAL_EMPTY_DOC, { emitUpdate: false });
      }
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void api
      .getPost(postId)
      .then(({ post: loaded }) => {
        if (cancelled) return;
        loadedPostIdRef.current = loaded.id;
        setPost(loaded);
        setTitle(loaded.title);
        setSubtitle(loaded.subtitle);
        setMarkdown(loaded.markdown);
        setTagSlug(loaded.tag_slug || defaultTagSlug);
        setSlug(loaded.slug);
        setSlugManuallyEdited(true);
        setExcerpt(loaded.excerpt);
        setCoverUrl(loaded.cover_image_url);
        setCoverAlt(loaded.cover_image_alt);
        setPublishedAtLocal(
          loaded.published_at ? toDatetimeLocalValue(loaded.published_at) : ''
        );
        setSaveStatus('saved');
        setSaveError(null);
        if (editor) {
          const doc = parseMarkdownToTiptap(loaded.markdown);
          editor.commands.setContent(doc, { emitUpdate: false });
          syncedEditorPostIdRef.current = loaded.id;
        } else {
          syncedEditorPostIdRef.current = null;
        }
        if (initialMode === 'preview') {
          void fetchPreview({
            title: loaded.title,
            subtitle: loaded.subtitle,
            markdown: loaded.markdown,
            tagSlug: loaded.tag_slug,
            coverUrl: loaded.cover_image_url,
            coverAlt: loaded.cover_image_alt,
            publishedAtLocal: loaded.published_at
              ? toDatetimeLocalValue(loaded.published_at)
              : '',
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load entry.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [postId, editor, defaultTagSlug]);

  // Ensure editor syncs content if editor mounts after post was already fetched
  useEffect(() => {
    if (
      editor &&
      post &&
      loadedPostIdRef.current === post.id &&
      syncedEditorPostIdRef.current !== post.id
    ) {
      syncedEditorPostIdRef.current = post.id;
      editor.commands.setContent(parseMarkdownToTiptap(post.markdown), {
        emitUpdate: false,
      });
    }
  }, [editor, post]);

  const fetchPreview = useCallback(
    async (override?: {
      title?: string;
      subtitle?: string;
      markdown?: string;
      tagSlug?: string;
      coverUrl?: string;
      coverAlt?: string;
      publishedAtLocal?: string;
    }) => {
      const snap = formRef.current;
      const md =
        override?.markdown ??
        (modeRef.current === 'write' && editor
          ? serializeTiptapToMarkdown(editor.getJSON())
          : snap.markdown);
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const res = await api.renderPreview({
          title: (override?.title ?? snap.title).trim() || 'Untitled Entry',
          subtitle: override?.subtitle ?? snap.subtitle,
          markdown: md,
          tag_slug: override?.tagSlug ?? snap.tagSlug,
          cover_image_url: override?.coverUrl ?? snap.coverUrl,
          cover_image_alt: override?.coverAlt ?? snap.coverAlt,
          published_at: fromDatetimeLocalValue(
            override?.publishedAtLocal ?? snap.publishedAtLocal
          ),
        });
        setPreviewHtml(res.html);
      } catch (err) {
        setPreviewError(err instanceof Error ? err.message : 'Preview failed.');
      } finally {
        setPreviewLoading(false);
      }
    },
    [editor]
  );

  const handleModeSwitch = (nextMode: EditorMode) => {
    if (nextMode === mode) return;
    setSlashMatch(null);

    if (mode === 'write' && editor) {
      const latestMd = serializeTiptapToMarkdown(editor.getJSON());
      setMarkdown(latestMd);
      if (nextMode === 'preview') {
        setMode('preview');
        void fetchPreview({ markdown: latestMd });
        return;
      }
    } else if (mode === 'markdown' && nextMode === 'write' && editor) {
      const doc = parseMarkdownToTiptap(markdown);
      editor.commands.setContent(doc, { emitUpdate: false });
    } else if (nextMode === 'preview') {
      setMode('preview');
      void fetchPreview();
      return;
    }

    setMode(nextMode);
  };

  const performSave = useCallback(
    async (publishedAtIsoOverride?: string): Promise<PostRecord> => {
      const snap = formRef.current;
      const currentMd =
        modeRef.current === 'write' && editor
          ? serializeTiptapToMarkdown(editor.getJSON())
          : snap.markdown;
      if (currentMd !== snap.markdown) {
        setMarkdown(currentMd);
      }

      const finalTitle = snap.title.trim() || 'Untitled Entry';
      const finalSlug = slugify(snap.slug || finalTitle);
      const publishedAtIso =
        publishedAtIsoOverride ?? fromDatetimeLocalValue(snap.publishedAtLocal);

      setSaveStatus('saving');
      setSaveError(null);

      try {
        if (!snap.post) {
          const { post: created } = await api.createPost({
            title: finalTitle,
            slug: finalSlug,
            subtitle: snap.subtitle,
            excerpt: snap.excerpt,
            markdown: currentMd,
            cover_image_url: snap.coverUrl,
            cover_image_alt: snap.coverAlt,
            tag_slug: snap.tagSlug,
          });
          let finalPost = created;
          if (publishedAtIso) {
            const updatedRes = await api.updatePost(created.id, {
              published_at: publishedAtIso,
            });
            finalPost = updatedRes.post;
          }
          loadedPostIdRef.current = finalPost.id;
          syncedEditorPostIdRef.current = finalPost.id;
          setPost(finalPost);
          setTitle(finalPost.title);
          setSlug(finalPost.slug);
          setSlugManuallyEdited(true);
          setSaveStatus('saved');
          onPostCreated(finalPost);
          return finalPost;
        }

        const { post: updated } = await api.updatePost(snap.post.id, {
          title: finalTitle,
          slug: finalSlug,
          subtitle: snap.subtitle,
          excerpt: snap.excerpt,
          markdown: currentMd,
          cover_image_url: snap.coverUrl,
          cover_image_alt: snap.coverAlt,
          tag_slug: snap.tagSlug,
          ...(publishedAtIso ? { published_at: publishedAtIso } : {}),
        });
        setPost(updated);
        setSlug(updated.slug);
        setSaveStatus('saved');
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed.';
        setSaveStatus('error');
        setSaveError(msg);
        throw err;
      }
    },
    [editor, onPostCreated]
  );

  // 2-second debounced autosave for drafts
  useEffect(() => {
    if (loading || saveStatus !== 'dirty') return;
    if (post && post.status === 'published') return;
    if (!post && !title.trim()) return;

    const timer = window.setTimeout(() => {
      void performSave().catch(() => {
        // Error already displayed via saveStatus/saveError
      });
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [
    loading,
    saveStatus,
    post,
    title,
    subtitle,
    markdown,
    tagSlug,
    slug,
    excerpt,
    coverUrl,
    coverAlt,
    publishedAtLocal,
    performSave,
  ]);

  // Cmd+S / Ctrl+S manual save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void performSave().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [performSave]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugManuallyEdited && !post) {
      setSlug(val.trim() ? slugify(val) : '');
    }
    setSaveStatus('dirty');
  };

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_MIME_SET.has(file.type)) {
      setMediaError('Unsupported cover format. Use JPEG, PNG, WebP, or GIF.');
      return;
    }
    setUploadingMedia(true);
    setMediaError(null);
    try {
      const res = await api.uploadMedia(file, coverAlt);
      setCoverUrl(res.url);
      setSaveStatus('dirty');
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setUploadingMedia(false);
      if (coverImageInputRef.current) coverImageInputRef.current.value = '';
    }
  };

  const handleCreateCategoryInline = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTagName.trim();
    if (!name) return;
    const targetSlug = slugify(newTagSlug.trim() || name);
    setCreatingTag(true);
    setTagError(null);
    try {
      const { tag } = await api.createTag({
        name,
        slug: targetSlug,
        description: newTagDesc.trim(),
      });
      onTagCreated(tag);
      setTagSlug(tag.slug);
      setSaveStatus('dirty');
      setNewTagName('');
      setNewTagSlug('');
      setNewTagDesc('');
      setShowNewTagPopover(false);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Failed to create category.');
    } finally {
      setCreatingTag(false);
    }
  };

  const handleImportMarkdownIntoEditor = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const { draft, frontmatterDate } = parseMarkdownImport(text, file.name, tags);
      setTitle(draft.title);
      setSubtitle(draft.subtitle || '');
      setMarkdown(draft.markdown);
      setTagSlug(draft.tag_slug);
      if (draft.slug) {
        setSlug(draft.slug);
        setSlugManuallyEdited(true);
      }
      if (draft.excerpt) setExcerpt(draft.excerpt);
      if (draft.cover_image_url) setCoverUrl(draft.cover_image_url);
      if (draft.cover_image_alt) setCoverAlt(draft.cover_image_alt);
      if (frontmatterDate) {
        setPublishedAtLocal(toDatetimeLocalValue(frontmatterDate));
      }
      if (editor) {
        editor.commands.setContent(parseMarkdownToTiptap(draft.markdown), {
          emitUpdate: false,
        });
      }
      setSaveStatus('dirty');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      if (importMdInputRef.current) importMdInputRef.current.value = '';
    }
  };

  const handleDownloadMarkdown = () => {
    const currentMd =
      mode === 'write' && editor ? serializeTiptapToMarkdown(editor.getJSON()) : markdown;
    const exported = buildMarkdownExport({
      title: title || 'Untitled Entry',
      subtitle,
      slug: slug || slugify(title),
      tag_slug: tagSlug,
      excerpt,
      cover_image_url: coverUrl,
      cover_image_alt: coverAlt,
      status: post?.status || 'draft',
      published_at: fromDatetimeLocalValue(publishedAtLocal) || post?.published_at,
      markdown: currentMd,
    });
    triggerFileDownload(`${slug || slugify(title) || 'entry'}.md`, exported);
  };

  const stats = useMemo(() => computeWordStats(markdown), [markdown]);

  const effectivePublishedIso =
    fromDatetimeLocalValue(publishedAtLocal) ||
    post?.published_at ||
    new Date().toISOString();
  const dateParts = formatDatePartsUtc(effectivePublishedIso);
  const effectiveSlug = slugify(slug || title || 'post');
  const livePermalink = `/blog/${dateParts.pub_year}/${dateParts.pub_month}/${dateParts.pub_day}/${effectiveSlug}`;

  const willCreateRedirect = Boolean(
    post &&
      post.status === 'published' &&
      post.pub_year &&
      (effectiveSlug !== post.slug ||
        dateParts.pub_year !== post.pub_year ||
        dateParts.pub_month !== post.pub_month ||
        dateParts.pub_day !== post.pub_day)
  );

  const themedPreviewDoc = useMemo(
    () => (previewHtml ? applyThemeToPreviewHtml(previewHtml, theme) : ''),
    [previewHtml, theme]
  );

  if (loading) {
    return (
      <div className="nb-empty-state">
        <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
        Loading entry…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="box">
        <div className="box-body">
          <div className="nb-alert-error">{loadError}</div>
          <button type="button" className="nb-btn-secondary" onClick={onBack}>
            &larr; Back to Entries
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="nb-editor-shell">
      <input
        ref={editorImageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && editor) {
            void uploadAndInsertImage(editor, file);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={coverImageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={(e) => void handleCoverUpload(e.target.files?.[0])}
      />
      <input
        ref={importMdInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        hidden
        onChange={(e) => void handleImportMarkdownIntoEditor(e.target.files?.[0])}
      />

      {/* Sticky Editor Action Header */}
      <div className="nb-editor-topbar box">
        <div className="nb-editor-topbar-left">
          <button
            type="button"
            className="nb-btn-secondary nb-cms-btn-xs"
            onClick={onBack}
          >
            <ArrowLeft size={13} />
            <span>Entries</span>
          </button>

          <div className="nb-editor-mode-tabs" role="tablist" aria-label="Editor mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'write'}
              className={`nb-editor-mode-btn${mode === 'write' ? ' is-active' : ''}`}
              onClick={() => handleModeSwitch('write')}
            >
              <PenLine size={13} />
              <span>Write</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'markdown'}
              className={`nb-editor-mode-btn${mode === 'markdown' ? ' is-active' : ''}`}
              onClick={() => handleModeSwitch('markdown')}
            >
              <FileCode size={13} />
              <span>Markdown</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'preview'}
              className={`nb-editor-mode-btn${mode === 'preview' ? ' is-active' : ''}`}
              onClick={() => handleModeSwitch('preview')}
            >
              <Eye size={13} />
              <span>Preview</span>
            </button>
          </div>
        </div>

        <div className="nb-editor-topbar-right">
          <span className="nb-editor-wordcount" title="Live word count & reading time">
            {stats.wordCount} words &bull; {stats.readingTimeMin} min
          </span>

          <span className={`nb-editor-save-pill is-${saveStatus}`}>
            {saveStatus === 'saving' && (
              <>
                <Loader2 size={11} className="spin" /> Saving…
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <Check size={11} /> Saved
              </>
            )}
            {saveStatus === 'dirty' && (
              <>
                {post?.status === 'published' ? 'Unsaved edits' : 'Autosaving…'}
              </>
            )}
            {saveStatus === 'error' && <>Save error</>}
            {saveStatus === 'idle' && <>Draft</>}
          </span>

          <button
            type="button"
            className="nb-btn-secondary nb-cms-btn-xs"
            onClick={() => void performSave().catch(() => {})}
            disabled={saveStatus === 'saving'}
            title="Save (Cmd+S)"
          >
            <Save size={13} />
            <span>{post?.status === 'published' ? 'Save Changes' : 'Save Draft'}</span>
          </button>

          <button
            type="button"
            className="nb-btn-primary nb-cms-btn-xs"
            onClick={() => setPublishOpen(true)}
          >
            <Send size={13} />
            <span>{post?.status === 'published' ? 'Distribute…' : 'Publish…'}</span>
          </button>
        </div>
      </div>

      {(saveError || mediaError) && (
        <div className="nb-alert-error" style={{ marginBottom: 14 }}>
          {saveError || mediaError}
        </div>
      )}

      {/* Preview Mode */}
      {mode === 'preview' ? (
        <div className="box nb-preview-frame-box">
          <div className="box-header nb-preview-bar">
            <span>Field Notebook Editorial Preview</span>
            <button
              type="button"
              className="nb-btn-secondary nb-cms-btn-xs"
              onClick={() => void fetchPreview()}
              disabled={previewLoading}
            >
              {previewLoading ? <Loader2 size={12} className="spin" /> : null}
              <span>Refresh Preview</span>
            </button>
          </div>
          {previewError ? (
            <div className="box-body">
              <div className="nb-alert-error">{previewError}</div>
            </div>
          ) : previewLoading && !previewHtml ? (
            <div className="nb-empty-state" style={{ border: 'none', borderRadius: 0 }}>
              <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
              Rendering live notebook preview…
            </div>
          ) : (
            <iframe
              title="Entry preview"
              className="nb-preview-iframe"
              srcDoc={themedPreviewDoc}
            />
          )}
        </div>
      ) : (
        <article className="box nb-article nb-editor-sheet">
          {/* Notebook Header: Category, Metadata Toggle, Title, Subtitle */}
          <header className="box-header nb-article-header nb-editor-header">
            <div className="nb-editor-meta-toolbar">
              <div className="nb-editor-tag-group">
                <label className="nb-editor-inline-label" htmlFor="postTagSelect">
                  Category:
                </label>
                <select
                  id="postTagSelect"
                  className="nb-cms-select nb-cms-select-compact"
                  value={tagSlug}
                  onChange={(e) => {
                    setTagSlug(e.target.value);
                    setSaveStatus('dirty');
                  }}
                >
                  {tags.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.name}
                    </option>
                  ))}
                </select>

                <div className="nb-popover-anchor">
                  <button
                    type="button"
                    className="nb-btn-secondary nb-cms-btn-xs"
                    onClick={() => setShowNewTagPopover((v) => !v)}
                  >
                    <Plus size={12} />
                    <span>New Category</span>
                  </button>

                  {showNewTagPopover && (
                    <form
                      className="nb-popover-card box"
                      onSubmit={(e) => void handleCreateCategoryInline(e)}
                    >
                      <div className="nb-popover-head">
                        <strong>New Category</strong>
                        <button
                          type="button"
                          className="nb-node-icon-btn"
                          onClick={() => setShowNewTagPopover(false)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <input
                        type="text"
                        className="nb-cms-input"
                        placeholder="Category name (e.g. Trail Notes)"
                        value={newTagName}
                        onChange={(e) => {
                          setNewTagName(e.target.value);
                          if (!newTagSlug) {
                            // Keep placeholder synced
                          }
                        }}
                        required
                      />
                      <input
                        type="text"
                        className="nb-cms-input"
                        placeholder={`Slug (${slugify(newTagName || 'trail-notes')})`}
                        value={newTagSlug}
                        onChange={(e) => setNewTagSlug(e.target.value)}
                      />
                      <input
                        type="text"
                        className="nb-cms-input"
                        placeholder="Short description (optional)"
                        value={newTagDesc}
                        onChange={(e) => setNewTagDesc(e.target.value)}
                      />
                      {tagError && <div className="nb-alert-error">{tagError}</div>}
                      <button
                        type="submit"
                        className="nb-btn-primary nb-cms-btn-xs"
                        disabled={creatingTag}
                      >
                        {creatingTag ? 'Creating…' : 'Create & Select'}
                      </button>
                    </form>
                  )}
                </div>
              </div>

              <div className="nb-editor-meta-right">
                {post?.status === 'published' && (
                  <a
                    href={getPostPermalinkPath(post)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nb-btn-secondary nb-cms-btn-xs"
                  >
                    <ExternalLink size={12} />
                    <span>Live Post</span>
                  </a>
                )}
                <button
                  type="button"
                  className={`nb-btn-secondary nb-cms-btn-xs${showMetaPanel ? ' is-active' : ''}`}
                  onClick={() => setShowMetaPanel((v) => !v)}
                >
                  <Settings2 size={13} />
                  <span>Slug, Date &amp; Excerpt</span>
                </button>
              </div>
            </div>

            {showMetaPanel && (
              <div className="nb-editor-meta-drawer">
                <div className="nb-editor-meta-grid">
                  <div>
                    <label className="nb-cms-label" htmlFor="postSlugInput">
                      Custom URL Slug
                    </label>
                    <div className="nb-editor-slug-row">
                      <input
                        id="postSlugInput"
                        type="text"
                        className="nb-cms-input"
                        value={slug}
                        placeholder={slugify(title || 'untitled-entry')}
                        onChange={(e) => {
                          setSlug(e.target.value);
                          setSlugManuallyEdited(true);
                          setSaveStatus('dirty');
                        }}
                      />
                      <button
                        type="button"
                        className="nb-btn-secondary nb-cms-btn-xs"
                        onClick={() => {
                          setSlug(slugify(title || 'untitled-entry'));
                          setSlugManuallyEdited(false);
                          setSaveStatus('dirty');
                        }}
                        title="Sync slug from title"
                      >
                        Sync
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="nb-cms-label" htmlFor="postPubDateInput">
                      Publish Date / Time
                    </label>
                    <input
                      id="postPubDateInput"
                      type="datetime-local"
                      className="nb-cms-input"
                      value={publishedAtLocal}
                      onChange={(e) => {
                        setPublishedAtLocal(e.target.value);
                        setSaveStatus('dirty');
                      }}
                    />
                  </div>
                </div>

                <div className="nb-editor-permalink-line">
                  <span>Permalink:</span> <code>{livePermalink}</code>
                </div>

                {willCreateRedirect && post && (
                  <div className="nb-editor-redirect-notice">
                    <Info size={14} />
                    <span>
                      Editing the slug or date of a published entry will automatically create a{' '}
                      <strong>301 redirect</strong> from{' '}
                      <code>
                        /blog/{post.pub_year}/{post.pub_month}/{post.pub_day}/{post.slug}
                      </code>{' '}
                      to <code>{livePermalink}</code>.
                    </span>
                  </div>
                )}

                <div style={{ marginTop: 12 }}>
                  <label className="nb-cms-label" htmlFor="postExcerptInput">
                    Excerpt Override (optional)
                  </label>
                  <textarea
                    id="postExcerptInput"
                    className="nb-cms-textarea"
                    rows={2}
                    value={excerpt}
                    placeholder={
                      extractExcerpt(markdown, subtitle, 180) ||
                      'Auto-generated from subtitle or opening lines…'
                    }
                    onChange={(e) => {
                      setExcerpt(e.target.value);
                      setSaveStatus('dirty');
                    }}
                  />
                </div>
              </div>
            )}

            {/* Title & Subtitle directly on the notebook sheet */}
            <input
              type="text"
              className="nb-editor-title-input"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Entry Title…"
              aria-label="Entry title"
            />
            <input
              type="text"
              className="nb-editor-subtitle-input"
              value={subtitle}
              onChange={(e) => {
                setSubtitle(e.target.value);
                setSaveStatus('dirty');
              }}
              placeholder="Add an italic subtitle or deck…"
              aria-label="Entry subtitle"
            />
          </header>

          {/* Notebook Body */}
          <div className="box-body nb-article-body nb-editor-body">
            {/* Cover Image Slot */}
            <div
              className="nb-editor-cover-zone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const file = e.dataTransfer.files?.[0];
                if (file && IMAGE_MIME_SET.has(file.type)) {
                  e.preventDefault();
                  void handleCoverUpload(file);
                }
              }}
            >
              {coverUrl ? (
                <figure className="nb-article-cover nb-editor-cover-preview">
                  <img src={coverUrl} alt={coverAlt || title} />
                  <div className="nb-editor-cover-controls">
                    <input
                      type="text"
                      className="nb-cms-input"
                      value={coverAlt}
                      placeholder="Cover image alt text & caption…"
                      onChange={(e) => {
                        setCoverAlt(e.target.value);
                        setSaveStatus('dirty');
                      }}
                    />
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs"
                      onClick={() => coverImageInputRef.current?.click()}
                      disabled={uploadingMedia}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs nb-cms-btn-icon-danger"
                      onClick={() => {
                        setCoverUrl('');
                        setCoverAlt('');
                        setSaveStatus('dirty');
                      }}
                      title="Remove cover image"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </figure>
              ) : (
                <div className="nb-editor-cover-empty">
                  <button
                    type="button"
                    className="nb-btn-secondary nb-cms-btn-xs"
                    onClick={() => coverImageInputRef.current?.click()}
                    disabled={uploadingMedia}
                  >
                    {uploadingMedia ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <ImagePlus size={13} />
                    )}
                    <span>Add Cover Image (R2)</span>
                  </button>
                  <span className="nb-editor-cover-hint">
                    or drag &amp; drop an image anywhere in the editor
                  </span>
                </div>
              )}
            </div>

            {mode === 'write' ? (
              <>
                {/* Quick Block Strip */}
                {editor && (
                  <div className="nb-editor-blockbar" role="toolbar" aria-label="Insert block">
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('heading', { level: 2 }) ? ' is-active' : ''}`}
                      onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                      title="Heading 2"
                    >
                      <Heading2 size={13} /> H2
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('heading', { level: 3 }) ? ' is-active' : ''}`}
                      onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                      title="Heading 3"
                    >
                      <Heading3 size={13} /> H3
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('bulletList') ? ' is-active' : ''}`}
                      onClick={() => editor.chain().focus().toggleBulletList().run()}
                      title="Bullet list"
                    >
                      <List size={13} />
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('orderedList') ? ' is-active' : ''}`}
                      onClick={() => editor.chain().focus().toggleOrderedList().run()}
                      title="Numbered list"
                    >
                      <ListOrdered size={13} />
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('pullquote') ? ' is-active' : ''}`}
                      onClick={() =>
                        editor
                          .chain()
                          .focus()
                          .insertContent({ type: 'pullquote', content: [{ type: 'paragraph' }] })
                          .run()
                      }
                      title="Pull quote"
                    >
                      <Quote size={13} /> Pull Quote
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('callout') ? ' is-active' : ''}`}
                      onClick={() =>
                        editor
                          .chain()
                          .focus()
                          .insertContent({
                            type: 'callout',
                            attrs: { type: 'note', title: '' },
                            content: [{ type: 'paragraph' }],
                          })
                          .run()
                      }
                      title="Callout box"
                    >
                      <Info size={13} /> Callout
                    </button>
                    <button
                      type="button"
                      className={`nb-toolbar-chip${editor.isActive('codeBlock') ? ' is-active' : ''}`}
                      onClick={() => editor.chain().focus().toggleCodeBlock().run()}
                      title="Code block"
                    >
                      <Code2 size={13} /> Code
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={openEditorImagePicker}
                      title="Upload image to R2"
                    >
                      <ImagePlus size={13} /> Image
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={() =>
                        editor
                          .chain()
                          .focus()
                          .insertContent({
                            type: 'gallery',
                            attrs: { columns: '2', items: [] },
                          })
                          .run()
                      }
                      title="Photo gallery"
                    >
                      <Images size={13} /> Gallery
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={() =>
                        editor
                          .chain()
                          .focus()
                          .insertContent({
                            type: 'embed',
                            attrs: { url: '', title: '' },
                          })
                          .run()
                      }
                      title="YouTube or link embed"
                    >
                      <Video size={13} /> Embed
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={() =>
                        editor
                          .chain()
                          .focus()
                          .insertContent({
                            type: 'subscribeBlock',
                            attrs: {
                              heading: "Subscribe to Njorda's Notebook",
                              body: 'New essays, field notes, and devlogs delivered by email.',
                            },
                          })
                          .run()
                      }
                      title="Subscribe card"
                    >
                      <Mail size={13} /> Subscribe
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={() => insertFootnoteAtCursor(editor)}
                      title="Insert footnote"
                    >
                      <Asterisk size={13} /> Footnote
                    </button>
                    <button
                      type="button"
                      className="nb-toolbar-chip"
                      onClick={() => editor.chain().focus().setHorizontalRule().run()}
                      title="Divider"
                    >
                      <Minus size={13} />
                    </button>
                    {uploadingMedia && (
                      <span className="nb-editor-uploading-badge">
                        <Loader2 size={12} className="spin" /> Uploading to R2…
                      </span>
                    )}
                  </div>
                )}

                {editor && <BubbleToolbar editor={editor} />}

                <div className="nb-editor-canvas">
                  <EditorContent editor={editor} />
                </div>

                {editor && slashMatch && (
                  <SlashCommandMenu
                    items={slashItems}
                    selectedIndex={slashIndex}
                    position={slashPos}
                    onHoverIndex={setSlashIndex}
                    onSelect={(item) => executeSlashItem(editor, item, slashMatch)}
                  />
                )}
              </>
            ) : (
              /* Raw Markdown Mode */
              <div className="nb-markdown-mode">
                <div className="nb-markdown-toolbar">
                  <span className="nb-cms-hint" style={{ margin: 0 }}>
                    Raw Markdown source (supports <code>:::pullquote</code>,{' '}
                    <code>:::callout</code>, <code>:::gallery</code>, <code>:::embed</code>,{' '}
                    <code>:::subscribe</code>, and <code>[^1]</code> footnotes).
                  </span>
                  <div className="nb-markdown-actions">
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs"
                      onClick={() => importMdInputRef.current?.click()}
                    >
                      <Upload size={12} />
                      <span>Import .md</span>
                    </button>
                    <button
                      type="button"
                      className="nb-btn-secondary nb-cms-btn-xs"
                      onClick={handleDownloadMarkdown}
                    >
                      <Download size={12} />
                      <span>Download .md</span>
                    </button>
                  </div>
                </div>
                <textarea
                  className="nb-markdown-textarea"
                  value={markdown}
                  onChange={(e) => {
                    setMarkdown(e.target.value);
                    setSaveStatus('dirty');
                  }}
                  placeholder="Write canonical Markdown here…"
                  aria-label="Raw markdown editor"
                />
              </div>
            )}
          </div>
        </article>
      )}

      <PublishDrawer
        isOpen={publishOpen}
        post={post}
        draftTitle={title}
        draftSubtitle={subtitle}
        draftSlug={effectiveSlug}
        draftPublishedAtLocal={publishedAtLocal}
        settings={settings}
        integrations={integrations}
        confirmedCount={confirmedCount}
        onClose={() => setPublishOpen(false)}
        onEnsureSaved={(isoOverride) => performSave(isoOverride)}
        onPublished={(res: PublishResponse) => {
          setPost(res.post);
          setSlug(res.post.slug);
          setPublishedAtLocal(
            res.post.published_at ? toDatetimeLocalValue(res.post.published_at) : ''
          );
          setSaveStatus('saved');
        }}
        onGoToSettings={onGoToSettings}
      />
    </div>
  );
}
