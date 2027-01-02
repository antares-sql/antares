import { AlterFunctionParams, AlterRoutineParams, FunctionParam } from 'common/interfaces/antares';

/**
 * Text of the functions and procedures of PostgreSQL. It has more than the editor shows (volatility, costs, settings,
 * support functions...): a change replaces only its own part of what pg_get_functiondef() gives.
 */

/* eslint-disable camelcase */
export interface PgRoutineRow {
   oid: string;
   definition: string;
   /** Schema and name, quoted where they need it */
   qualified: string;
   /** Parameters as they are written in `definition` */
   arguments: string;
   /** Parameters that tell this routine from the others with its name */
   signature: string;
   /** Null for a procedure */
   result: string | null;
   /** With the schema only if it's not in the search_path. It's the one of the rows, if it returns more than one */
   return_type: string | null;
   /** The type is one of the server and not of the user */
   is_builtin_type: boolean;
   returns_set: boolean;
   comment: string | null;
}

export interface PgParameterRow {
   parameter_name: string | null;
   parameter_mode: 'i' | 'o' | 'b' | 'v' | 't';
   data_type: string;
   is_builtin_type: boolean;
   parameter_default: string | null;
   /** Only where others have the name of the routine: the type with its schema */
   cast_type: string | null;
}
/* eslint-enable camelcase */

/** Type with its schema if it's not one of the server: the same text with any search_path */
const typeSql = (oid: string) => `(SELECT CASE WHEN COALESCE(e.typnamespace, t.typnamespace) = 'pg_catalog'::regnamespace THEN format_type(t.oid, NULL)
   ELSE quote_ident(n.nspname) || '.' || quote_ident(COALESCE(e.typname, t.typname)) || CASE WHEN e.oid IS NULL THEN '' ELSE '[]' END END
   FROM pg_catalog.pg_type t
   LEFT JOIN pg_catalog.pg_type e ON e.oid = t.typelem AND t.typtype = 'b' AND t.typlen = -1
   JOIN pg_catalog.pg_namespace n ON n.oid = COALESCE(e.typnamespace, t.typnamespace)
   WHERE t.oid = ${oid})`;

/** Types of the parameters of a routine `p`, null if no other one has its name. An aggregate has one too, for the server */
export const OVERLOAD_SQL = `CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_proc o
      WHERE o.pronamespace = p.pronamespace AND o.proname = p.proname AND o.oid <> p.oid AND (o.prokind = 'p') = (p.prokind = 'p'))
   THEN COALESCE((SELECT string_agg(${typeSql('a.type')}, ', ' ORDER BY a.position) FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS a(type, position)), '') END`;

export const CAST_TYPE_SQL = `CASE WHEN ${OVERLOAD_SQL} IS NOT NULL THEN ${typeSql('a.type')} END`;

const CONTEXTS = { i: 'IN', o: 'OUT', b: 'INOUT', v: 'VARIADIC' };

/** The types of the server are shown in uppercase, as in the lists of the app. In quotes it would be another name */
const shownType = (type: string, isBuiltin: boolean) => isBuiltin && !type.includes('"') ? type.toUpperCase() : type;

/** The columns of RETURNS TABLE are parameters for the catalog, but they are written with the type of the result */
export const routineParameters = (rows: PgParameterRow[]): FunctionParam[] => rows
   .filter(({ parameter_mode: mode }) => mode !== 't')
   .map(row => ({
      name: row.parameter_name || null,
      type: shownType(row.data_type, row.is_builtin_type),
      length: '',
      context: CONTEXTS[row.parameter_mode as keyof typeof CONTEXTS],
      default: row.parameter_default ?? undefined,
      ...(row.cast_type ? { cast: row.cast_type } : {})
   } as FunctionParam));

interface RoutineText {
   /** LANGUAGE and the other options, one on each line */
   options: string;
   /** From AS, RETURN or BEGIN ATOMIC to the end */
   body: string;
}

export function splitRoutine (row: PgRoutineRow): RoutineText {
   const kind = row.result === null ? 'PROCEDURE' : 'FUNCTION';
   const header = `CREATE OR REPLACE ${kind} ${row.qualified}(${row.arguments})\n${row.result === null ? '' : ` RETURNS ${row.result}\n`}`;
   const rest = row.definition.slice(header.length);
   const body = rest.search(/^(AS |RETURN|BEGIN ATOMIC)/m);
   if (!row.definition.startsWith(header) || body < 0) throw new Error(`The definition of ${row.qualified} can't be read`);
   return { options: rest.slice(0, body), body: rest.slice(body).trimEnd() };
}

