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

type Parameter = Pick<FunctionParam, 'name' | 'type' | 'default' | 'cast'> & Partial<Pick<FunctionParam, 'length' | 'declared'>> & { context?: string };

/** Parameters that have an argument in a call */
export const callParameters = <T extends Parameter>(client: ClientCode, parameters: T[], isProcedure: boolean): T[] => {
   const { outputArguments } = customizations[client];
   const contexts = ['IN', 'VARIADIC', ...(outputArguments ? ['INOUT'] : []), ...(outputArguments && isProcedure ? ['OUT'] : [])];
   return parameters.filter(({ context }) => contexts.includes(context));
};

/** The ones the user gives a value to. In SQL Server every output parameter can have one */
export const isAskedParameter = (client: ClientCode, { context }: { context?: string }) =>
   context !== 'OUT' || customizations[client].outputArguments === 'declaredVariables';

/**
 * Arguments of a call. `values` has the ones typed by the user, in the order of the parameters: the others are left
 * out, and the ones that follow a left out default are passed by name. Where arguments have no name, that default is
 * written, or the keyword of the engine for it (the functions of SQL Server want it for the last arguments too).
 * With a `cast` other routines have the same name: all the arguments are written, with their types, or another one would run.
 * An output parameter without a value is NULL.
 */
export const buildRoutineArguments = (client: ClientCode, parameters: Parameter[], values: (string | undefined)[]): string[] => {
   const isOmitted = (i: number) => values[i] === undefined || (values[i] === '' && parameters[i].default !== undefined);
   const { namedArguments, omittedArgument } = customizations[client];
   const withCast = (i: number, value: string) => parameters[i].cast ? `${value}::${parameters[i].cast}` : value;
   const isOutput = (i: number) => ['OUT', 'INOUT'].includes(parameters[i].context) && parameters[i].default === undefined;
   const isWritten = (i: number) => !isOmitted(i) || isOutput(i) || !!parameters[i].cast || (omittedArgument && parameters[i].default !== undefined);
   const last = parameters.reduce((acc, _, i) => isWritten(i) ? i : acc, -1);
   const args: string[] = [];
   let isByName = false;

   for (const [i, { name, type, context, cast, default: defaultValue }] of parameters.slice(0, last + 1).entries()) {
      // All its values are typed together, as an array
      const prefix = context === 'VARIADIC' ? 'VARIADIC ' : '';
      if (isOmitted(i)) {
         if (defaultValue === undefined) args.push(withCast(i, 'NULL'));
         else if (cast) args.push(prefix + withCast(i, `(${defaultValue})`));
         else if (!namedArguments) args.push(omittedArgument ?? defaultValue);
         else isByName = true;
         continue;
      }
      const value = withCast(i, formatRoutineArgument(client, type, values[i]));
      args.push(isByName ? `${prefix}${/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name}"`} := ${value}` : `${prefix}${value}`);
   }
   return args;
};

/** Type as it was declared, if it wasn't changed */
const declaredType = ({ type, length, declared }: Parameter) => declared?.type === type && String(declared.length ?? '') === String(length ?? '')
   ? declared.sql
   : `${type}${length ? `(${length})` : ''}`;

/**
 * SQL that runs a procedure with the values typed by the user, in the order of `parameters` (the ones of `callParameters`).
 * Where the output parameters need variables, they are set before the call and shown after it.
 */
export const buildProcedureRun = (client: ClientCode, name: string, parameters: Parameter[], values: (string | undefined)[], schema?: string): string => {
   const args = buildRoutineArguments(client, parameters, values);
   const { outputArguments } = customizations[client];
   const outputs = [...parameters.entries()].filter(([, { context }]) => ['OUT', 'INOUT'].includes(context));
   if (!outputs.length || !outputArguments || outputArguments === 'values') return buildProcedureCall(client, name, args, schema);

   const isSession = outputArguments === 'sessionVariables';
   const variable = (parameter: Parameter) => isSession && !/^\w+$/.test(parameter.name)
      ? `@\`${parameter.name.replaceAll('`', '``')}\``
      : `@${parameter.name}`;
   const alias = (parameter: Parameter) => isSession ? `\`${parameter.name.replaceAll('`', '``')}\`` : `[${parameter.name.replaceAll(']', ']]')}]`;
   /** What it has before the call. A default value of SQL Server can be a word without quotes */
   const initial = (i: number) => {
      const { type, default: defaultValue } = parameters[i];
      const isTyped = values[i] !== undefined && values[i] !== '';
      if (isTyped || defaultValue === undefined) return isTyped ? formatRoutineArgument(client, type, values[i]) : 'NULL';
      return /^[a-z_]\w*$/i.test(defaultValue) && !/^null$/i.test(defaultValue) ? literalsOf(client).string(defaultValue) : defaultValue;
   };

   const before = outputs
      .filter(([, { context }]) => !isSession || context === 'INOUT')
      .map(([i, parameter]) => `${variable(parameter)}${isSession ? '' : ` ${declaredType(parameter)}`} = ${initial(i)}`);
   for (const [i, parameter] of outputs)
      args[i] = `${variable(parameter)}${isSession ? '' : ' OUTPUT'}`;

   return [
      ...(before.length ? [`${isSession ? 'SET' : 'DECLARE'} ${before.join(', ')}`] : []),
      buildProcedureCall(client, name, args, schema),
      `SELECT ${outputs.map(([, parameter]) => `${variable(parameter)} AS ${alias(parameter)}`).join(', ')}`
   ].map(statement => `${statement};`).join('\n');
};
