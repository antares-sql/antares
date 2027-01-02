import { Marked } from 'marked';

import { escapeHtml, sanitizeHtml } from '@/libs/sanitize';
import type { ConnectionNote } from '@/stores/scratchpad';

/** Titles the note modals give to notes saved without one ("NOTE: <uid>", "QUERY: <uid>"...) */
const isAutomaticTitle = (note: ConnectionNote) => !note.title || note.title === `${note.type.toLocaleUpperCase()}: ${note.uid}`;

// Markdown marks at the start of a line (heading, quote, list, task) and inline emphasis
const lineMarks = /^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+(\[[ xX]\]\s+)?)+/;
const inlineMarks = /(\*\*|__|\*|_|~~|`)/g;

/** Name of a note in the list: the query name, otherwise the first line of its text without markdown marks */
export const noteTitle = (note: ConnectionNote): string => {
   if (note.type === 'query' && !isAutomaticTitle(note)) return note.title;

   const firstLine = note.note.split('\n').map(line => line.trim()).find(Boolean) ?? '';
   if (note.type === 'query') return firstLine;

   return firstLine.replace(lineMarks, '').replace(inlineMarks, '').trim() || firstLine;
};

/** What's in parentheses in the text of some HTML: never in its tags, or an attribute could end elsewhere and become code */
const parenthesesOrTag = /<[^>]*>| *\((?:<[^>]*>|[^<)])*\) */g;

// Links are shown without a target, images that are not embedded as their text (a note can come from someone else: loading
// them would tell a server, or a shared folder, that it was opened), list items without what's in parentheses (as the notes always did)
const marked = new Marked({
   renderer: {
      listitem ({ tokens }) {
         return `<li>${this.parser.parse(tokens).replace(parenthesesOrTag, match => match.startsWith('<') ? match : '')}</li>`;
      },
      link ({ tokens }) {
         return `<a>${this.parser.parseInline(tokens)}</a>`;
      },
      image ({ text, href }) {
         return /^data:image\//i.test(href) ? false : text || escapeHtml(href); // false: the default <img>
      }
   }
});

/** A note (or TODO) as HTML: its markdown with HTML tags escaped and the search term highlighted. It can come from an imported file */
export const renderNoteMarkdown = (text: string, searchTerm: string): string => {
   let escaped = text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');

   if (searchTerm) {
      const regexp = new RegExp(`(${searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      escaped = escaped.replace(regexp, '<span class="text-primary text-bold">$1</span>');
   }

   return sanitizeHtml(marked.parse(escaped, { async: false }) as string);
};

/**
 * Tab a saved query is inserted into: the selected tab when it is a query tab,
 * otherwise null, meaning a new query tab (also when the connection has no tabs)
 */
export const queryTargetTab = (selectedTab?: { uid: string; type?: string } | null): string | null =>
   selectedTab?.type === 'query' ? selectedTab.uid : null;
