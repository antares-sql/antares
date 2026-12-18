import * as duckdb from 'common/customizations/duckdb';
import * as firebird from 'common/customizations/firebird';
import * as mysql from 'common/customizations/mysql';
import * as postgresql from 'common/customizations/postgresql';
import * as sqlite from 'common/customizations/sqlite';
import * as sqlserver from 'common/customizations/sqlserver';
import { Customizations } from 'common/interfaces/customizations';

export default {
   maria: mysql.mariaCustomizations,
   mysql: mysql.customizations,
   pg: postgresql.customizations,
   sqlite: sqlite.customizations,
   firebird: firebird.customizations,
   mssql: sqlserver.customizations,
   duckdb: duckdb.customizations
} as {
   maria: Customizations;
   mysql: Customizations;
   pg: Customizations;
   sqlite: Customizations;
   firebird: Customizations;
   mssql: Customizations;
   duckdb: Customizations;
};
