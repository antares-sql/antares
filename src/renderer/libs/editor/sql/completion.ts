import {
   acceptCompletion,
   autocompletion,
   completeAnyWord,
   Completion,
   CompletionContext,
   completionKeymap,
   CompletionResult,
   CompletionSource,
   snippetCompletion
} from '@codemirror/autocomplete';
import { keywordCompletionSource } from '@codemirror/lang-sql';
import { Extension, Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';

import { yieldingToAppShortcuts } from '../keymap';
import { AliasTarget, resolveTableAlias } from './aliases';
import { completionScope } from './clause';
import { SqlDialectDefinition } from './dialects';

/** Kind of a completion: also selects its icon (`cm-completionIcon-<type>`) */
export type SqlEntityType = 'table' | 'view' | 'materializedView' | 'trigger' | 'routine' | 'function' | 'scheduler' | 'schema' | 'column';

export interface SqlEntity {
   name: string;
   type: SqlEntityType;
}

export interface SqlCompletionProvider {
   /** Elements of the current schema (tables, views, routines, ...) */
   getEntities: () => SqlEntity[];
   /** Columns of the tables named in the query, offered with the other elements */
   getQueryColumns: (query: string) => Promise<string[]>;
   /** Columns of a table (of the current schema if not given), when its name or alias is followed by a dot; null if it's not a table */
   getTableColumns: (table: string, schema?: string) => Promise<string[] | null>;
   /**
    * Tables, views and routines of a schema, when its name is followed by a dot; null if it's not a schema.
    * The schemas of an attached database are `database.schema`, and what follows `database.` are those schemas too
    */
   getSchemaElements: (schema: string) => Promise<SqlEntity[] | null>;
}

export interface SqlCompletionOptions {
   definition: SqlDialectDefinition;
   provider: SqlCompletionProvider;
   activateOnTyping: boolean;
}

const identifier = /^[\w$]*$/;
/** `name.partial`, or `schema.table.partial` */
const afterDot = /(?:([\w$]+)\.)?([\w$]+)\.([\w$]*)$/;
/** Boost of schema elements over keywords and words of the document (Ace score 1000) */
const entityBoost = 50;

const columnOption = (column: string): Completion => ({ label: column, type: 'column', detail: 'column', boost: entityBoost });

/** Columns of a table, or of a subquery or CTE: its named columns, then those its `*` brings in */
const targetColumns = async (provider: SqlCompletionProvider, target: AliasTarget): Promise<string[] | null> => {
   if (!('columns' in target)) return provider.getTableColumns(target.table, target.schema);
   const expanded = await Promise.all(target.expand.map(inner => targetColumns(provider, inner)));
   return [...new Set([...target.columns, ...expanded.flatMap(columns => columns ?? [])])];
};

/**
 * After a dot: `alias.` or `table.` → the columns of that table, `schema.` → the elements of that schema,
 * `schema.table.` → the columns of that table, `database.schema.` → the elements of that schema
 */
export const afterDotSource = (provider: SqlCompletionProvider): CompletionSource => async (context: CompletionContext) => {
   const match = context.matchBefore(afterDot);
   if (!match) return null;
   const [, qualifier, name, partial] = afterDot.exec(match.text);
   const result = (options: Completion[] | undefined): CompletionResult | null => options?.length
      ? { from: context.pos - partial.length, options, validFor: identifier }
      : null;

   const elementOptions = async (schema: string) => (await provider.getSchemaElements(schema))
      ?.map(entity => ({ label: entity.name, type: entity.type, detail: entity.type, boost: entityBoost }));

   if (qualifier) {
      const elements = await elementOptions(`${qualifier}.${name}`);
      return result(elements ?? (await provider.getTableColumns(name, qualifier))?.map(columnOption));
   }

   // An alias of the statement hides a table with the same name, as in SQL; a table hides a schema
   const target = resolveTableAlias(context.state.doc.toString(), context.pos, name) ?? { table: name };
   const columns = await targetColumns(provider, target);
   if (columns?.length) return result(columns.map(columnOption));

   return result(await elementOptions(name));
};

/** Sources that never answer right after `something.` */
const notAfterDot = (source: CompletionSource): CompletionSource => (context: CompletionContext) =>
   context.matchBefore(afterDot) ? null : source(context);

/** Keywords are inserted upper case, to tell them apart from names and values */
const keywordsSource = (definition: SqlDialectDefinition): CompletionSource =>
   keywordCompletionSource(definition.dialect, true, label => ({ label, type: 'keyword', detail: 'keyword', boost: -1 }));

const snippetsSource = (definition: SqlDialectDefinition): CompletionSource => {
   const snippets = (definition.snippets ?? []).map(snippet => snippetCompletion(snippet.template, {
      label: snippet.label,
      type: 'snippet',
      detail: 'snippet'
   }));

   return (context: CompletionContext) => {
      if (!snippets.length) return null;
      const word = context.matchBefore(/[\w$*]+/);
      if (!word && !context.explicit) return null;
      return { from: word ? word.from : context.pos, options: snippets, validFor: /^[\w$*]*$/ };
   };
};

/**
 * Schema elements, dialect keywords and words of the document in a single list:
 * like Ace, a label offered by more than one of them is shown once.
 */
const wordsSource = (definition: SqlDialectDefinition, provider: SqlCompletionProvider): CompletionSource => {
   const keywords = keywordsSource(definition);

   return async (context: CompletionContext) => {
      const word = context.matchBefore(/[\w$]+/);
      if (!word && !context.explicit) return null;

      // Only what fits the clause at the cursor: no triggers after FROM, no columns where a table is named...
      const scope = completionScope(context.state.sliceDoc(0, word ? word.from : context.pos));
      const [columns, keywordResult, localResult] = await Promise.all([
         scope.columns ? provider.getQueryColumns(context.state.doc.toString()) : [],
         keywords(context),
         completeAnyWord(context)
      ]);

      const options = new Map<string, Completion>();
      const add = (completion: Completion) => {
         if (!options.has(completion.label)) options.set(completion.label, completion);
      };

      for (const entity of provider.getEntities()) {
         if (scope.entities === 'all' || scope.entities.includes(entity.type))
            add({ label: entity.name, type: entity.type, detail: entity.type, boost: entityBoost });
      }
      for (const column of columns)
         add({ label: column, type: 'column', detail: 'column', boost: entityBoost });
      const keywordLabels = new Set<string>();
      for (const keyword of keywordResult?.options ?? []) {
         add(keyword);
         keywordLabels.add(keyword.label.toLowerCase());
      }
      // A keyword already written lower case in the document is offered once, as keyword
      for (const local of localResult?.options ?? []) {
         if (!keywordLabels.has(local.label.toLowerCase()))
            add({ ...local, type: 'local', detail: 'local', boost: -2 });
      }

      return {
         from: word ? word.from : context.pos,
         options: [...options.values()],
         validFor: identifier
      } as CompletionResult;
   };
};

export const sqlCompletion = ({ definition, provider, activateOnTyping }: SqlCompletionOptions): Extension => [
   autocompletion({
      activateOnTyping,
      icons: true,
      override: [
         afterDotSource(provider),
         notAfterDot(wordsSource(definition, provider)),
         notAfterDot(snippetsSource(definition))
      ]
   }),
   // Like Ace, Tab accepts the selected completion (before indentation)
   Prec.highest(keymap.of(yieldingToAppShortcuts([{ key: 'Tab', run: acceptCompletion }, ...completionKeymap])))
];
