import { useCallback, useEffect, useState } from 'react';
import { isNodeSelection, type Editor } from '@tiptap/core';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import {
  Bold,
  Check,
  Code,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  Link2,
  Strikethrough,
  Underline,
  Unlink,
  X,
} from 'lucide-react';

interface BubbleToolbarProps {
  editor: Editor;
}

const BUBBLE_OPTIONS: BubbleMenuProps['options'] = {
  placement: 'top',
  offset: 8,
  flip: true,
  shift: { padding: 12 },
};

export function BubbleToolbar({ editor }: BubbleToolbarProps) {
  const [linkMode, setLinkMode] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  useEffect(() => {
    const onSelectionUpdate = () => {
      if (editor.state.selection.empty) {
        setLinkMode(false);
      }
    };
    editor.on('selectionUpdate', onSelectionUpdate);
    return () => {
      editor.off('selectionUpdate', onSelectionUpdate);
    };
  }, [editor]);

  const shouldShow = useCallback<NonNullable<BubbleMenuProps['shouldShow']>>(
    ({ editor: ed, state }) => {
      if (state.selection.empty) return false;
      if (isNodeSelection(state.selection)) return false;
      if (ed.isActive('codeBlock')) return false;
      return true;
    },
    []
  );

  const openLinkEditor = () => {
    const existing = String(editor.getAttributes('link').href || '');
    setLinkUrl(existing);
    setLinkMode(true);
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const normalized =
        /^(?:https?:\/\/|mailto:|\/|#)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    }
    setLinkMode(false);
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinkMode(false);
    setLinkUrl('');
  };

  return (
    <BubbleMenu
      editor={editor}
      options={BUBBLE_OPTIONS}
      shouldShow={shouldShow}
    >
      <div className="nb-bubble-toolbar" role="toolbar" aria-label="Text formatting">
        {linkMode ? (
          <div className="nb-bubble-link-row">
            <input
              type="url"
              className="nb-bubble-link-input"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setLinkMode(false);
                }
              }}
            />
            <button
              type="button"
              className="nb-bubble-btn is-active"
              onClick={applyLink}
              title="Apply link"
              aria-label="Apply link"
            >
              <Check size={14} />
            </button>
            {editor.isActive('link') && (
              <button
                type="button"
                className="nb-bubble-btn"
                onClick={removeLink}
                title="Remove link"
                aria-label="Remove link"
              >
                <Unlink size={14} />
              </button>
            )}
            <button
              type="button"
              className="nb-bubble-btn"
              onClick={() => setLinkMode(false)}
              title="Cancel"
              aria-label="Cancel"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('bold') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleBold().run()}
              title="Bold (Cmd+B)"
              aria-label="Bold"
            >
              <Bold size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('italic') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              title="Italic (Cmd+I)"
              aria-label="Italic"
            >
              <Italic size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('underline') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              title="Underline (Cmd+U)"
              aria-label="Underline"
            >
              <Underline size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('strike') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              title="Strikethrough"
              aria-label="Strikethrough"
            >
              <Strikethrough size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('code') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleCode().run()}
              title="Inline code"
              aria-label="Inline code"
            >
              <Code size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('highlight') ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleHighlight().run()}
              title="Highlight (==text==)"
              aria-label="Highlight"
            >
              <Highlighter size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('link') ? ' is-active' : ''}`}
              onClick={openLinkEditor}
              title="Link"
              aria-label="Link"
            >
              <Link2 size={14} />
            </button>
            <span className="nb-bubble-divider" aria-hidden="true" />
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('heading', { level: 2 }) ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              title="Heading 2"
              aria-label="Heading 2"
            >
              <Heading2 size={14} />
            </button>
            <button
              type="button"
              className={`nb-bubble-btn${editor.isActive('heading', { level: 3 }) ? ' is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
              title="Heading 3"
              aria-label="Heading 3"
            >
              <Heading3 size={14} />
            </button>
          </>
        )}
      </div>
    </BubbleMenu>
  );
}
