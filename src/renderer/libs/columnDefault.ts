import { TableField } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';

/** What the default of a column is, as chosen in the default modal of the table editor */
export type DefaultKind = 'noval' | 'custom' | 'null' | 'autoincrement' | 'expression' | 'generated';

/** State of the default modal: the fields of every kind, so switching kind does not lose what was written */
export interface DefaultDraft {
   type: DefaultKind;
   /** Custom value as the user writes it, without quotes */
   custom: string;
   expression: string;
   onUpdate: string;
   generated: string;
   storage: string;
}

export type DefaultPatch = Pick<TableField, 'default' | 'defaultType' | 'autoIncrement' | 'generated' | 'generatedStorage' | 'onUpdate'>;

const numericGroups = ['integer', 'float'];

const isNumber = (value: string) => value.trim() !== '' && !isNaN(+value);

/** SQL string literal: inner quotes doubled, and backslashes too where the server reads them as escapes (MySQL) */
export const quoteLiteral = (value: string, backslashEscapes = false) =>
   `'${(backslashEscapes ? value.replaceAll('\\', '\\\\') : value).replaceAll('\'', '\'\'')}'`;

/** A single string literal, optionally followed by a cast (`'abc'::character varying(10)`) */
const singleLiteral = /^'((?:[^']|'')*)'(?:::[\w\s".,()[\]]+)?$/;
const singleEscapedLiteral = /^'((?:[^'\\]|\\[\s\S]|'')*)'$/;

const escapedChars: Record<string, string> = { 0: '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' };

const literalPattern = (backslashEscapes: boolean) => backslashEscapes ? singleEscapedLiteral : singleLiteral;

/** Value of a single string literal; anything else as it is */
export const unquoteLiteral = (literal: string, backslashEscapes = false) => {
   const match = literal.match(literalPattern(backslashEscapes));
   if (!match) return literal;
   return backslashEscapes
      ? match[1].replace(/''|\\([\s\S])/g, (_, char?: string) => char === undefined ? '\'' : escapedChars[char] ?? char)
      : match[1].replaceAll('\'\'', '\'');
};

/** Literal of a custom value: numbers of numeric columns stay unquoted, everything else is a string */
export const customLiteral = (value: string, group: string, backslashEscapes = false) =>
   numericGroups.includes(group) && isNumber(value) ? value.trim() : quoteLiteral(value, backslashEscapes);

/** Kind the modal opens on */
const kindOf = (field: TableField, backslashEscapes: boolean): DefaultKind => {
   if (field.generated) return 'generated';
   // Starts with a quote but is more than a literal (e.g. 'a' || 'b'): editing it as a value would cut it
   if (field.defaultType === 'custom' && field.default?.startsWith('\'') && !literalPattern(backslashEscapes).test(field.default))
      return 'expression';
   return (field.defaultType as DefaultKind) || 'noval';
};

export const draftFromField = (field: TableField, storages: string[], backslashEscapes = false): DefaultDraft => {
   const type = kindOf(field, backslashEscapes);
   const value = field.default ?? '';

   return {
      type,
      custom: type === 'custom' ? unquoteLiteral(value, backslashEscapes) : '',
      expression: type === 'expression' ? value.replace(/ on update.*$/i, '') : '',
      onUpdate: field.onUpdate || '',
      generated: field.generated || '',
      storage: field.generatedStorage || storages[0] || ''
   };
};

/** ON UPDATE goes with a default, not with auto increment or generated columns */
export const hasOnUpdate = (type: DefaultKind) => !['autoincrement', 'generated'].includes(type);

export const applyDraft = (field: TableField, draft: DefaultDraft, group: string, backslashEscapes = false): DefaultPatch => {
   const isSameKind = draft.type === kindOf(field, backslashEscapes);
   // A generated column has no default: its values come from the expression
   const isGenerated = draft.type === 'generated' && !!draft.generated.trim();
   const patch: DefaultPatch = {
      default: field.default,
      // The kind the modal reopens on, untouched when it doesn't change: any difference marks the table as changed
      defaultType: draft.type === 'generated'
         ? isGenerated ? field.defaultType : 'noval'
         : isSameKind ? field.defaultType : draft.type,
      autoIncrement: false,
      generated: isGenerated ? draft.generated.trim() : undefined,
      generatedStorage: isGenerated ? (draft.storage || undefined) as TableField['generatedStorage'] : undefined,
      onUpdate: field.onUpdate
   };

   switch (draft.type) {
      case 'generated':
      case 'noval':
         patch.default = null;
         break;
      case 'autoincrement':
         patch.autoIncrement = true;
         // Servers refuse a default on an auto increment column
         if (!isSameKind) patch.default = null;
         break;
      case 'null':
         patch.default = 'NULL';
         break;
      case 'custom':
         // An unchanged value keeps the literal as the server wrote it ('0', 'abc'::character varying)
         patch.default = isSameKind && field.default && draft.custom === unquoteLiteral(field.default, backslashEscapes)
            ? field.default
            : customLiteral(draft.custom, group, backslashEscapes);
         break;
      case 'expression':
         patch.default = draft.expression;
         break;
   }

   if (!hasOnUpdate(draft.type))
      patch.onUpdate = field.onUpdate ? null : field.onUpdate;
   else if (draft.onUpdate || field.onUpdate)
      patch.onUpdate = draft.onUpdate;

   return patch;
};

/** Clause the column definition will get, '' when it has none */
export const defaultPreview = (patch: DefaultPatch, storages: string[]) => {
   if (patch.generated) {
      const storage = storages.length > 1 && patch.generatedStorage ? ` ${patch.generatedStorage}` : '';
      return `AS (${patch.generated})${storage}`;
   }
   if (patch.autoIncrement) return 'AUTO_INCREMENT';

   const parts: string[] = [];
   if (patch.default !== null && patch.default !== undefined) parts.push(`DEFAULT ${patch.default || '\'\''}`);
   if (patch.onUpdate) parts.push(`ON UPDATE ${patch.onUpdate}`);
   return parts.join(' ');
};

/** Expressions the server accepts as default of the column, from its type */
export const expressionSuggestions = (field: TableField, customizations: Customizations) => {
   const typeName = field.type?.toUpperCase();
   const expression = customizations.currentDefaults?.[typeName];
   if (!expression || field.isArray) return [];

   // As in the DDL, which writes the precision only of the types that have a length
   const hasLength = customizations.dataTypes?.some(group => group.types.some(type => type.name === typeName && type.length));
   const precision = hasLength && Number(field.datePrecision) ? `(${field.datePrecision})` : '';
   return [expression.replace('{precision}', precision)];
};
