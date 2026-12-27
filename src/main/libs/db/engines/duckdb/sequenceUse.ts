/** Names in the nextval() calls of a default */
const sequenceNames = (value: string) => [...value.matchAll(/nextval\('((?:[^']|'')+)'\)/gi)].map(match => match[1].replaceAll('\'\'', '\''));

/** Whether the default of a column takes its values from a sequence, named with its schema or without */
export const usesSequence = (columnDefault: string, name: string, quotedName: string) =>
   sequenceNames(columnDefault).some(used => used === name || used.endsWith(`.${name}`) || used.endsWith(quotedName));
