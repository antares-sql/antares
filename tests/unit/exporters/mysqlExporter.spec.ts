/**
 * MySQL dump written from recorded catalog rows (fake connection): the default dump keeps the mysqldump
 * conventions, the compatible one (option `compatibility`) drops what fails on other versions and servers.
 */
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { afterAll, describe, expect, it } from 'vitest';

import { MySQLDialect } from '../../../src/main/libs/db/engines/mysql/MySQLDialect';
import MysqlExporter from '../../../src/main/libs/exporters/sql/MysqlExporter';

const ROWS: [string, Record<string, unknown>[]][] = [
   ['SHOW CREATE TABLE', [{ Table: 't', 'Create Table': 'CREATE TABLE `t` (\n  `id` int NOT NULL,\n  `s` varchar(5) COLLATE utf8mb4_0900_as_cs,\n  `pt` point NOT NULL /*!80003 SRID 0 */\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci' }]],
   ['SELECT TABLE_NAME AS name', [{ name: 'v' }]],
   ['SHOW CREATE VIEW', [{ 'Create View': 'CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `antares`.`v` AS select `t`.`id` AS `id` from `t`' }]],
   ['SHOW TRIGGERS', [{ Trigger: 'tr', Timing: 'BEFORE', Event: 'INSERT', Table: 't', Statement: 'SET NEW.s = NEW.s COLLATE utf8mb4_0900_ai_ci', sql_mode: 'NO_AUTO_CREATE_USER,STRICT_TRANS_TABLES', Definer: 'root@%' }]],
   ['SHOW FUNCTION STATUS', [{ Name: 'f', Type: 'FUNCTION', Definer: 'root@%' }]],
   ['SHOW CREATE FUNCTION', [{ sql_mode: 'STRICT_TRANS_TABLES', 'Create Function': 'CREATE DEFINER=`root`@`%` FUNCTION `f`(x int) RETURNS int DETERMINISTIC RETURN x * 2' }]],
   ['SELECT * FROM information_schema.EVENTS', [{
      EVENT_NAME: 'ev',
      SQL_MODE: 'NO_AUTO_CREATE_USER',
      EVENT_TYPE: 'ONE TIME',
      EXECUTE_AT: '2030-01-01 00:00:00',
      ON_COMPLETION: 'NOT PRESERVE',
      STATUS: 'ENABLED',
      EVENT_DEFINITION: 'DELETE FROM t WHERE s COLLATE utf8mb4_0900_ai_ci = 1',
      DEFINER: 'root@%',
      EVENT_COMMENT: ''
   }]]
];

const connection = {
   query: async (sql: string) => [ROWS.find(([prefix]) => sql.startsWith(prefix))?.[1] ?? []],
   connection: Object.assign(new EventEmitter(), { query: () => ({ stream: () => Readable.from([[1, 'a']]) }) }),
   destroy: (): void => undefined
};

const client = {
   host: 'localhost',
   serverVersion: { name: 'MySQL Community Server', number: '8.0.40' },
   dialect: new MySQLDialect(),
   getSingleConnection: async () => connection,
   getTableColumns: async () => [{ name: 'id', type: 'INT' }, { name: 's', type: 'VARCHAR' }]
};

const files: string[] = [];
afterAll(() => files.forEach(file => fs.rmSync(file, { force: true })));

const dump = async (compatibility: boolean) => {
   const outputFile = path.join(os.tmpdir(), `antares-mysql-export-${process.pid}-${compatibility}.sql`);
   files.push(outputFile);
   const tables = [{ table: 't', includeStructure: true, includeContent: true, includeDropStatement: true }];
   const exporter = new MysqlExporter(client as never, tables, {
      schema: 'antares',
      tables,
      includes: { functions: true, views: true, triggers: true, routines: true, schedulers: true },
      outputFormat: 'sql',
      outputFile,
      sqlInsertAfter: 250,
      sqlInsertDivider: 'bytes',
      compatibility
   });
   await exporter.run();
   return fs.readFileSync(outputFile, 'utf8');
};

describe('mysql exporter', () => {
   it('default dump keeps the mysqldump conventions', async () => {
      const out = await dump(false);

      expect(out).toContain('/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;');
      expect(out).toContain('/*!50017 DEFINER=`root`@`%`*/');
      expect(out).toContain('/*!50020 DEFINER=`root`@`%`*/');
      expect(out).toContain('/*!50117 DEFINER=`root`@`%`*/');
      expect(out).toContain('DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `v`');
      expect(out).toContain('LOCK TABLES `t` WRITE;');
      expect(out).toContain('COLLATE=utf8mb4_0900_ai_ci');
      expect(out).toContain('SET SQL_MODE=\'NO_AUTO_CREATE_USER,STRICT_TRANS_TABLES\' */;');
      expect(out).toContain('/*!50106 EVENT `ev` ON SCHEDULE AT \'2030-01-01 00:00:00\' ON COMPLETION NOT PRESERVE ENABLE COMMENT \'\' DO DELETE FROM t WHERE s COLLATE utf8mb4_0900_ai_ci = 1*/;;');
   });

   it('compatible dump has no conditional comments, definers, locks or server-specific collations', async () => {
      const out = await dump(true);

      expect(out).not.toMatch(/\/\*!\d+/);
      expect(out).not.toMatch(/DEFINER=/);
      expect(out).not.toMatch(/LOCK TABLES|DISABLE KEYS/);
      expect(out).not.toMatch(/_0900_/);
      expect(out).not.toMatch(/NO_AUTO_CREATE_USER|@OLD_/);
   });

   it('compatible dump writes plain statements', async () => {
      const out = await dump(true);

      expect(out).toContain('SET NAMES utf8mb4;\nSET TIME_ZONE=\'+00:00\';\nSET UNIQUE_CHECKS=0;\nSET FOREIGN_KEY_CHECKS=0;\nSET SQL_MODE=\'NO_AUTO_VALUE_ON_ZERO\';\nSET SQL_NOTES=0;');
      expect(out).toContain('SET FOREIGN_KEY_CHECKS=1;\nSET UNIQUE_CHECKS=1;');
      expect(out).toContain('COLLATE=utf8mb4_unicode_ci');
      expect(out).toContain('`s` varchar(5) COLLATE utf8mb4_unicode_ci');
      expect(out).toContain('CREATE VIEW `v` AS SELECT 1 AS `id`, 1 AS `s`;');
      expect(out).toContain('CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `v` AS select');
      expect(out).toContain('SET SQL_MODE=\'STRICT_TRANS_TABLES\';\nDROP TRIGGER IF EXISTS `tr`;\nDELIMITER ;;\nCREATE TRIGGER `tr` BEFORE INSERT ON `t` FOR EACH ROW SET NEW.s = NEW.s COLLATE utf8mb4_unicode_ci;;\nDELIMITER ;');
      expect(out).toContain('DROP FUNCTION IF EXISTS `f`;');
      expect(out).toContain('CREATE FUNCTION `f`(x int) RETURNS int DETERMINISTIC RETURN x * 2;;');
      expect(out).toContain('DROP EVENT IF EXISTS `ev`;');
      expect(out).toContain('CREATE EVENT `ev` ON SCHEDULE AT \'2030-01-01 00:00:00\' ON COMPLETION NOT PRESERVE ENABLE COMMENT \'\' DO DELETE FROM t WHERE s COLLATE utf8mb4_unicode_ci = 1;;');
      // The SQL mode of the objects is replaced by the one of the dump, with no session variable
      expect(out).toContain('SET SQL_MODE=\'NO_AUTO_VALUE_ON_ZERO\';\n\n');
   });
});
