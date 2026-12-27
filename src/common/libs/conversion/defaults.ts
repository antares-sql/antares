import { ClientCode } from 'common/interfaces/antares';
import { ColumnKind, ModelDefault, TargetDefault } from 'common/interfaces/conversion';

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Current date or time, in any of the engines */
const NOW = new RegExp(`^(?:${[
   'current_timestamp', 'current_date', 'current_time', 'localtimestamp', 'localtime', 'now', 'sysdate', 'curdate', 'curtime',
   'current_localtimestamp', 'current_localtime', 'get_current_timestamp', 'transaction_timestamp', 'statement_timestamp', 'clock_timestamp',
   'getdate', 'sysdatetime', 'sysdatetimeoffset', 'getutcdate', 'sysutcdatetime', 'today'
].join('|')})(?:\\(\\d*\\))?$`, 'i');

/** Without the parentheses around the whole expression */
function unwrap (text: string): string {
   let value = text.trim();
   while (value.startsWith('(') && value.endsWith(')')) {
      let depth = 0;
      const end = [...value].findIndex(char => {
         if (char === '(') depth++;
         if (char === ')') depth--;
         return depth === 0;
      });
      if (end !== value.length - 1) break;
      value = value.slice(1, -1).trim();
   }
   return value;
}

/** Without the casts to a type written by PostgreSQL and DuckDB: 'a'::character varying, CAST('a' AS VARCHAR) */
function withoutCasts (text: string): string {
   const cast = /^CAST\((.*) AS [\w\s]+(?:\([\d,\s]+\))?\)$/is.exec(text);
   if (cast) return withoutCasts(unwrap(cast[1]));
   const suffix = /^(.*?)::(?:"(?:[^"]|"")+"|[\w.]|\s(?=\w))+(?:\([\d,\s]+\))?(?:\[\])?$/is.exec(text);
   return suffix ? withoutCasts(unwrap(suffix[1])) : text;
}

/** What the default of a column is, from the text of the server */
export function parseDefault (client: ClientCode, text: string | null | undefined): ModelDefault | undefined {
   if (text === null || text === undefined) return undefined;
   const value = withoutCasts(unwrap(String(text)));
   if (!value) return { kind: 'string', value: '' };

   if (/^NULL$/i.test(value)) return { kind: 'null' };
   if (/^(?:true|false)$/i.test(value)) return { kind: 'boolean', value: /^true$/i.test(value) };
   if (NUMBER.test(value)) return { kind: 'number', value };
   if (NOW.test(value)) return { kind: 'now' };

   const bits = /^b'([01]+)'$/i.exec(value);
   if (bits) return { kind: 'number', value: BigInt(`0b${bits[1]}`).toString() };

   const string = /^N?'((?:[^']|'')*)'$/is.exec(value) ?? (client === 'sqlite' ? /^"([^"]*)"$/s.exec(value) : null);
   if (string) {
      const content = string[1].replaceAll('\'\'', '\'');
      if (client === 'firebird' && /^(?:now|today)$/i.test(content)) return { kind: 'now' };
      return { kind: 'string', value: ['mysql', 'maria'].includes(client) ? content.replace(/\\(.)/gs, '$1') : content };
   }
   return { kind: 'expression', value: String(text) };
}

const FORMATS: Partial<Record<ColumnKind, RegExp>> = {
   date: /^(?!0000)\d{4}-(?!00)\d{2}-(?!00)\d{2}$/,
   time: /^(?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d+)?)?$/,
   timestamp: /^(?!0000)\d{4}-(?!00)\d{2}-(?!00)\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/,
   uuid: /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
};

/**
 * A constant for a column of the destination, null when it has no equivalent. `now`: its expression for the current time.
 * `longText`: MySQL has no defaults for the texts stored apart
 */
export function convertDefault (value: ModelDefault, kind: ColumnKind, { now, isLongText }: { now?: string; isLongText?: boolean }): TargetDefault | null {
   if (value.kind === 'now') return now ? { kind: 'expression', value: now } : null;
   if (value.kind === 'expression' || value.kind === 'null' || isLongText) return null;
   const text = String(value.value);

   switch (kind) {
      case 'boolean':
         if (value.kind === 'boolean') return value;
         return /^(?:0+|1|t|f|true|false)$/i.test(text) ? { kind: 'boolean', value: /^(?:1|t|true)$/i.test(text) } : null;
      case 'integer':
      case 'decimal':
      case 'float':
         if (value.kind === 'boolean') return { kind: 'number', value: value.value ? '1' : '0' };
         return NUMBER.test(text.trim()) ? { kind: 'number', value: text.trim() } : null;
      case 'date':
      case 'time':
      case 'timestamp':
      case 'uuid':
         return FORMATS[kind].test(text) ? { kind: 'string', value: text } : null;
      case 'text':
      case 'enum':
         return { kind: 'string', value: text };
      default:
         return null; // Binaries, JSON, instants with a zone
   }
}
