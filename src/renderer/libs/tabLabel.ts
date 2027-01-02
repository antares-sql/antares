/** What a workspace tab shows: the texts are i18n keys where they depend on the language */
export interface TabLabel {
   icon: string;
   name?: string;
   /** Name of the tabs of new elements */
   nameKey?: string;
   /** Number of the query tabs without a title of their own (no file, not named by the AI agent), shown also when the name is cut */
   index?: number;
   /** Temporary tab: the next element opened replaces it */
   isTemp: boolean;
   /** What the tab is about, e.g. "Edit: table" */
   prefixKey?: string;
   typeKey?: string;
}

interface LabelledTab {
   type?: string;
   elementType?: string;
   elementName?: string;
   overload?: string;
   schema?: string;
   content?: string;
   filePath?: string;
   index?: number;
   ai?: { title?: string };
   comparison?: { source: { schema: string }; target: { schema: string } };
}

/** Query tabs can be named after their content: enough for any tab and its tooltip, not a whole script */
const MAX_NAME = 200;

const elementIcons: Record<string, string> = {
   table: 'table',
   view: 'view',
   materializedView: 'view',
   trigger: 'trigger-function',
   routine: 'routine',
   function: 'function',
   triggerFunction: 'function',
   scheduler: 'scheduler',
   userType: 'shapes',
   sequence: 'number'
};

/** New element tabs have kebab-case types (`trigger-function`), the others camelCase (`triggerFunction`) */
const normalizeType = (elementType = '') => {
   const type = elementType.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
   return type === 'procedure' ? 'routine' : type;
};

/** A table or a view of the structure */
export const iconOfTable = ({ type, temporary, externalFile }: { type?: string; temporary?: string; externalFile?: string }) =>
   type !== 'table' ? 'view' : temporary ? 'table+clock' : externalFile ? 'table+arrow' : 'table';

/** Tooltip of a table whose rows are not in the database as the ones of the others */
export const hintOfTable = ({ temporary, externalFile }: { temporary?: string; externalFile?: string }, t: (key: string, params?: Record<string, unknown>) => string) =>
   temporary ? t(`database.temporaryTableHint.${temporary}`) : externalFile ? t('database.externalTableHint', { file: externalFile }) : undefined;

/** Icon of a database element: the actions on it add their badge (`+plus` new, `+pencil` edit, `+minus` delete) */
export const iconOfElement = (elementType?: string) => elementIcons[normalizeType(elementType)] ?? 'table';

/** Name of a routine, with the types of its parameters if others have the same one */
export const routineName = (name: string, overload?: string) => overload === undefined ? name : `${name}(${overload})`;

const cleanName = (name = '') => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

export const tabLabel = (tab: LabelledTab): TabLabel => {
   const { type = '' } = tab;
   const isTemp = type.includes('temp-');

   if (type === 'query') {
      return {
         icon: tab.ai ? 'chat+spark' : tab.filePath ? 'file+code' : 'code',
         name: cleanName(tab.ai?.title || tab.elementName || tab.content) || 'Query',
         index: tab.filePath || tab.ai?.title ? undefined : tab.index,
         isTemp
      };
   }

   if (type === 'schema-diagram')
      return { icon: 'diagram', name: tab.schema, isTemp, typeKey: 'database.schemaDiagram' };

   if (type === 'schema-diff') {
      const { source, target } = tab.comparison ?? {};
      const names = [source?.schema, target?.schema].filter(Boolean);
      return { icon: 'compare', name: [...new Set(names)].join(' → ') || tab.schema, isTemp, typeKey: 'database.comparison.title' };
   }

   const elementType = normalizeType(tab.elementType);
   const icon = iconOfElement(elementType);
   const typeKey = `database.${elementType}`;

   if (type.startsWith('new-')) {
      return {
         icon: `${icon}+plus`,
         nameKey: `database.new${elementType.charAt(0).toUpperCase()}${elementType.slice(1)}`,
         isTemp,
         prefixKey: 'general.new',
         typeKey
      };
   }

   const isData = ['data', 'temp-data'].includes(type);
   return {
      icon: isData ? icon : `${icon}+pencil`,
      name: cleanName(routineName(tab.elementName, tab.overload)),
      isTemp,
      prefixKey: isData ? 'general.data' : 'general.edit',
      typeKey
   };
};
