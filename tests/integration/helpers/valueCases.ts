import { variantText } from 'src/main/libs/db/engines/sqlserver/variants';

import { EngineName } from './engines';

const DIGITS = '12345678901234567890.0123456789';
const JSON_TEXT = '\'{"id": 76561198012345679, "n": 0.12345678901234567890}\'';

/** Not a text in any encoding, with the characters that end one: as many as a UUID, to fill a column of a fixed length */
export const BYTES = '00017F80FF0A275CC3A8112233445566';

/** Values that JavaScript would take for something else: a null that is not NULL, a text without its quotes */
const jsons = (type: string) => ['null', '"a"', 'true', '12', '[76561198012345679, 1.5]'].map((json): [string, string] => [type, `'${json}'`]);

/** Texts that look like something else, or with characters that files and SQL treat in their own way */
const TEXTS = ['POINT(1 2)', '007', '1e5', '1.50', ' x ', 'NULL', 'null', 'true', '2024-05-01', '2024-05-01T10:30:00Z', '12345678901234567890', 'NaN', 'a;b,"c" it\'\'s | \\ back\\n è 日本 😀'];
const texts = (type: string, prefix = '') => TEXTS.map((text): [string, string] => [type, `${prefix}'${text}'`]);
const mysqlTexts = texts('VARCHAR(200)').map(([type, sql]): [string, string] => [type, sql.replaceAll('\\', '\\\\')]);

const mysql: [string, string][] = [
   ['BIGINT', '9223372036854775807'], ['BIGINT UNSIGNED', '18446744073709551615'], ['DECIMAL(30,10)', DIGITS],
   ['DOUBLE', '0.1234567890123456'], ['DOUBLE', '1.7976931348623157e308'], ['DOUBLE', '-2.5e-300'], ['FLOAT', '0.1'], ['TIME(6)', '\'-838:59:58.123456\''],
   ['DATETIME(6)', '\'2024-05-01 10:30:00.123456\''], ['TIMESTAMP(6) NULL', '\'2024-05-01 10:30:00.123456\''], ['DATE', '\'9999-12-31\''], ['YEAR', '1901'], ['FLOAT', '1.17549e-38'], ['FLOAT', '16777217'], ['FLOAT', '123456789'], ['DOUBLE', '1e22'], ['SET(\'a\',\'b\')', '\'a,b\''], ['ENUM(\'a\',\'b\')', '\'b\''], ['TINYINT', '-128'], ['CHAR(5)', '\'a\''], ['LONGTEXT', '\'{"a": 1.50}\''], ['BIT(1)', 'b\'1\''],
   ['BIT(12)', 'b\'101000000001\''], ['JSON', JSON_TEXT], ['POINT', 'ST_GeomFromText(\'POINT(1.5 -2)\')'], ['GEOMETRY', 'ST_GeomFromText(\'MULTIPOINT(0 0, 1 2)\', 3857)'], ['BINARY(16)', `X'${BYTES}'`], ['VARBINARY(20)', `X'${BYTES}'`], ['BLOB', `X'${BYTES}'`], ['BLOB', 'X\'07\''], ['BLOB', 'X\'\''], ...jsons('JSON'), ...mysqlTexts
];

