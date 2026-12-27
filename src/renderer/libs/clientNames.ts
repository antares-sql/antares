import { ClientCode } from 'common/interfaces/antares';

/** Names of the engines, the same in every language */
export const clientNames = new Map<ClientCode, string>([
   ['mysql', 'MySQL'],
   ['maria', 'MariaDB'],
   ['pg', 'PostgreSQL'],
   ['sqlite', 'SQLite'],
   ['firebird', 'Firebird SQL'],
   ['mssql', 'SQL Server'],
   ['duckdb', 'DuckDB']
]);
