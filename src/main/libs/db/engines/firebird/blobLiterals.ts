/** Literals are limited in length: longer BLOBs are concatenated from chunks */
const LITERAL_CHUNK = 8000;

export function binaryLiteral (data: Buffer, isBlob: boolean): string {
   const hex = data.toString('hex').toUpperCase();
   if (!isBlob || data.length <= LITERAL_CHUNK) return `X'${hex}'`;

   const chunks = hex.match(new RegExp(`.{1,${LITERAL_CHUNK * 2}}`, 'g'));
   return `CAST(X'${chunks[0]}' AS BLOB SUB_TYPE BINARY)${chunks.slice(1).map(chunk => ` || X'${chunk}'`).join('')}`;
}

export function textBlobLiteral (text: string, quote: (text: string) => string): string {
   if (text.length <= LITERAL_CHUNK) return quote(text);

   const chunks: string[] = [];
   for (let i = 0; i < text.length;) {
      // Not between the two halves of a character
      const end = /[\uD800-\uDBFF]/.test(text[i + LITERAL_CHUNK - 1] ?? '') ? i + LITERAL_CHUNK - 1 : i + LITERAL_CHUNK;
      chunks.push(quote(text.slice(i, end)));
      i = end;
   }
   return `CAST(${chunks[0]} AS BLOB SUB_TYPE TEXT)${chunks.slice(1).map(chunk => ` || ${chunk}`).join('')}`;
}
