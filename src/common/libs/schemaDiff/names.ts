import { ClientCode } from 'common/interfaces/antares';

import { TextContext } from './normalize';
import { isName, isSymbol, isWord, plainName, Token, tokenize } from './tokens';

/** Names a text can refer to. More than the ones it really does: a column can have the name of a table */
export interface TextNames {
   /** Where the server writes the schema, only the names with the one of the text */
   objects: Set<string>;
   all: Set<string>;
}

/** Where the case never makes two names, or not always: the same name is found anyway */
export const foldName = (client: ClientCode, name: string) => client === 'pg' ? name : name.toLowerCase();

/** A name with its schema in a text: nextval('app.seq'), 'app.seq'::regclass */
const QUALIFIED_TEXT = /^'(?:"((?:[^"]|"")*)"|([^."']+))\.(?:"((?:[^"]|"")*)"|([^."']+))'$/s;

/** nextval('seq') */
const PLAIN_TEXT = /^'(?:"((?:[^"]|"")*)"|([^."']+))'$/s;

/** `isQualified`: the server writes the schema of every name, the ones without it are columns or aliases */
export function namesIn (text: string, context: TextContext, isQualified: boolean): TextNames {
   const fold = (name: string) => foldName(context.client, name);
   const own = fold(context.schema);
   const names: TextNames = { objects: new Set(), all: new Set() };

   const visit = (tokens: Token[]) => tokens.forEach((token, i) => {
      if (token.type === 'body') return visit(tokenize(text.slice(token.start, token.end).replace(/^\$[^$]*\$|\$[^$]*\$$/g, ' '), context.client));
      if (token.type === 'string') {
         if (context.client === 'duckdb' && isSymbol(tokens[i - 1], '(') && isWord(tokens[i - 2], 'nextval')) {
            const [, quoted, plain] = PLAIN_TEXT.exec(token.text) ?? [];
            if (quoted ?? plain) names.objects.add(fold(quoted?.replaceAll('""', '"') ?? plain));
         }
         const [, quotedSchema, schema, quotedName, name] = QUALIFIED_TEXT.exec(token.text) ?? [];
         const found = quotedName?.replaceAll('""', '"') ?? name;
         if (found && fold(quotedSchema?.replaceAll('""', '"') ?? schema) === own) names.objects.add(fold(found));
         return;
      }
      if (!isName(token)) return;
      const name = fold(plainName(token));
      names.all.add(name);
      const isOwn = isSymbol(tokens[i - 1], '.') && tokens[i - 2] && isName(tokens[i - 2]) && fold(plainName(tokens[i - 2])) === own;
      if (!isQualified || isOwn) names.objects.add(name);
   });
   visit(tokenize(text, context.client));
   return names;
}
