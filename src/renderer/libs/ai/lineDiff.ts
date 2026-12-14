export interface DiffLine { type: 'same' | 'add' | 'del'; text: string }

const lines = (text: string) => text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');

/**
 * Line diff (longest common subsequence) of a tab's SQL and the version the agent suggests.
 * `null` when either side has more than `maxLines` lines: the card then shows the new SQL only.
 */
export function lineDiff (before: string, after: string, maxLines = 2000): DiffLine[] | null {
   const a = lines(before);
   const b = lines(after);
   if (a.length > maxLines || b.length > maxLines) return null;

   // lcs[i][j] = length of the LCS of a[i..] and b[j..]
   const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
   for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--)
         lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
   }

   const out: DiffLine[] = [];
   let i = 0;
   let j = 0;
   while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
         out.push({ type: 'same', text: a[i] });
         i++;
         j++;
      }
      else if (lcs[i + 1][j] >= lcs[i][j + 1])
         out.push({ type: 'del', text: a[i++] });
      else
         out.push({ type: 'add', text: b[j++] });
   }
   while (i < a.length) out.push({ type: 'del', text: a[i++] });
   while (j < b.length) out.push({ type: 'add', text: b[j++] });
   return out;
}
