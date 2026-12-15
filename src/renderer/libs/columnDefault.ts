import { TableField } from 'common/interfaces/antares';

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

/** SQL string literal: inner quotes doubled */
export const quoteLiteral = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;

/** Value of a string literal, also followed by a cast (`'abc'::character varying`); anything else as it is */
export const unquoteLiteral = (literal: string) => {
   const match = literal.match(/^'((?:[^']|'')*)'/);
   return match ? match[1].replaceAll('\'\'', '\'') : literal;
};

/** Literal of a custom value: numbers of numeric columns stay unquoted, everything else is a string */
export const customLiteral = (value: string, group: string) =>
   numericGroups.includes(group) && isNumber(value) ? value.trim() : quoteLiteral(value);

export const draftFromField = (field: TableField, storages: string[]): DefaultDraft => {
   const type: DefaultKind = field.generated ? 'generated' : (field.defaultType as DefaultKind) || 'noval';
   const value = field.default ?? '';

   return {
      type,
      custom: type === 'custom' ? unquoteLiteral(value) : '',
      expression: type === 'expression' ? value.replace(/ on update.*$/i, '') : '',
      onUpdate: field.onUpdate || '',
      generated: field.generated || '',
      storage: field.generatedStorage || storages[0] || ''
   };
};

/** ON UPDATE goes with a default, not with auto increment or generated columns */
export const hasOnUpdate = (type: DefaultKind) => !['autoincrement', 'generated'].includes(type);

export const applyDraft = (field: TableField, draft: DefaultDraft, group: string): DefaultPatch => {
   // A generated column has no default: its values come from the expression
   const isGenerated = draft.type === 'generated' && !!draft.generated.trim();
   const patch: DefaultPatch = {
      default: field.default,
      // The kind the modal reopens on; generated columns are recognized by their expression
      defaultType: draft.type !== 'generated' ? draft.type : isGenerated ? field.defaultType : 'noval',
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
         break;
      case 'null':
         patch.default = 'NULL';
         break;
      case 'custom':
         patch.default = customLiteral(draft.custom, group);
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

/** Standard expressions that work on every engine */
export const expressionSuggestions = (group: string) => group === 'time' ? ['CURRENT_TIMESTAMP'] : [];
