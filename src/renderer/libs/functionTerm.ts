import { Customizations } from 'common/interfaces/customizations';

const MACRO_KEYS: Record<string, string> = {
   'database.function': 'database.macro',
   'database.newFunction': 'database.newMacro',
   'database.createNewFunction': 'database.createNewMacro',
   'database.editFunction': 'database.editMacro',
   'database.deleteFunction': 'database.deleteMacro',
   'database.functionBody': 'database.macroDefinition'
};

/** i18n key of a text about functions, with the name the engine gives them (customization `functionTerm`) */
export const functionTermKey = (key: string, customizations?: Pick<Customizations, 'functionTerm'>): string =>
   customizations?.functionTerm === 'macro' ? MACRO_KEYS[key] ?? key : key;
