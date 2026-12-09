import { useRef, useState } from 'react';
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Columns2,
  Columns3,
  ExternalLink,
  ImagePlus,
  Info,
  Lightbulb,
  Link2,
  Loader2,
  Mail,
  Plus,
  Quote,
  Trash2,
  Video,
} from 'lucide-react';
import { api } from '../api';
import type { GalleryItem } from '../types';
import { extractYouTubeId } from '../utils/format';

const CODE_LANGUAGES = [
  { value: '', label: 'plain text' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'sql', label: 'SQL' },
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'yaml', label: 'YAML' },
  { value: 'markdown', label: 'Markdown' },
];

export function CodeBlockNodeView({
  node,
  updateAttributes,
  deleteNode,
}: ReactNodeViewProps) {
  const language = String(node.attrs.language || '');

  return (
    <NodeViewWrapper className="nb-code-wrap nb-editor-code-wrap">
      <div className="nb-code-header" contentEditable={false} data-node-control>
        <select
          className="nb-editor-lang-select"
          value={language}
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
          aria-label="Code language"
        >
          {CODE_LANGUAGES.map((lang) => (
            <option key={lang.value || 'plain'} value={lang.value}>
              {lang.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="nb-node-icon-btn"
          onClick={deleteNode}
          title="Remove code block"
          aria-label="Remove code block"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <pre>
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

export function ImageNodeView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const src = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  const title = String(node.attrs.title || '');
  const [editingAlt, setEditingAlt] = useState(false);

  return (
    <NodeViewWrapper
      className={`nb-figure nb-editor-figure${selected ? ' is-selected' : ''}`}
      data-drag-handle
    >
      <div className="nb-editor-figure-stage">
        <img src={src} alt={alt} />
        <div className="nb-editor-figure-actions" contentEditable={false} data-node-control>
          <button
            type="button"
            className="nb-node-pill-btn"
            onClick={() => setEditingAlt((v) => !v)}
          >
            Alt {alt ? '✓' : '+'}
          </button>
          <button
            type="button"
            className="nb-node-icon-btn nb-node-icon-btn--danger"
            onClick={deleteNode}
            title="Remove image"
            aria-label="Remove image"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {editingAlt && (
        <div className="nb-editor-alt-row" contentEditable={false} data-node-control>
          <label className="nb-editor-mini-label">Alt text</label>
          <input
            type="text"
            className="nb-editor-mini-input"
            value={alt}
            placeholder="Describe this image for screen readers…"
            onChange={(e) => updateAttributes({ alt: e.target.value })}
          />
        </div>
      )}

      <figcaption contentEditable={false} data-node-control>
        <input
          type="text"
          className="nb-editor-caption-input"
          value={title}
          placeholder="Add an optional caption…"
          onChange={(e) => updateAttributes({ title: e.target.value })}
          aria-label="Image caption"
        />
      </figcaption>
    </NodeViewWrapper>
  );
}

export function PullquoteNodeView({ deleteNode, selected }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper
      className={`nb-pullquote nb-editor-pullquote${selected ? ' is-selected' : ''}`}
    >
      <div className="nb-editor-block-chrome" contentEditable={false} data-node-control>
        <span className="nb-editor-block-tag">
          <Quote size={12} /> Pull Quote
        </span>
        <button
          type="button"
          className="nb-node-icon-btn"
          onClick={deleteNode}
          title="Remove pull quote"
          aria-label="Remove pull quote"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <NodeViewContent className="nb-editor-pullquote-content" />
    </NodeViewWrapper>
  );
}

export function CalloutNodeView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const type = (node.attrs.type === 'tip' || node.attrs.type === 'warning'
    ? node.attrs.type
    : 'note') as 'note' | 'tip' | 'warning';
  const title = String(node.attrs.title || '');

  const icon =
    type === 'warning' ? (
      <AlertTriangle size={13} />
    ) : type === 'tip' ? (
      <Lightbulb size={13} />
    ) : (
      <Info size={13} />
    );

  return (
    <NodeViewWrapper
      className={`nb-callout nb-callout--${type} nb-editor-callout${selected ? ' is-selected' : ''}`}
    >
      <div className="nb-editor-callout-bar" contentEditable={false} data-node-control>
        <div className="nb-editor-callout-types">
          <span className="nb-editor-callout-icon">{icon}</span>
          {(['note', 'tip', 'warning'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={`nb-node-type-btn${type === t ? ' is-active' : ''}`}
              onClick={() => updateAttributes({ type: t })}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="nb-node-icon-btn"
          onClick={deleteNode}
          title="Remove callout"
          aria-label="Remove callout"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="nb-editor-callout-title-wrap" contentEditable={false} data-node-control>
        <input
          type="text"
          className="nb-editor-callout-title-input"
          value={title}
          placeholder={`Optional ${type} heading…`}
          onChange={(e) => updateAttributes({ title: e.target.value })}
          aria-label="Callout title"
        />
      </div>
      <NodeViewContent className="nb-callout-body" />
    </NodeViewWrapper>
  );
}

export function SubscribeCardNodeView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const heading = String(node.attrs.heading || "Subscribe to Njorda's Notebook");
  const body = String(
    node.attrs.body || 'New essays, field notes, and devlogs delivered by email.'
  );

  return (
    <NodeViewWrapper
      className={`nb-inline-subscribe nb-editor-subscribe${selected ? ' is-selected' : ''}`}
      data-drag-handle
    >
      <div className="nb-editor-block-chrome" contentEditable={false} data-node-control>
        <span className="nb-editor-block-tag">
          <Mail size={12} /> Inline Subscribe Card
        </span>
        <button
          type="button"
          className="nb-node-icon-btn"
          onClick={deleteNode}
          title="Remove subscribe card"
          aria-label="Remove subscribe card"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="nb-editor-subscribe-fields" contentEditable={false} data-node-control>
        <input
          type="text"
          className="nb-editor-subscribe-heading"
          value={heading}
          placeholder="Subscribe card heading…"
          onChange={(e) => updateAttributes({ heading: e.target.value })}
          aria-label="Subscribe card heading"
        />
        <input
          type="text"
          className="nb-editor-subscribe-body"
          value={body}
          placeholder="Subscribe card description…"
          onChange={(e) => updateAttributes({ body: e.target.value })}
          aria-label="Subscribe card description"
        />
        <div className="nb-editor-subscribe-mock" aria-hidden="true">
          <span className="nb-editor-subscribe-mock-input">reader@example.com</span>
          <span className="nb-editor-subscribe-mock-btn">Subscribe</span>
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export function GalleryNodeView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const columns = node.attrs.columns === '3' ? '3' : '2';
  const items = Array.isArray(node.attrs.items) ? (node.attrs.items as GalleryItem[]) : [];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlRow, setShowUrlRow] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      const uploaded = await Promise.all(
        Array.from(files).map(async (file) => {
          const res = await api.uploadMedia(file);
          return { src: res.url, alt: '', caption: '' } satisfies GalleryItem;
        })
      );
      updateAttributes({ items: [...items, ...uploaded] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddUrl = () => {
    const clean = urlInput.trim();
    if (!clean) return;
    updateAttributes({ items: [...items, { src: clean, alt: '', caption: '' }] });
    setUrlInput('');
    setShowUrlRow(false);
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [picked] = next.splice(idx, 1);
    next.splice(target, 0, picked);
    updateAttributes({ items: next });
  };

  const updateItem = (idx: number, patch: Partial<GalleryItem>) => {
    const next = items.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    updateAttributes({ items: next });
  };

  const removeItem = (idx: number) => {
    updateAttributes({ items: items.filter((_, i) => i !== idx) });
  };

  return (
    <NodeViewWrapper
      className={`nb-editor-gallery-card${selected ? ' is-selected' : ''}`}
      data-drag-handle
    >
      <div className="nb-editor-block-chrome" contentEditable={false} data-node-control>
        <span className="nb-editor-block-tag">
          Photo Gallery ({items.length} {items.length === 1 ? 'photo' : 'photos'})
        </span>
        <div className="nb-editor-chrome-actions">
          <button
            type="button"
            className={`nb-node-type-btn${columns === '2' ? ' is-active' : ''}`}
            onClick={() => updateAttributes({ columns: '2' })}
            title="2 columns"
          >
            <Columns2 size={12} /> 2 cols
          </button>
          <button
            type="button"
            className={`nb-node-type-btn${columns === '3' ? ' is-active' : ''}`}
            onClick={() => updateAttributes({ columns: '3' })}
            title="3 columns"
          >
            <Columns3 size={12} /> 3 cols
          </button>
          <button
            type="button"
            className="nb-node-pill-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <Loader2 size={12} className="spin" /> : <ImagePlus size={12} />}
            <span>{uploading ? 'Uploading…' : 'Upload Photos'}</span>
          </button>
          <button
            type="button"
            className="nb-node-pill-btn"
            onClick={() => setShowUrlRow((v) => !v)}
          >
            <Plus size={12} /> URL
          </button>
          <button
            type="button"
            className="nb-node-icon-btn"
            onClick={deleteNode}
            title="Remove gallery"
            aria-label="Remove gallery"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        hidden
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {showUrlRow && (
        <div className="nb-editor-inline-row" contentEditable={false} data-node-control>
          <input
            type="url"
            className="nb-editor-mini-input"
            value={urlInput}
            placeholder="https://… or /media/…"
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddUrl();
              }
            }}
          />
          <button type="button" className="nb-node-pill-btn" onClick={handleAddUrl}>
            Add
          </button>
        </div>
      )}

      {uploadError && (
        <div className="nb-editor-node-error" contentEditable={false}>
          {uploadError}
        </div>
      )}

      {items.length === 0 ? (
        <div className="nb-editor-gallery-empty" contentEditable={false} data-node-control>
          <button
            type="button"
            className="nb-node-pill-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus size={14} /> Choose images to upload to R2
          </button>
        </div>
      ) : (
        <div
          className={`nb-gallery nb-gallery--cols-${columns} nb-editor-gallery-grid`}
          contentEditable={false}
          data-node-control
        >
          {items.map((item, idx) => (
            <div key={`${item.src}-${idx}`} className="nb-editor-gallery-item">
              <div className="nb-editor-gallery-thumb">
                <img src={item.src} alt={item.alt} />
                <div className="nb-editor-gallery-overlay">
                  <button
                    type="button"
                    className="nb-node-icon-btn"
                    onClick={() => moveItem(idx, -1)}
                    disabled={idx === 0}
                    title="Move left"
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <button
                    type="button"
                    className="nb-node-icon-btn"
                    onClick={() => moveItem(idx, 1)}
                    disabled={idx === items.length - 1}
                    title="Move right"
                  >
                    <ArrowRight size={12} />
                  </button>
                  <button
                    type="button"
                    className="nb-node-icon-btn nb-node-icon-btn--danger"
                    onClick={() => removeItem(idx)}
                    title="Remove photo"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <input
                type="text"
                className="nb-editor-mini-input"
                value={item.caption}
                placeholder="Caption…"
                onChange={(e) => updateItem(idx, { caption: e.target.value })}
              />
              <input
                type="text"
                className="nb-editor-mini-input"
                value={item.alt}
                placeholder="Alt text…"
                onChange={(e) => updateItem(idx, { alt: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}
    </NodeViewWrapper>
  );
}

export function EmbedNodeView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const url = String(node.attrs.url || '');
  const title = String(node.attrs.title || '');
  const [editing, setEditing] = useState(!url);
  const ytId = url ? extractYouTubeId(url) : null;

  return (
    <NodeViewWrapper
      className={`nb-editor-embed-card${selected ? ' is-selected' : ''}`}
      data-drag-handle
    >
      <div className="nb-editor-block-chrome" contentEditable={false} data-node-control>
        <span className="nb-editor-block-tag">
          {ytId ? <Video size={12} /> : <Link2 size={12} />}
          {ytId ? 'YouTube Embed' : 'Link Embed'}
        </span>
        <div className="nb-editor-chrome-actions">
          <button
            type="button"
            className="nb-node-pill-btn"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? 'Done' : 'Edit URL'}
          </button>
          <button
            type="button"
            className="nb-node-icon-btn"
            onClick={deleteNode}
            title="Remove embed"
            aria-label="Remove embed"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {editing && (
        <div className="nb-editor-embed-form" contentEditable={false} data-node-control>
          <input
            type="url"
            className="nb-editor-mini-input"
            value={url}
            placeholder="https://www.youtube.com/watch?v=… or https://…"
            onChange={(e) => updateAttributes({ url: e.target.value })}
            aria-label="Embed URL"
          />
          <input
            type="text"
            className="nb-editor-mini-input"
            value={title}
            placeholder="Card or video title…"
            onChange={(e) => updateAttributes({ title: e.target.value })}
            aria-label="Embed title"
          />
        </div>
      )}

      {url && ytId && (
        <div className="nb-embed nb-embed--video" contentEditable={false}>
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${ytId}`}
            title={title || 'Embedded YouTube video'}
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      )}

      {url && !ytId && (
        <div className="nb-embed-card" contentEditable={false}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {title || url} <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
          </a>
          <div className="nb-editor-embed-url">{url}</div>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export function FootnoteRefNodeView({ node, editor, selected }: ReactNodeViewProps) {
  const id = String(node.attrs.id || '1');

  const jumpToDefinition = () => {
    let targetPos: number | null = null;
    editor.state.doc.descendants((child, pos) => {
      if (child.type.name === 'footnoteDef' && String(child.attrs.id) === id) {
        targetPos = pos + 1;
        return false;
      }
      return true;
    });
    if (targetPos !== null) {
      editor.chain().focus().setTextSelection(targetPos).run();
    }
  };

  return (
    <NodeViewWrapper
      as="sup"
      className={`nb-fnref nb-editor-fnref${selected ? ' is-selected' : ''}`}
      contentEditable={false}
      data-node-control
    >
      <button
        type="button"
        className="nb-editor-fnref-btn"
        onClick={jumpToDefinition}
        title={`Jump to footnote [^${id}]`}
      >
        [{id}]
      </button>
    </NodeViewWrapper>
  );
}

export function FootnoteDefNodeView({
  node,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const id = String(node.attrs.id || '1');

  return (
    <NodeViewWrapper
      className={`nb-editor-fndef${selected ? ' is-selected' : ''}`}
    >
      <span className="nb-editor-fndef-badge" contentEditable={false} data-node-control>
        [^{id}]:
      </span>
      <NodeViewContent className="nb-editor-fndef-content" />
      <button
        type="button"
        className="nb-node-icon-btn"
        onClick={deleteNode}
        contentEditable={false}
        data-node-control
        title="Remove footnote"
        aria-label="Remove footnote"
      >
        <Trash2 size={13} />
      </button>
    </NodeViewWrapper>
  );
}
