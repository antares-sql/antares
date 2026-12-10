/**
 * Fuzzy matcher of the command palette: the query letters must appear in order in the text.
 * Word starts and consecutive letters score more, skipped letters a little less.
 */

export interface FuzzyMatch {
   score: number;
   /** Positions in the text of the matched letters, for highlighting */
   indices: number[];
}

const WORD_START_BONUS = 3;
const CONSECUTIVE_BONUS = 4;
const SKIP_PENALTY = 0.1;
const WORD_SEPARATORS = new Set([' ', '_', '.', '-', '/', '(', ':']);

/** One normalized char per original char, so that positions stay aligned with the text */
const normalizeChars = (text: string): string[] =>
   Array.from(text, c => c.normalize('NFD').replace(/\p{Mn}/gu, '').charAt(0).toLowerCase());

/** A text normalized once (labels don't change while typing) */
export interface PreparedText {
   chars: string[];
}

export const prepareText = (text: string): PreparedText => ({ chars: normalizeChars(text) });

const isWordStart = (chars: string[], i: number) => i === 0 || WORD_SEPARATORS.has(chars[i - 1]);

const matchFrom = (query: string[], text: string[], start: number): FuzzyMatch | null => {
   const indices = [start];
   let score = 1 + (isWordStart(text, start) ? WORD_START_BONUS : 0) - start * SKIP_PENALTY;
   let pos = start;

   for (let q = 1; q < query.length; q++) {
      let found = -1;
      for (let i = pos + 1; i < text.length; i++) {
         if (text[i] === query[q]) {
            found = i;
            break;
         }
      }
      if (found === -1) return null;

      score += 1;
      if (found === pos + 1) score += CONSECUTIVE_BONUS;
      else if (isWordStart(text, found)) score += WORD_START_BONUS;
      score -= (found - pos - 1) * SKIP_PENALTY;

      indices.push(found);
      pos = found;
   }

   return { score, indices };
};

export const fuzzyMatch = (query: string, text: string | PreparedText): FuzzyMatch | null => {
   const q = normalizeChars(query.trim()).filter(c => c !== ' ');
   if (!q.length) return { score: 0, indices: [] };

   const chars = typeof text === 'string' ? normalizeChars(text) : text.chars;
   let best: FuzzyMatch | null = null;

   // Every occurrence of the first letter is a possible start: the leftmost one is not always the best
   for (let i = 0; i < chars.length; i++) {
      if (chars[i] !== q[0]) continue;
      const match = matchFrom(q, chars, i);
      if (!match) break; // later starts can't match either
      if (!best || match.score > best.score) best = match;
   }

   return best;
};

const escapeHtml = (c: string) => c
   .replace(/&/g, '&amp;')
   .replace(/</g, '&lt;')
   .replace(/>/g, '&gt;')
   .replace(/"/g, '&quot;');

export const highlightMatch = (text: string, indices: number[]): string => {
   const marked = new Set(indices);
   return Array.from(text, (c, i) => marked.has(i) ? `<mark>${escapeHtml(c)}</mark>` : escapeHtml(c)).join('');
};
