import { ClientCode } from 'common/interfaces/antares';
import { scanSql } from 'common/libs/sqlScanner';

type TokenType = 'word' | 'symbol' | 'string' | 'identifier' | 'body' | 'comment';

export interface Token {
   type: TokenType;
   /** As it's compared */
   text: string;
   /** Where it is in the original text. `end` is exclusive */
   start: number;
   end: number;
   /** Of the body of a routine written in SQL */
   tokens?: Token[];
}

export const isMySQL = (client: ClientCode) => client === 'mysql' || client === 'maria';

/** Letters of a name that doesn't need its quotes */
const PLAIN_NAME: Partial<Record<ClientCode, RegExp>> = {
   pg: /^[a-z_][a-z\d_]*$/,
   firebird: /^[A-Z][A-Z\d_$]*$/
};
const ANY_CASE_NAME = /^[a-z_]\w*$/i;

/** Languages of PostgreSQL where the spaces are only layout: elsewhere (Python) they are part of the program */
const FREE_LAYOUT = ['sql', 'plpgsql'];

function nameOf (quoted: string) {
   const close = quoted[quoted.length - 1];
   return quoted.slice(1, -1).split(close + close).join(close);
}

export const isName = ({ type }: Token) => type === 'word' || type === 'identifier';
export const isSymbol = (token: Token | undefined, symbol: string) => token?.type === 'symbol' && token.text === symbol;
export const isWord = (token: Token | undefined, word: string) => token?.type === 'word' && token.text.toLowerCase() === word;

/** The name of a token, without quotes */
export const plainName = (token: Token) => /^["`[]/.test(token.text) ? nameOf(token.text) : token.text;

export function tokenize (sql: string, client: ClientCode): Token[] {
   const tokens: Token[] = [];
   const bodies: { token: Token; text: string }[] = [];

   for (const { type, start, end } of scanSql(sql, client)) {
      const text = sql.slice(start, end);
      switch (type) {
         case 'code':
            for (const { 0: word, index } of text.matchAll(/[\w$#@\u0080-￿]+|\S/g))
               tokens.push({ type: /[\w$#@\u0080-￿]/.test(word) ? 'word' : 'symbol', text: word, start: start + index, end: start + index + word.length });
            break;
         case 'identifier': {
            const name = nameOf(text);
            const quote = { mssql: '[', mysql: '`', maria: '`' }[client as string] ?? '"';
            const quoted = quote === '[' ? `[${name.replaceAll(']', ']]')}]` : `${quote}${name.split(quote).join(quote + quote)}${quote}`;
            tokens.push({ type: 'identifier', text: (PLAIN_NAME[client] ?? ANY_CASE_NAME).test(name) ? name : quoted, start, end });
            break;
         }
         case 'dollar': {
            const tag = /^\$[^$]*\$/.exec(text)[0];
            const token: Token = { type: 'body', text: '', start, end };
            tokens.push(token);
            bodies.push({ token, text: text.slice(tag.length, -tag.length) });
            break;
         }
         case 'comment':
         case 'hint':
            // The end of the line is what ends a comment
            tokens.push({ type: 'comment', text: `${text.replaceAll('\r\n', '\n').trimEnd()}\n`, start, end });
            break;
         default:
            // The quotes in a text can be written in two ways
            tokens.push({ type: 'string', text: isMySQL(client) ? text.replace(/\\(.)/gs, (escape, char) => char === '\'' ? '\'\'' : char === '"' ? char : escape) : text, start, end });
      }
   }

   if (bodies.length) {
      const language = tokens.find((_token, i) => isWord(tokens[i - 1], 'language'))?.text.toLowerCase();
      for (const { token, text } of bodies) {
         if (!language || FREE_LAYOUT.includes(language)) token.tokens = tokenize(text, client);
         token.text = token.tokens ? join(token.tokens) : text;
      }
   }
   return tokens;
}

export const join = (tokens: Token[]) => tokens.map(({ text }) => text).join(' ');