export function routineInfos (row: PgRoutineRow) {
   const { options, body } = splitRoutine(row);
   const isTable = row.result?.startsWith('TABLE(');
   return {
      // The body of the SQL standard has no quotes, nor AS
      sql: body.replace(/^AS /, ''),
      security: isDefiner(options) ? 'DEFINER' : 'INVOKER',
      language: LANGUAGE.exec(options)?.[1],
      signature: row.signature,
      ...(row.result === null
         ? {}
         : {
            returns: isTable ? row.result : `${row.returns_set ? 'SETOF ' : ''}${shownType(row.return_type, row.is_builtin_type)}`
         })
   };
}

const LANGUAGE = /^ LANGUAGE (.+)$/m;
/** The line of the options without a value: the ones of SET are written after it, one on each line */
const OPTIONS = /^ (?!SET |LANGUAGE |TRANSFORM |SUPPORT )[^\n]+\n/m;
const isDefiner = (options: string) => / SECURITY DEFINER\b/.test(OPTIONS.exec(options)?.[0] ?? '');

function changedOptions (options: string, original: { language?: string; security: string }, routine: { language?: string; security?: string }) {
   if (routine.language && routine.language !== original.language)
      options = options.replace(LANGUAGE, () => ` LANGUAGE ${routine.language}`);
   if (!routine.security || routine.security === original.security) return options;
   return routine.security === 'DEFINER'
      ? options.replace(LANGUAGE, line => `${line}\n SECURITY DEFINER`)
      : options.replace(OPTIONS, line => line.replace(' SECURITY DEFINER', '').replace(/^\n$/, ''));
}

const sameParameter = (a: FunctionParam, b: FunctionParam) => a.context === b.context && (a.name || '') === (b.name || '') && a.type === b.type;

/** Only a name that was already there is written as it is: in a typed one the case doesn't count, as in the code that uses it */
const parameterName = (name: string | null, known: Set<string>, quote: (name: string) => string) =>
   !name ? '' : known.has(name) || !/^[a-z_\u0080-\uffff][\w$\u0080-\uffff]*$/i.test(name) ? quote(name) : name;

const isOutput = ({ context }: FunctionParam) => ['OUT', 'INOUT'].includes(context);

export interface RoutineChange {
   /** Can be created over the one that is there: otherwise it has to be dropped first */
   isReplaced: boolean;
   /** Name and types, to refer to the one that is created */
   created: string;
   create: string;
}

/** Statement that creates a routine as it is, with the edited parts changed. With `isReplaced` it still has its old name */
export function changedRoutine (row: PgRoutineRow, parameters: FunctionParam[], routine: AlterRoutineParams | AlterFunctionParams, quote: (name: string) => string): RoutineChange {
   const text = splitRoutine(row);
   const original = routineInfos(row);
   const kind = row.result === null ? 'PROCEDURE' : 'FUNCTION';
   const edited = routine.parameters ?? parameters;
   const isSameSignature = edited.length === parameters.length && edited.every((param, i) => sameParameter(param, parameters[i]));
   const defaultOf = ({ default: value, context }: FunctionParam) => context === 'OUT' ? '' : value?.trim() ?? '';
   const isSameDefaults = isSameSignature && edited.every((param, i) => defaultOf(param) === defaultOf(parameters[i]));
   // The server refuses to take a default value away
   const isReplaceable = isSameSignature && edited.every((param, i) => defaultOf(param) || !defaultOf(parameters[i]));

   const known = new Set(parameters.map(({ name }) => name));
   const argumentsSql = isSameDefaults
      ? row.arguments
      : edited.map(param => [
         param.context, parameterName(param.name, known, quote), param.type, defaultOf(param) && `DEFAULT ${defaultOf(param)}`
      ].filter(Boolean).join(' ')).join(', ');

   const returns = 'returns' in routine ? routine.returns : undefined;
   const isSameReturns = !returns || returns === original.returns;
   // With output parameters the type comes from them: if they change, the old one would be refused
   const isDerived = isSameReturns && !isSameSignature && !row.returns_set && parameters.some(isOutput) && edited.some(isOutput);
   const returnsSql = row.result === null || isDerived ? '' : ` RETURNS ${isSameReturns ? row.result : returns}\n`;

   let options = changedOptions(text.options, original, routine);
   if (!isSameReturns && !/^\s*(SETOF|TABLE)\b/i.test(returns)) options = options.replace(OPTIONS, line => line.replace(/ ROWS \S+/, '').replace(/^\n$/, ''));

   const body = routine.sql === original.sql ? text.body : /^\s*(RETURN\b|BEGIN\s+ATOMIC\b)/i.test(routine.sql) ? routine.sql : `AS ${routine.sql}`;
   const isReplaced = isReplaceable && isSameReturns;
   const name = isReplaced ? row.qualified : `${quote(routine.schema)}.${quote(routine.name)}`;
   return {
      isReplaced,
      created: `${name}(${edited.map(({ context, type }) => `${context} ${type}`).join(', ')})`,
      create: `CREATE ${isReplaced ? 'OR REPLACE ' : ''}${kind} ${name}(${argumentsSql})\n${returnsSql}${options}${body}`
   };
}
