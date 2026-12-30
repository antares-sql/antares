import { literalsOf } from 'common/libs/sqlLiterals';

const list = (types: string[]) => types.map(type => `'${type}'`).join(', ');
const NUMBERS = ['tinyint', 'smallint', 'int', 'bigint', 'bit', 'decimal', 'numeric', 'money', 'smallmoney', 'real', 'float'];

const property = (column: string, name: string) => `SQL_VARIANT_PROPERTY(${column}, '${name}')`;
const baseOf = (column: string) => `CONVERT(varchar(128), ${property(column, 'BaseType')})`;

/** Text of the value in a sql_variant. Alone CONVERT cuts it by its type: "May  1 2024 10:30AM", 6 digits of a FLOAT, 2 decimals of a MONEY */
export function variantText (column: string) {
   return `CASE ${baseOf(column)}
      WHEN 'float' THEN CONVERT(nvarchar(max), CONVERT(float, ${column}), 3)
      WHEN 'real' THEN CONVERT(nvarchar(max), CONVERT(real, ${column}), 3)
      WHEN 'money' THEN CONVERT(nvarchar(max), CONVERT(money, ${column}), 2)
      WHEN 'smallmoney' THEN CONVERT(nvarchar(max), CONVERT(smallmoney, ${column}), 2)
      WHEN 'smalldatetime' THEN CONVERT(nvarchar(max), ${column}, 120)
${['date', 'time', 'datetime', 'datetime2', 'datetimeoffset'].map(type => `      WHEN '${type}' THEN CONVERT(nvarchar(max), ${column}, 121)`).join('\n')}
      WHEN 'binary' THEN CONVERT(nvarchar(max), CONVERT(varbinary(8000), ${column}), 1)
      WHEN 'varbinary' THEN CONVERT(nvarchar(max), CONVERT(varbinary(8000), ${column}), 1)
      ELSE CONVERT(nvarchar(max), ${column}) END`;
}

/** The value of a sql_variant with its type before it, for variantLiteral() */
export function typedVariant (column: string) {
   const base = baseOf(column);
   const number = (name: string) => `CONVERT(varchar(10), CONVERT(int, ${property(column, name)}))`;
   const length = (bytes: number) => `CONVERT(varchar(10), COALESCE(NULLIF(CONVERT(int, ${property(column, 'MaxLength')}) / ${bytes}, 0), 1))`;
   return `${base} + CASE
      WHEN ${base} IN (${list(['decimal', 'numeric'])}) THEN '(' + ${number('Precision')} + ',' + ${number('Scale')} + ')'
      WHEN ${base} IN (${list(['time', 'datetime2', 'datetimeoffset'])}) THEN '(' + ${number('Scale')} + ')'
      WHEN ${base} IN (${list(['char', 'varchar', 'binary', 'varbinary'])}) THEN '(' + ${length(1)} + ')'
      WHEN ${base} IN (${list(['nchar', 'nvarchar'])}) THEN '(' + ${length(2)} + ')'
      ELSE '' END + '|' + ${variantText(column)}`;
}

/** SQL of a value read with typedVariant(): in a sql_variant 1 and '1' are not equal, so it keeps its type. In a SQL_VARIANT, or the rows of an INSERT get a common type */
export function variantLiteral (value: string | null) {
   if (value === null || value === undefined) return 'NULL';
   const literals = literalsOf('mssql');
   const end = value.indexOf('|');
   const type = value.slice(0, end);
   const text = value.slice(end + 1);
   const base = type.replace(/\(.*/, '');

   const isDate = base.startsWith('date') || base === 'smalldatetime';
   const literal = NUMBERS.includes(base)
      ? literals.number(text)
      : base.endsWith('binary') ? text : isDate ? literals.dateTime(text, base.toUpperCase()) : literals.string(text);
   return `CAST(CAST(${literal} AS ${type}) AS SQL_VARIANT)`;
}
