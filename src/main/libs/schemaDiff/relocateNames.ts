import { SchemaSnapshot } from 'common/interfaces/schemaDiff';
import { isName, isSymbol, isWord, plainName, Token, tokenize } from 'common/libs/schemaDiff/tokens';

/**
 * Texts of a schema for another one: the name of the first before the ones of its objects becomes the name of the second.
 * An alias can have the name of the schema: before the name of a column, that is not of an object too, it stays.
 */
export function createRelocator (from: SchemaSnapshot, to: SchemaSnapshot, quote: (name: string) => string): (sql: string) => string {
   const { client } = to;
   const fold = (name: string) => client === 'pg' ? name : name.toLowerCase();
   const objects = new Set([...from.tables, ...from.objects].map(({ name }) => fold(name)));
   const columns = new Set(from.tables.flatMap(table => table.columns.map(({ name }) => fold(name))));

   /** Where the same extension is in the destination */
   const extensionSchemas = new Map<string, string>();
   for (const [schema, names] of Object.entries(to.extensionNames ?? {})) for (const name of names) extensionSchemas.set(name, schema);
   const own = fold(from.name);

   /** The schema to write, undefined to leave the one there is */
   const schemaOf = (schema: string, name: string): string | undefined => {
      if (from.extensionNames?.[schema]?.includes(name)) return extensionSchemas.get(name);
      if (fold(schema) !== own || (columns.has(fold(name)) && !objects.has(fold(name)))) return undefined;
      return to.name;
   };

   const relocate = (sql: string): string => {
      if (!sql) return sql;
      const tokens = tokenize(sql, client);
      let result = '';
      let last = 0;
      const replace = ({ start, end }: Pick<Token, 'start' | 'end'>, text: string) => {
         result += sql.slice(last, start) + text;
         last = end;
      };

      for (let i = 0; i < tokens.length; i++) {
         const token = tokens[i];
         if (token.type === 'body') {
            const text = sql.slice(token.start, token.end);
            const tag = /^\$[^$]*\$/.exec(text)[0];
            replace(token, tag + relocate(text.slice(tag.length, -tag.length)) + tag);
         }
         else if (isName(token) && isSymbol(tokens[i + 1], '.') && !isSymbol(tokens[i - 1], '.')) {
            let name = tokens[i + 2] ? plainName(tokens[i + 2]) : '';
            for (let j = i + 3; tokens[i + 2]?.type === 'symbol' && tokens[j]?.type === 'symbol' && !isSymbol(tokens[j], ')'); j++) name += tokens[j].text; // An operator
            const schema = schemaOf(plainName(token), name);
            if (schema !== undefined) replace(token, quote(schema));
         }
         // nextval('app.seq'::regclass), nextval('app.seq')
         else if (token.type === 'string' && (isWord(tokens[i + 3], 'regclass') || (isWord(tokens[i - 2], 'nextval') && isSymbol(tokens[i - 1], '(')))) {
            const [, quoted, plain, rest] = /^'(?:"((?:[^"]|"")*)"|([^."]+))\.(.*)$/s.exec(token.text) ?? [];
            if (rest && fold(quoted?.replaceAll('""', '"') ?? plain) === own) replace(token, `'${quote(to.name).replaceAll('\'', '\'\'')}.${rest}`);
         }
      }
      return result + sql.slice(last);
   };
   return relocate;
}
