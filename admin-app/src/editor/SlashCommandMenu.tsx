import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import {
  Asterisk,
  Code2,
  Heading2,
  Heading3,
  ImagePlus,
  Images,
  Info,
  List,
  ListOrdered,
  Mail,
  Minus,
  Quote,
  TextQuote,
  Video,
} from 'lucide-react';

export interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: ReactNode;
  run: (editor: Editor, helpers: { openImagePicker: () => void }) => void;
}

function getNextFootnoteId(editor: Editor): string {
  let maxNum = 0;
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'footnoteRef' || node.type.name === 'footnoteDef') {
      const n = Number.parseInt(String(node.attrs.id || ''), 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  });
  return String(maxNum + 1);
}

export function insertFootnoteAtCursor(editor: Editor): void {
  const id = getNextFootnoteId(editor);
  editor.chain().focus().insertContent({ type: 'footnoteRef', attrs: { id } }).run();

  const endPos = editor.state.doc.content.size;
  editor
    .chain()
    .focus()
    .insertContentAt(endPos, {
      type: 'footnoteDef',
      attrs: { id },
    })
    .setTextSelection(endPos + 1)
    .run();
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'h2',
    label: 'Heading 2',
    description: 'Major section heading',
    keywords: ['h2', 'heading', 'title', 'section'],
    icon: <Heading2 size={15} />,
    run: (editor) => {
      editor.chain().focus().setHeading({ level: 2 }).run();
    },
  },
  {
    id: 'h3',
    label: 'Heading 3',
    description: 'Subsection heading',
    keywords: ['h3', 'heading', 'subheading'],
    icon: <Heading3 size={15} />,
    run: (editor) => {
      editor.chain().focus().setHeading({ level: 3 }).run();
    },
  },
  {
    id: 'bulletList',
    label: 'Bullet List',
    description: 'Unordered list of notes',
    keywords: ['ul', 'bullet', 'list', 'unordered'],
    icon: <List size={15} />,
    run: (editor) => {
      editor.chain().focus().toggleBulletList().run();
    },
  },
  {
    id: 'orderedList',
    label: 'Numbered List',
    description: 'Ordered step-by-step list',
    keywords: ['ol', 'ordered', 'number', 'list'],
    icon: <ListOrdered size={15} />,
    run: (editor) => {
      editor.chain().focus().toggleOrderedList().run();
    },
  },
  {
    id: 'blockquote',
    label: 'Blockquote',
    description: 'Standard indented quotation',
    keywords: ['quote', 'blockquote', 'citation'],
    icon: <TextQuote size={15} />,
    run: (editor) => {
      editor.chain().focus().toggleBlockquote().run();
    },
  },
  {
    id: 'pullquote',
    label: 'Pull Quote',
    description: 'Large editorial callout quote',
    keywords: ['pullquote', 'pull', 'quote', 'editorial'],
    icon: <Quote size={15} />,
    run: (editor) => {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'pullquote',
          content: [{ type: 'paragraph' }],
        })
        .run();
    },
  },
  {
    id: 'callout',
    label: 'Callout Box',
    description: 'Note, tip, or warning aside box',
    keywords: ['callout', 'note', 'tip', 'warning', 'aside', 'box'],
    icon: <Info size={15} />,
    run: (editor) => {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'callout',
          attrs: { type: 'note', title: '' },
          content: [{ type: 'paragraph' }],
        })
        .run();
    },
  },
  {
    id: 'codeBlock',
    label: 'Code Block',
    description: 'Syntax-highlighted fenced code block',
    keywords: ['code', 'codeblock', 'pre', 'snippet'],
    icon: <Code2 size={15} />,
    run: (editor) => {
      editor.chain().focus().toggleCodeBlock().run();
    },
  },
  {
    id: 'image',
    label: 'Image Upload (R2)',
    description: 'Upload an image directly to R2 storage',
    keywords: ['image', 'photo', 'picture', 'upload', 'r2'],
    icon: <ImagePlus size={15} />,
    run: (_editor, helpers) => {
      helpers.openImagePicker();
    },
  },
  {
    id: 'gallery',
    label: 'Photo Gallery',
    description: '2- or 3-column photo grid with captions',
    keywords: ['gallery', 'photos', 'grid', 'images'],
    icon: <Images size={15} />,
    run: (editor) => {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'gallery',
          attrs: { columns: '2', items: [] },
        })
        .run();
    },
  },
  {
    id: 'embed',
    label: 'YouTube / Link Embed',
    description: 'Embed a YouTube video or rich link card',
    keywords: ['embed', 'youtube', 'video', 'link', 'card'],
    icon: <Video size={15} />,
    run: (editor) => {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'embed',
          attrs: { url: '', title: '' },
        })
        .run();
    },
  },
  {
    id: 'subscribeBlock',
    label: 'Subscribe CTA Card',
    description: 'Inline email subscription card',
    keywords: ['subscribe', 'newsletter', 'cta', 'email'],
    icon: <Mail size={15} />,
    run: (editor) => {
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
        .run();
    },
  },
  {
    id: 'footnote',
    label: 'Footnote',
    description: 'Insert numbered footnote reference & note',
    keywords: ['footnote', 'note', 'reference', 'citation'],
    icon: <Asterisk size={15} />,
    run: (editor) => {
      insertFootnoteAtCursor(editor);
    },
  },
  {
    id: 'horizontalRule',
    label: 'Divider',
    description: 'Dashed horizontal section divider',
    keywords: ['divider', 'hr', 'line', 'separator', 'rule'],
    icon: <Minus size={15} />,
    run: (editor) => {
      editor.chain().focus().setHorizontalRule().run();
    },
  },
];

export interface SlashMatch {
  from: number;
  to: number;
  query: string;
}

export function detectSlashCommand(editor: Editor): SlashMatch | null {
  const { state } = editor;
  const { selection } = state;
  if (!selection.empty) return null;

  const { $from } = selection;
  const parentName = $from.parent.type.name;
  if (parentName !== 'paragraph' && parentName !== 'heading') return null;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const match = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9 _-]*)$/);
  if (!match) return null;

  const query = match[1] || '';
  const slashOffsetInParent = $from.parentOffset - query.length - 1;
  const blockStart = $from.start();

  return {
    from: blockStart + slashOffsetInParent,
    to: selection.from,
    query,
  };
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.includes(q))
  );
}

interface SlashCommandMenuProps {
  items: SlashCommandItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  onSelect: (item: SlashCommandItem) => void;
  onHoverIndex: (index: number) => void;
}

export function SlashCommandMenu({
  items,
  selectedIndex,
  position,
  onSelect,
  onHoverIndex,
}: SlashCommandMenuProps) {
  return (
    <div
      className="nb-slash-menu"
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      role="listbox"
      aria-label="Insert block"
    >
      <div className="nb-slash-menu-head">Insert block</div>
      {items.length === 0 ? (
        <div className="nb-slash-empty">No matching blocks</div>
      ) : (
        <div className="nb-slash-list">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`nb-slash-item${idx === selectedIndex ? ' is-selected' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(item);
              }}
              onMouseEnter={() => onHoverIndex(idx)}
              role="option"
              aria-selected={idx === selectedIndex}
            >
              <span className="nb-slash-item-icon">{item.icon}</span>
              <span className="nb-slash-item-copy">
                <span className="nb-slash-item-label">{item.label}</span>
                <span className="nb-slash-item-desc">{item.description}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
