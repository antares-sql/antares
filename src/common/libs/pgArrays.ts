const element = (value: unknown): string => {
   if (value === null || value === undefined) return 'NULL';
   if (Array.isArray(value)) return pgArrayText(value);
   if (['number', 'bigint', 'boolean'].includes(typeof value)) return String(value);

   // Read as text: without quotes they are the same for PostgreSQL, also as texts
   if (['NaN', 'Infinity', '-Infinity'].includes(value as string)) return value as string;

   const text = value instanceof Uint8Array
      ? `\\x${Buffer.from(value).toString('hex')}`
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
   return `"${text.replace(/["\\]/g, '\\$&')}"`;
};

/** An array as PostgreSQL reads it: {1,NULL,"text"}. Not as JSON, whose \n is a plain n there */
export const pgArrayText = (values: unknown[]): string => `{${values.map(element).join(',')}}`;
