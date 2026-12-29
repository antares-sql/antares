/**
 * String literal of the engines whose statements end at the first NUL character (SQLite, DuckDB): it's written as a mark
 * that the text doesn't have, replaced by the engine. `nul`: SQL of the character
 */
export const quoteWithNul = (text: string, nul: string) => {
   const quote = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;
   if (!text.includes('\0')) return quote(text);

   let mark = '\\0';
   while (text.includes(mark)) mark = `\\${mark}`;
   return `replace(${quote(text.replaceAll('\0', mark))}, ${quote(mark)}, ${nul})`;
};
