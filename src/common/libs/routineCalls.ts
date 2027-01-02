import customizations from 'common/customizations';
import { FLOAT, NUMBER } from 'common/fieldTypes';
import { ClientCode, FunctionParam } from 'common/interfaces/antares';
import { literalsOf } from 'common/libs/sqlLiterals';

/** Fills a call template ({schema}, {name}, {params} or {arguments}) from customizations */
const fill = (template: string, name: string, params: string[], schema = '') => template
   // Replacer functions: names may contain "$" (valid in PostgreSQL), which string replacements interpret
   .replaceAll('{schema}', () => schema)
   .replaceAll('{name}', () => name)
   .replaceAll('{arguments}', () => params.length ? `(${params.join(',')})` : '')
   .replaceAll('{params}', () => params.join(','));

/** SQL that runs a stored procedure, e.g. CALL p(1,'a') / EXECUTE PROCEDURE "p"(1,'a') */
export const buildProcedureCall = (client: ClientCode, name: string, params: string[] = [], schema?: string) =>
   fill(customizations[client].procedureCall, name, params, schema);

/** SQL that calls a function, e.g. SELECT `f` (1) / SELECT f(1), or SELECT * FROM f(1) when it returns a table */
export const buildFunctionCall = (client: ClientCode, name: string, params: string[] = [], schema?: string, isTable = false) =>
   fill((isTable && customizations[client].tableFunctionCall) || customizations[client].functionCall, name, params, schema);

/** Without a declared type, a text that is a number is passed as a number */
const isNumeric = (type: string | null, value: string) => type
   ? [...NUMBER, ...FLOAT].includes(type)
   : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value.trim());

/** A routine argument typed by the user: numbers as they are, anything else as a quoted string literal */
export const formatRoutineArgument = (client: ClientCode, type: string | null, value: string) =>
   isNumeric(type, String(value)) ? value : literalsOf(client).string(String(value));

/**
 * Arguments of a call. `values` has the ones typed by the user, in the order of the parameters: the others are left
 * out, and the ones that follow a left out default are passed by name. Where arguments have no name, that default is
 * written, or the keyword of the engine for it (the functions of SQL Server want it for the last arguments too).
 */
export const buildRoutineArguments = (client: ClientCode, parameters: (Pick<FunctionParam, 'name' | 'type' | 'default'> & { context?: string })[], values: (string | undefined)[]): string[] => {
   const isOmitted = (i: number) => values[i] === undefined || (values[i] === '' && parameters[i].default !== undefined);
   const { namedArguments, omittedArgument } = customizations[client];
   const isWritten = (i: number) => !isOmitted(i) || (omittedArgument && parameters[i].default !== undefined);
   const last = parameters.reduce((acc, _, i) => isWritten(i) ? i : acc, -1);
   const args: string[] = [];
   let isByName = false;

   for (const [i, { name, type, context, default: defaultValue }] of parameters.slice(0, last + 1).entries()) {
      if (isOmitted(i)) {
         if (defaultValue === undefined) args.push('NULL');
         else if (!namedArguments) args.push(omittedArgument ?? defaultValue);
         else isByName = true;
         continue;
      }
      const value = formatRoutineArgument(client, type, values[i]);
      // All its values are typed together, as an array
      const prefix = context === 'VARIADIC' ? 'VARIADIC ' : '';
      args.push(isByName ? `${prefix}${/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name}"`} := ${value}` : `${prefix}${value}`);
   }
   return args;
};
