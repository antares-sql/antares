import { ClientCode } from 'common/interfaces/antares';
import { scanSql, splitStatements } from 'common/libs/sqlScanner';

interface StatementRangeParams {
   /** Current text of the editor */
   doc: string;
   /** Text that was run: the whole document, the selection or the query at the cursor */
   executed: string;
   /** Statement to find, from 1, as the main process counts them */
   index: number;
   client: ClientCode;
   /** Cursor when the script was run: picks the copy of the executed text if the document holds more than one */
   cursor?: number;
}

const nearestOccurrence = (doc: string, text: string, cursor: number): number | null => {
   let best: number | null = null;
   let bestDistance = Infinity;

   for (let position = doc.indexOf(text); position !== -1; position = doc.indexOf(text, position + 1)) {
      const distance = cursor < position ? position - cursor : Math.max(0, cursor - (position + text.length));
      if (distance < bestDistance) {
         best = position;
         bestDistance = distance;
      }
   }

   return best;
};

/**
 * Where statement N of a script that failed is in the editor: from/to without the comments before it, start where
 * the text the engine received begins (its error positions count from there). Null if the text changed since.
 */
export const statementRange = ({ doc, executed, index, client, cursor = 0 }: StatementRangeParams): { from: number; to: number; start: number } | null => {
   if (!executed.trim()) return null;

   const offset = nearestOccurrence(doc, executed, cursor);
   if (offset === null) return null;

   const { statements, ends } = splitStatements(executed, client, { final: true });
   const statement = statements[index - 1];
   if (!statement) return null;

   const start = executed.indexOf(statement, index > 1 ? ends[index - 2] : 0);
   if (start === -1) return null;

   const firstCode = scanSql(statement, client).find(segment =>
      segment.type !== 'comment' && /\S/.test(statement.slice(segment.start, segment.end)));
   const leading = firstCode ? firstCode.start + (statement.slice(firstCode.start).length - statement.slice(firstCode.start).trimStart().length) : 0;

   return { from: offset + start + leading, to: offset + start + statement.length, start: offset + start };
};
