/*
 * Database error messages quote the values that caused them ("Duplicate entry 'mario@example.com'"):
 * before an error reaches an AI agent its values are masked, while table, column and constraint names stay
 * (the agent needs them to fix the SQL).
 */

const MASK = '…';

/** Patterns of the engines' messages that carry a value: the `value` group is masked */
const VALUE_PATTERNS: RegExp[] = [
   // MySQL/MariaDB: Duplicate entry 'x' for key 'users.email'
   /Duplicate entry '(?<value>(?:[^']|'')*)'/g,
   // MySQL/MariaDB: Incorrect integer value: 'x' for column / Truncated incorrect DOUBLE value: 'x'
   /value: '(?<value>(?:[^']|'')*)'/gi,
   // PostgreSQL: Key (email)=(x) already exists / Key (a, b)=(x, y) is not present in table "t"
   /\)=\((?<value>[^\n]*?)\)(?= (?:already exists|is not present|is still referenced|conflicts with))/g,
   // PostgreSQL: Failing row contains (1, x, null).
   /Failing row contains \((?<value>[^\n]*)\)/g,
   // PostgreSQL: invalid input syntax for type integer: "x"
   /invalid input (?:syntax|value) for (?:type )?[\w ]+: "(?<value>(?:[^"]|"")*)"/gi,
   // SQL Server: The duplicate key value is (x).
   /duplicate key value is \((?<value>[^\n]*)\)/gi,
   // SQL Server: Conversion failed when converting the varchar value 'x' to data type int
   /converting the [\w ]+ value '(?<value>(?:[^']|'')*)'/gi,
   // Firebird: Problematic key value is ("EMAIL" = 'x')
   /= '(?<value>(?:[^']|'')*)'\)/g
];

export function maskErrorValues (message: string): string {
   let masked = message;
   for (const pattern of VALUE_PATTERNS) {
      masked = masked.replace(pattern, (match: string, ...args: unknown[]) => {
         const { value } = args[args.length - 1] as { value: string };
         if (!value) return match;
         // The value closes every pattern (only quotes or brackets follow it)
         const offset = match.lastIndexOf(value);
         return match.slice(0, offset) + MASK + match.slice(offset + value.length);
      });
   }
   return masked;
}