/** Values with all the digits of their type, or easy to take for another: type of the column and SQL of the value */
export const valueCases: Record<EngineName, [string, string][]> = {
   mysql,
   maria: mysql,
   pg: [
      ['BYTEA', `'\\x${BYTES}'`], ['BYTEA', '\'\\x07\''], ['BYTEA', '\'\\x\''],
      ['BIGINT', '9223372036854775807'], ['NUMERIC(30,10)', DIGITS], ['NUMERIC', `${DIGITS}0123456789`], ['MONEY', '\'92233720368547758.07\'::money'],
      ['DOUBLE PRECISION', '0.1234567890123456'], ['DOUBLE PRECISION', '1.7976931348623157e308'], ['REAL', '0.1'],
      ['NUMERIC', '\'NaN\''], ['DOUBLE PRECISION', '\'NaN\''], ['DOUBLE PRECISION', '\'-Infinity\''], ['REAL', '\'Infinity\''], ['DOUBLE PRECISION[]', 'ARRAY[\'NaN\', \'-Infinity\', 1.5]::float8[]'],
      ['TIME(6)', '\'10:30:00.123456\''], ['TIME WITH TIME ZONE', '\'10:30:00.123456+05:30\''],
      ['TIMESTAMP', '\'2024-05-01 10:30:00.123456\''], ['TIMESTAMP', '\'infinity\''], ['TIMESTAMP', '\'0044-03-15 10:30:00 BC\''], ['TIMESTAMP WITH TIME ZONE', '\'2024-05-01 10:30:00.123456+05:30\''],
      ['DATE', '\'9999-12-31\''], ['DATE', '\'infinity\''], ['DATE', '\'0044-03-15 BC\''], ['INTERVAL', '\'1 day 00:00:00.123456\''], ['BOOLEAN', 'true'],
      ['BIT(12)', 'B\'101000000001\''], ['UUID', '\'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11\''], ['JSON', JSON_TEXT], ['JSONB', JSON_TEXT], ...jsons('JSON'), ...jsons('JSONB'),
      ['JSONB[]', `ARRAY[${JSON_TEXT}, NULL, '"a"']::jsonb[]`],
      ['BIGINT[]', 'ARRAY[9223372036854775807]'], ['NUMERIC(30,10)[]', `ARRAY[${DIGITS}]`], ['DOUBLE PRECISION[]', 'ARRAY[0.1234567890123456]'],
      ['TEXT[]', 'ARRAY[\'a,b\', \'"c"\', NULL, \'NULL\', \'\\\']'],
      ['INTEGER[]', '\'{{1,2},{3,NULL}}\''], ['INTEGER[]', '\'{}\''], ['INTEGER[]', '\'[0:1]={1,2}\''], ['BYTEA[]', `ARRAY['\\x${BYTES}', NULL, '\\x']::bytea[]`], ['BOOLEAN[]', 'ARRAY[true, false]'], ['DATE[]', '\'{2024-05-01}\''], ['TIMESTAMP[]', '\'{"2024-05-01 10:30:00.123456"}\''], ['INTERVAL[]', '\'{"1 day 00:00:00.123456"}\''], ['UUID[]', '\'{a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11}\''],
      ['POINT', '\'(0.1234567890123456,-2)\''], ['CIRCLE', '\'<(1.5,-2),3>\''], ['POINT[]', '\'{"(1.5,-2)","(3,4)"}\''], ['BOX', '\'(3,4),(1,2)\''], ['POLYGON', '\'((0,0),(1,1),(1,0))\''], ['INET', '\'10.0.0.1/8\''], ['INT4RANGE', '\'[1,5)\''], ['TSVECTOR', '\'\'\'a b\'\':1 c:2\''], ['REAL', '16777216'], ['REAL', '1.17549435e-38'], ['CHAR(5)', '\'a\''], ['MACADDR', '\'08:00:2b:01:02:03\''], ['VARBIT', 'B\'101\''], ['LSEG', '\'[(0,0),(1,1)]\''], ['PATH', '\'((0,0),(1,1))\''], ['XML', '\'<a b="1">x &amp; y</a>\''], ...texts('VARCHAR(200)')
   ],
   sqlite: [
      ['BLOB', `X'${BYTES}'`], ['BLOB', 'X\'07\''], ['BLOB', 'X\'\''],
      ['INTEGER', '9223372036854775807'], ['BIGINT', '9223372036854775807'], ['REAL', '0.1234567890123456'], ['REAL', '-9e999'], ['REAL', '9e999'], ['REAL', '\'Infinity\''], ['REAL', '\'NaN\''], ['INTEGER', '\'1); DROP TABLE x; --\''], ['REAL', '\'1 or 2\''], ['INTEGER', '1.5'], ['DECIMAL(30,10)', '1e-7'], ['BOOLEAN', '\'yes\''], ['BOOLEAN', '1'], ['BOOLEAN', '5'],
      ['DECIMAL(30,10)', '0.1234567890123456'], ['DATETIME', '\'2024-05-01 10:30:00.123456\''], ['DATETIME', '\'2024-05-01T10:30:00.5Z\''], ['DATETIME', '1596671273'],
      ['DATETIME', '2459067.57491964'], ['DATE', '\'2024-05-01\''], ['DATE', '\'2024-05-01 10:30:00\''], ['DATETIME', '\'2024-05-01\''], ['DATETIME', '\'2024-05-01T10:30:00\''], ['DATETIME', '\'2024-05-01 10:30\''], ['DATETIME', '\'2024-05-01 10:30:00.500\''], ['DATE', '\'2024-05\''], ['TIME', '\'10:30\''], ...texts('TEXT')
   ],
   firebird: [
      ...['CHAR(16) CHARACTER SET OCTETS', 'VARCHAR(20) CHARACTER SET OCTETS', 'BLOB SUB_TYPE BINARY'].map((type): [string, string] => [type, `X'${BYTES}'`]), ['VARCHAR(20) CHARACTER SET OCTETS', 'X\'07\''], ['BLOB SUB_TYPE BINARY', 'X\'\''],
      ['BIGINT', '9223372036854775807'], ['DECIMAL(18,4)', '12345678901234.5678'], ['NUMERIC(18,18)', '1.234567890123456789'],
      ['DOUBLE PRECISION', '0.1234567890123456'], ['DOUBLE PRECISION', '1079551632975513e0*POWER(2e0,-52)'], ['DOUBLE PRECISION', '-2.5e-300'], ['FLOAT', '0.1'], ['TIME', '\'10:30:00.1234\''], ['TIMESTAMP', '\'2024-05-01 10:30:00.1234\''],
      ['TIME', '\'23:59:59.9999\''], ['TIME', '\'00:00:00\''], ['TIMESTAMP', '\'0001-01-01 00:00:00.0001\''], ['TIMESTAMP', '\'9999-12-31 23:59:59.9999\''],
      ['DATE', '\'9999-12-31\''], ['DATE', '\'0001-01-01\''], ['BOOLEAN', 'TRUE'], ['BLOB SUB_TYPE TEXT', '\'a \'\'b è\''], ['CHAR(5)', '\'a\''], ['FLOAT', '16777216'], ['SMALLINT', '-32768'], ...texts('VARCHAR(200)')
   ],
   mssql: [
      ...['BINARY(16)', 'VARBINARY(20)', 'VARBINARY(MAX)'].map((type): [string, string] => [type, `0x${BYTES}`]), ['VARBINARY(20)', '0x07'], ['VARBINARY(MAX)', '0x'],
      ['BIGINT', '9223372036854775807'], ['DECIMAL(30,10)', DIGITS], ['NUMERIC(38,18)', '12345678901234567890.012345678901234567'], ['MONEY', '922337203685477.5807'], ['MONEY', '-922337203685477.5808'],
      ['DECIMAL(38,0)', '99999999999999999999999999999999999999'], ['DECIMAL(5,2)', '-0.05'], ['SQL_VARIANT', `CAST(${DIGITS} AS DECIMAL(30,10))`],
      ['SMALLMONEY', '214748.3647'], ['SMALLMONEY', '-214748.3648'], ['FLOAT', '0.1234567890123456'], ['FLOAT', '1.7976931348623157e308'], ['FLOAT', '-2.5e-300'], ['REAL', '0.1'], ['TIME(7)', '\'10:30:00.1234567\''],
      ['DATETIME', '\'2024-05-01T10:30:00.123\''], ['DATETIME2', '\'2024-05-01 10:30:00.1234567\''], ['DATETIME2', '\'9999-12-31 23:59:59.9999999\''], ['DATETIMEOFFSET', '\'2024-05-01 10:30:00.1234567 +00:00\''], ['DATETIMEOFFSET(3)', '\'2024-05-01 00:30:00.123 -03:30\''],
      ['DATE', '\'9999-12-31\''], ['BIT', '1'], ['SQL_VARIANT', '12'], ['SQL_VARIANT', 'N\'a \'\'b\''], ['SQL_VARIANT', 'CAST(\'2024-05-01 10:30:00.1234567\' AS DATETIME2)'], ['SQL_VARIANT', 'CAST(0.1 AS FLOAT)'], ['SQL_VARIANT', 'CAST(0.1234567890123456 AS FLOAT)'], ['SQL_VARIANT', 'CAST(1.2345 AS MONEY)'], ['SQL_VARIANT', `CAST(0x${BYTES} AS VARBINARY(20))`], ['SQL_VARIANT', 'CAST(\'2024-05-01T10:30:00.123\' AS DATETIME)'], ['SQL_VARIANT', 'CAST(\'2024-05-01 10:30:00.1234567 +02:00\' AS DATETIMEOFFSET)'], ['SQL_VARIANT', 'CAST(\'2024-05-01\' AS DATE)'], ['SQL_VARIANT', 'CAST(\'10:30:00.12\' AS TIME(2))'], ['SQL_VARIANT', 'CAST(\'2024-05-01T10:30:00\' AS SMALLDATETIME)'], ['SQL_VARIANT', 'CAST(922337203685477.5807 AS MONEY)'], ['XML', '\'<a b="1">x &amp; y</a>\''], ['NTEXT', 'N\'è 日本\''], ['TEXT', '\'abc\''], ['IMAGE', `0x${BYTES}`], ['HIERARCHYID', '\'/1/2/\''], ['SMALLDATETIME', '\'2024-05-01T10:30:00\''], ['NCHAR(5)', 'N\'a\''], ['REAL', '16777216'], ['GEOMETRY', 'geometry::STGeomFromText(\'POINT(1.5 -2)\', 3857)'], ['GEOGRAPHY', 'geography::STGeomFromText(\'POINT(9.19 45.46)\', 4326)'], ['UNIQUEIDENTIFIER', '\'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11\''], ...texts('NVARCHAR(200)', 'N')
   ],
   duckdb: [
      ['BLOB', `from_hex('${BYTES}')`], ['BLOB', 'from_hex(\'07\')'], ['BLOB', 'from_hex(\'\')'],
      ['BIGINT', '9223372036854775807'], ['UBIGINT', '18446744073709551615'], ['HUGEINT', '170141183460469231731687303715884105727'], ['HUGEINT', '12345678901234567890123'],
      ['DECIMAL(30,10)', DIGITS], ['DOUBLE', '0.1234567890123456'], ['FLOAT', '0.1'], ['DOUBLE', '\'NaN\''], ['DOUBLE', '\'-Infinity\''], ['FLOAT', '\'Infinity\''],
      ['TIME', '\'10:30:00.123456\''], ['TIMESTAMP', '\'2024-05-01 10:30:00.123456\''], ['TIMESTAMP', '\'infinity\''], ['TIMESTAMP_NS', '\'2024-05-01 10:30:00.123456789\''],
      ['TIMESTAMP WITH TIME ZONE', '\'2024-05-01 10:30:00.123456+05:30\''], ['DATE', '\'9999-12-31\''], ['INTERVAL', '\'1 day 00:00:00.123456\''], ['INTERVAL', '\'-1 day -00:00:01\''], ['TIME WITH TIME ZONE', '\'10:30:00.123456+05:30\''], ['TIME_NS', '\'10:30:00.123456789\''], ['BOOLEAN', 'true'],
      ['UUID', '\'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11\''], ['BIT', '\'10101\'::BIT'], ['ENUM(\'a\',\'b\')', '\'b\''], ['STRUCT(a BIGINT, b VARCHAR)', '{\'a\': 9223372036854775807, \'b\': \'x, \'\'y\'\'\'}'], ['MAP(VARCHAR, INTEGER)', 'MAP{\'a\': 1}'], ['VARCHAR[]', '[\'a,b\', NULL, \'"c"\']'], ['INTEGER[][]', '[[1,2],[3]]'], ['UHUGEINT', '340282366920938463463374607431768211455'], ['FLOAT', '16777216'], ['TIMESTAMP_S', '\'2024-05-01 10:30:00\''],
      ['JSON', JSON_TEXT], ['BIGINT[]', '[9223372036854775807]'], ['DECIMAL(30,10)[]', `[${DIGITS}]`], ...texts('VARCHAR')
   ]
};

