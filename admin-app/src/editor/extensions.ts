import { mergeAttributes, Node, type Extensions } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Underline from '@tiptap/extension-underline';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';
import type { GalleryItem } from '../types';
import {
  CalloutNodeView,
  CodeBlockNodeView,
  EmbedNodeView,
  FootnoteDefNodeView,
  FootnoteRefNodeView,
  GalleryNodeView,
  ImageNodeView,
  PullquoteNodeView,
  SubscribeCardNodeView,
} from './NodeViews';

const lowlight = createLowlight(common);

function isNodeControlEvent(event: Event): boolean {
  if (event.type.startsWith('drag') || event.type === 'drop') return false;
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  return Boolean(target.closest('[data-node-control]'));
}

export const CustomCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
}).configure({ lowlight });

export const CaptionedImageNode = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
}).configure({
  allowBase64: false,
  inline: false,
});

export const PullquoteNode = Node.create({
  name: 'pullquote',
  group: 'block',
  content: '(paragraph | bulletList | orderedList | blockquote)+',
  defining: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'blockquote.nb-pullquote' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['blockquote', mergeAttributes(HTMLAttributes, { class: 'nb-pullquote' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PullquoteNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const CalloutNode = Node.create({
  name: 'callout',
  group: 'block',
  content: '(paragraph | bulletList | orderedList | blockquote | codeBlock | horizontalRule)+',
  defining: true,
  selectable: true,

  addAttributes() {
    return {
      type: { default: 'note' },
      title: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'aside.nb-callout' }];
  },

  renderHTML({ HTMLAttributes }) {
    const type = HTMLAttributes.type || 'note';
    return ['aside', mergeAttributes(HTMLAttributes, { class: `nb-callout nb-callout--${type}` }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const SubscribeCardNode = Node.create({
  name: 'subscribeBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      heading: { default: "Subscribe to Njorda's Notebook" },
      body: { default: 'New essays, field notes, and devlogs delivered by email.' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-subscribe-widget]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'nb-inline-subscribe' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SubscribeCardNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const GalleryNode = Node.create({
  name: 'gallery',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      columns: { default: '2' },
      items: { default: [] as GalleryItem[] },
    };
  },

  parseHTML() {
    return [{ tag: 'div.nb-gallery' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'nb-gallery' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(GalleryNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const EmbedNode = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      url: { default: '' },
      title: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div.nb-embed-card' }, { tag: 'div.nb-embed' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'nb-embed-card' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const FootnoteRefNode = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: { default: '1' },
    };
  },

  parseHTML() {
    return [{ tag: 'sup.nb-fnref' }];
  },

  renderHTML({ HTMLAttributes }) {
    const id = String(HTMLAttributes.id || '1');
    return ['sup', { class: 'nb-fnref' }, `[${id}]`];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteRefNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export const FootnoteDefNode = Node.create({
  name: 'footnoteDef',
  group: 'block',
  content: 'inline*',
  defining: true,
  selectable: true,

  addAttributes() {
    return {
      id: { default: '1' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-footnote-def]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-footnote-def': 'true' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteDefNodeView, {
      stopEvent: ({ event }) => isNodeControlEvent(event),
    });
  },
});

export function createEditorExtensions(): Extensions {
  return [
    StarterKit.configure({
      codeBlock: false,
      link: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4] },
    }),
    Underline,
    Highlight.configure({ multicolor: false }),
    Link.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      HTMLAttributes: {
        rel: 'noopener noreferrer',
      },
    }),
    Placeholder.configure({
      placeholder: ({ node }) =>
        node.type.name === 'heading'
          ? 'Section heading…'
          : "Write your entry, or press '/' to insert blocks…",
    }),
    CustomCodeBlock,
    CaptionedImageNode,
    PullquoteNode,
    CalloutNode,
    SubscribeCardNode,
    GalleryNode,
    EmbedNode,
    FootnoteRefNode,
    FootnoteDefNode,
  ];
}