const mysqlText = (column: string, type: string) => type.startsWith('BIT') ? `BIN(${column})` : /^(POINT|GEOMETRY)$|BINARY|BLOB/.test(type) ? `HEX(${column})` : `CAST(${column} AS CHAR)`;

/** HEX_ENCODE exists only since Firebird 4 */
export const firebirdBytes = (column: string) => `OCTET_LENGTH(${column}) || ' ' || HASH(${column})`;

/** Exact text of a value, by the server */
export const valueText: Record<EngineName, (column: string, type: string) => string> = {
   mysql: mysqlText,
   maria: mysqlText,
   pg: column => `${column}::text`,
   sqlite: (column, type) => type === 'BLOB' ? `typeof(${column}) || hex(${column})` : `typeof(${column}) || ' ' || CASE WHEN typeof(${column}) = 'text' THEN '' ELSE printf('%!.17g', ${column}) END || ' ' || ${column}`,
   firebird: (column, type) => /OCTETS|BLOB/.test(type) ? firebirdBytes(column) : `CAST(${column} AS VARCHAR(200))`,
   mssql: (column, type) => {
      if (/^(FLOAT|REAL)$/.test(type)) return `CONVERT(VARCHAR(80), ${column}, 3)`;
      if (/MONEY$/.test(type)) return `CONVERT(VARCHAR(80), ${column}, 2)`;
      if (type === 'SQL_VARIANT') // A FLOAT with the digits that JavaScript writes, the shortest
         return `CASE WHEN SQL_VARIANT_PROPERTY(${column}, 'BaseType') = 'float' THEN REPLACE(RTRIM(REPLACE(CONVERT(DECIMAL(20,16), CONVERT(FLOAT, ${column})), '0', ' ')), ' ', '0') ELSE ${variantText(column)} END`;
      if (type === 'IMAGE') return `CONVERT(VARCHAR(80), CONVERT(VARBINARY(40), ${column}), 2)`;
      if (/BINARY/.test(type)) return `CONVERT(VARCHAR(80), ${column}, 2)`;
      if (/^GEO/.test(type)) return `CONVERT(VARCHAR(200), CAST(${column} AS VARBINARY(200)), 2)`;
      if (/^(DATE|TIME)/.test(type)) return `CONVERT(VARCHAR(80), ${column}, 121)`;
      return `CONVERT(NVARCHAR(200), ${column})`;
   },
   duckdb: column => `${column}::VARCHAR`
};
