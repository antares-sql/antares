import { querySplitter, removeComments, removeOuterComments, splitStatements, statementOfResult } from 'common/libs/sqlScanner';
import { describe, expect, it } from 'vitest';

describe('querySplitter', () => {
   it('splits on semicolons and keeps each statement verbatim', () => {
      const sql = 'SELECT 1;\n\n  SELECT\n     2 ;\nSELECT 3';
      const statements = querySplitter(sql, 'mysql');

      expect(statements).toEqual(['SELECT 1;', 'SELECT\n     2 ;', 'SELECT 3']);
      // The query tab finds the statement at the cursor with indexOf
      for (const statement of statements) expect(sql).toContain(statement);
   });

   // #580
   it('ignores semicolons in comments and leaves out comment-only statements', () => {
      expect(querySplitter('/* SCRATCHPAD; */', 'mysql')).toEqual([]);
      expect(querySplitter('/* a; b */ SELECT 1; -- x; y\nSELECT 2;', 'pg')).toEqual(['/* a; b */ SELECT 1;', '-- x; y\nSELECT 2;']);
   });

   it('ends a line comment at a lone carriage return where the server does', () => {
      const sql = 'SELECT 1 -- x\r; DROP TABLE t';
      for (const client of ['pg', 'duckdb'] as const) {
         expect(querySplitter(sql, client)).toEqual(['SELECT 1 -- x\r;', 'DROP TABLE t']);
         expect(removeComments(sql, client)).toBe('SELECT 1 \r; DROP TABLE t');
      }
      for (const client of ['mysql', 'maria', 'sqlite', 'firebird'] as const)
         expect(querySplitter(sql, client)).toEqual([sql]);
      expect(querySplitter('SELECT 1; -- x; y\r\nSELECT 2;', 'pg')).toEqual(['SELECT 1;', '-- x; y\r\nSELECT 2;']);
   });

   it('keeps semicolons and whitespace inside strings and quoted identifiers', () => {
      expect(querySplitter('INSERT INTO t VALUES (\'a;\n   b\'); SELECT "x;y" FROM t;', 'pg'))
         .toEqual(['INSERT INTO t VALUES (\'a;\n   b\');', 'SELECT "x;y" FROM t;']);
      expect(querySplitter('SELECT `a;b`, [c;d] FROM t; SELECT 1;', 'sqlite')).toEqual(['SELECT `a;b`, [c;d] FROM t;', 'SELECT 1;']);
   });

   it('handles MySQL backslash escapes', () => {
      expect(querySplitter('SELECT \'it\\\'s; ok\', "a\\"; b"; SELECT 2;', 'mysql')).toEqual(['SELECT \'it\\\'s; ok\', "a\\"; b";', 'SELECT 2;']);
   });

   it('handles PostgreSQL dollar quotes and escape strings', () => {
      const fn = 'CREATE FUNCTION f() RETURNS int AS $body$\nBEGIN\n  -- keep; me\n  RETURN 1;\nEND;\n$body$ LANGUAGE plpgsql;';
      expect(querySplitter(`${fn}\nSELECT E'\\'; still a string';`, 'pg')).toEqual([fn, 'SELECT E\'\\\'; still a string\';']);
      expect(querySplitter('SELECT $1, \'$2b$12$x;y\'; SELECT 2;', 'pg')).toEqual(['SELECT $1, \'$2b$12$x;y\';', 'SELECT 2;']);
   });

   it('keeps transaction statements separate', () => {
      expect(querySplitter('BEGIN; UPDATE t SET a = 1; COMMIT;', 'pg')).toEqual(['BEGIN;', 'UPDATE t SET a = 1;', 'COMMIT;']);
      expect(querySplitter('BEGIN TRANSACTION; DELETE FROM t; END;', 'sqlite')).toEqual(['BEGIN TRANSACTION;', 'DELETE FROM t;', 'END;']);
   });

   it('keeps MySQL routines with nested blocks and control flow together', () => {
      const routine = `CREATE PROCEDURE p(IN x INT)
BEGIN
   DECLARE y INT DEFAULT 0;
   IF x > 0 THEN
      BEGIN
         SET y = CASE WHEN x > 10 THEN 2 ELSE 1 END;
      END;
   END IF;
   CASE y WHEN 1 THEN SELECT 'one'; ELSE SELECT 'other'; END CASE;
   WHILE y < 3 DO SET y = y + 1; END WHILE;
END;`;
      expect(querySplitter(`${routine}\nCALL p(1);`, 'mysql')).toEqual([routine, 'CALL p(1);']);
   });

   it('keeps triggers and anonymous blocks together', () => {
      const mysqlTrigger = 'CREATE TRIGGER trg BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; SET NEW.b = 2; END;';
      expect(querySplitter(`${mysqlTrigger} SELECT 1;`, 'mysql')).toEqual([mysqlTrigger, 'SELECT 1;']);

      const sqliteTrigger = 'CREATE TRIGGER trg AFTER INSERT ON t BEGIN UPDATE t SET a = CASE WHEN NEW.a IS NULL THEN 0 ELSE NEW.a END; END;';
      expect(querySplitter(`${sqliteTrigger} SELECT 1;`, 'sqlite')).toEqual([sqliteTrigger, 'SELECT 1;']);

      const block = 'EXECUTE BLOCK AS DECLARE x INT; BEGIN x = 1; END';
      expect(querySplitter(`${block};\nSELECT 1 FROM RDB$DATABASE;`, 'firebird')).toEqual([`${block};`, 'SELECT 1 FROM RDB$DATABASE;']);

      const anonymous = 'BEGIN NOT ATOMIC DECLARE x INT; SET x = 1; END;';
      expect(querySplitter(`${anonymous} SELECT 1;`, 'maria')).toEqual([anonymous, 'SELECT 1;']);
   });

   it('follows the isql SET TERM command of Firebird scripts', () => {
      const script = `CREATE TABLE t (a INT);
-- PSQL
SET TERM ^ ;
CREATE TRIGGER trg FOR t BEFORE INSERT AS
DECLARE x INT;
BEGIN
   x = 1; -- ^ in a comment
   NEW.a = '^';
END^
EXECUTE BLOCK AS BEGIN END^
SET TERM ; ^
INSERT INTO t VALUES (1);`;

      expect(querySplitter(script, 'firebird')).toEqual([
         'CREATE TABLE t (a INT);',
         'CREATE TRIGGER trg FOR t BEFORE INSERT AS\nDECLARE x INT;\nBEGIN\n   x = 1; -- ^ in a comment\n   NEW.a = \'^\';\nEND',
         'EXECUTE BLOCK AS BEGIN END',
         'INSERT INTO t VALUES (1);'
      ]);

      expect(querySplitter('SET TERM !! ;\nSELECT 1 FROM RDB$DATABASE!!\nSET TERM ; !!\nSELECT 2 FROM RDB$DATABASE;', 'firebird'))
         .toEqual(['SELECT 1 FROM RDB$DATABASE', 'SELECT 2 FROM RDB$DATABASE;']);

      // Not an isql command for other engines
      expect(querySplitter('SET TERM ^ ;', 'pg')).toEqual(['SET TERM ^ ;']);
   });

   // #1025: nothing in a single statement must be changed
   it('keeps a nested subquery intact', () => {
      const sql = `SELECT CONCAT('Prefix ', GROUP_CONCAT(sub.id SEPARATOR ' '))
FROM (
    SELECT id
    FROM my_table
    WHERE status = 1
    AND (col_a LIKE '%--x%' OR col_b LIKE '%#y%')
    ORDER BY created_at DESC
    LIMIT 10
) AS sub;`;
      expect(querySplitter(removeComments(sql, 'mysql'), 'mysql')).toEqual([sql]);
   });
});

describe('removeComments', () => {
   it('removes comments outside strings only', () => {
      expect(removeComments('SELECT \'a /* b */ c\' AS x, \'--d\' AS y -- comment\nFROM t /* block */;', 'pg'))
         .toBe('SELECT \'a /* b */ c\' AS x, \'--d\' AS y \nFROM t  ;');
   });

   it('handles nested block comments of PostgreSQL and SQL Server', () => {
      expect(removeComments('SELECT /* outer /* inner */ still; comment */ 1;', 'pg')).toBe('SELECT   1;');
      expect(removeComments('SELECT /* outer /* inner */ still; comment */ 1;', 'mssql')).toBe('SELECT   1;');
      expect(querySplitter('/* outer /* inner */ ; */ SELECT 1; SELECT 2;', 'pg')).toEqual(['/* outer /* inner */ ; */ SELECT 1;', 'SELECT 2;']);
      // The slash that closes a comment does not open another one
      expect(removeComments('SELECT /* outer /* inner */*/ 1;', 'pg')).toBe('SELECT   1;');
      expect(removeComments('SELECT /* outer /* inner */* still */ 1;', 'duckdb')).toBe('SELECT   1;');
      // MySQL block comments do not nest
      expect(removeComments('SELECT /* outer /* inner */ 1;', 'mysql')).toBe('SELECT   1;');
   });

   it('separates tokens joined by a block comment', () => {
      expect(removeComments('SELECT/* x */1', 'pg')).toBe('SELECT 1');
   });

   it('handles MySQL comment syntax and keeps executable comments', () => {
      expect(removeComments('SELECT 1--1, 2 # note\n/*!40101 SET NAMES utf8 */ /*+ BKA(t) */', 'mysql'))
         .toBe('SELECT 1--1, 2 \n/*!40101 SET NAMES utf8 */ /*+ BKA(t) */');
   });

   it('keeps comments inside PostgreSQL dollar quotes', () => {
      const body = '$$ BEGIN -- keep\n RETURN 1; /* keep */ END; $$';
      expect(removeComments(`SELECT ${body} -- drop`, 'pg')).toBe(`SELECT ${body} `);
   });
});

describe('removeOuterComments', () => {
   it('keeps the comments inside the definitions that the server saves', () => {
      const routine = 'CREATE DEFINER=`a`@`b` PROCEDURE p () BEGIN\n   -- keep; this\n   SELECT 1; /* and this */\nEND;';
      expect(removeOuterComments(`-- first\nSELECT 1 -- one\n;\n# before\n${routine}\nSELECT 2; -- last`, 'mysql'))
         .toBe(`\nSELECT 1 \n;\n\n${routine}\nSELECT 2; `);
   });
   it('works with the commands of the scripts', () => {
      const trigger = 'CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN\n   SET @a = 1; -- keep\nEND';
      expect(querySplitter(removeOuterComments(`DELIMITER ;;\n-- drop\n${trigger}\n;;\nDELIMITER ;\nSELECT 1; -- drop`, 'mysql'), 'mysql')).toEqual([trigger, 'SELECT 1;']);
      const procedure = 'CREATE OR ALTER PROC p AS\n-- keep\nSELECT 1 /* keep */';
      expect(querySplitter(removeOuterComments(`-- drop\nSELECT 1\nGO\n${procedure}\nGO\n`, 'mssql'), 'mssql').map(text => text.trim())).toEqual(['SELECT 1', procedure]);
      const firebird = 'CREATE PROCEDURE p AS BEGIN\n   -- keep\n   SUSPEND; END';
      expect(querySplitter(removeOuterComments(`SET TERM ^ ;\n${firebird}^\nSET TERM ; ^`, 'firebird'), 'firebird')).toEqual([firebird]);
   });
   it('leaves the other statements without comments, and a script without statements empty', () => {
      expect(removeOuterComments('CREATE TABLE t (a INT /* view */)', 'pg')).toBe('CREATE TABLE t (a INT  )');
      expect(removeOuterComments('-- only this', 'pg')).toBe('');
      expect(removeOuterComments('SELECT 1 -- a', 'pg')).toBe('SELECT 1 ');
   });
});

describe('splitStatements', () => {
   const script = `-- header
CREATE TABLE "t" (a INT, b VARCHAR(20)); /* note; */
INSERT INTO "t" VALUES (1, 'a;b'), (2, 'it''s');
SET TERM ^ ;
CREATE TRIGGER trg FOR t BEFORE INSERT AS
DECLARE x INT;
BEGIN
   x = 1;
END^
SET TERM ; ^
INSERT INTO "t" VALUES (3, '^');
SELECT 1 FROM RDB$DATABASE`;

   const mysqlScript = `-- Table structure for table \`o'brien\`
CREATE TABLE \`o'brien\` (\`delimiter\` int, field_delimiter int); # it's
DELIMITER ;;
/*!50003 CREATE*/ /*!50003 TRIGGER trg BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; SET NEW.b = 2; END */;;
CREATE PROCEDURE p()
BEGIN
   SELECT 'it\\'s;;';
END ;;
delimiter $$
CREATE FUNCTION f() RETURNS INT RETURN 1$$
DELIMITER ;
INSERT INTO t VALUES ('the delimiter');
SELECT 2`;

   const mysqlStatements = [
      '-- Table structure for table `o\'brien`\nCREATE TABLE `o\'brien` (`delimiter` int, field_delimiter int);',
      '/*!50003 CREATE*/ /*!50003 TRIGGER trg BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; SET NEW.b = 2; END */',
      'CREATE PROCEDURE p()\nBEGIN\n   SELECT \'it\\\'s;;\';\nEND',
      'CREATE FUNCTION f() RETURNS INT RETURN 1',
      'INSERT INTO t VALUES (\'the delimiter\');',
      'SELECT 2'
   ];

   /** Splits a script given in chunks of the given size, like the import does */
   const splitInChunks = (sql: string, dbType: 'firebird' | 'mysql' | 'mssql', size: number) => {
      const statements: string[] = [];
      let rest = '';
      let terminator: string;

      for (let i = 0; i < sql.length; i += size) {
         const result = splitStatements(rest + sql.slice(i, i + size), dbType, { terminator });
         statements.push(...result.statements);
         ({ rest, terminator } = result);
      }
      statements.push(...splitStatements(rest, dbType, { terminator, final: true }).statements);
      return statements;
   };

   it('splits a script read in chunks like the whole script', () => {
      const expected = querySplitter(script, 'firebird');

      for (const size of [1, 2, 3, 7, 16, 50])
         expect(splitInChunks(script, 'firebird', size)).toEqual(expected);
   });

   it('follows the DELIMITER command of MySQL scripts', () => {
      expect(querySplitter(mysqlScript, 'mysql')).toEqual(mysqlStatements);
      expect(querySplitter(mysqlScript, 'maria')).toEqual(mysqlStatements);

      for (const size of [1, 2, 3, 7, 16, 50])
         expect(splitInChunks(mysqlScript, 'mysql', size), `chunks of ${size}`).toEqual(mysqlStatements);

      // Only as a command at the start of a statement
      expect(querySplitter('SELECT 1 AS delimiter; SELECT 2;', 'mysql')).toEqual(['SELECT 1 AS delimiter;', 'SELECT 2;']);
      expect(querySplitter('DELIMITER //\nSELECT 1//\nSELECT 2//', 'pg')).toEqual(['DELIMITER //\nSELECT 1//\nSELECT 2//']);
   });

   it('ends a statement at a terminator that follows a word (END$$ in phpMyAdmin dumps)', () => {
      const dump = `DELIMITER $$
--
-- Procedures
--
CREATE DEFINER=\`root\`@\`localhost\` PROCEDURE \`add_user\` (IN \`p_name\` VARCHAR(50))   BEGIN
   INSERT INTO users (name) VALUES (p_name);
   SELECT LAST_INSERT_ID() AS my$id;
END$$

CREATE DEFINER=\`root\`@\`localhost\` FUNCTION \`total\` () RETURNS INT(11)  RETURN @total$$

DELIMITER ;
CREATE TABLE \`users\` (\`id\` int(11) NOT NULL);
DELIMITER $
CREATE TRIGGER trg BEFORE INSERT ON users FOR EACH ROW BEGIN SET NEW.id = 1; END$
DELIMITER ;
INSERT INTO \`users\` VALUES (1);`;

      const statements = [
         '--\n-- Procedures\n--\nCREATE DEFINER=`root`@`localhost` PROCEDURE `add_user` (IN `p_name` VARCHAR(50))   BEGIN\n' +
            '   INSERT INTO users (name) VALUES (p_name);\n   SELECT LAST_INSERT_ID() AS my$id;\nEND',
         'CREATE DEFINER=`root`@`localhost` FUNCTION `total` () RETURNS INT(11)  RETURN @total',
         'CREATE TABLE `users` (`id` int(11) NOT NULL);',
         'CREATE TRIGGER trg BEFORE INSERT ON users FOR EACH ROW BEGIN SET NEW.id = 1; END',
         'INSERT INTO `users` VALUES (1);'
      ];

      expect(querySplitter(dump, 'mysql')).toEqual(statements);
      expect(querySplitter(dump, 'maria')).toEqual(statements);

      for (const size of [1, 2, 3, 7, 16, 50])
         expect(splitInChunks(dump, 'mysql', size), `chunks of ${size}`).toEqual(statements);

      expect(querySplitter('SET TERM $$ ;\nCREATE PROCEDURE p AS BEGIN x = GEN_ID(g$1, 1); END$$\nSET TERM ; $$\nSELECT 1 FROM RDB$DATABASE;', 'firebird'))
         .toEqual(['CREATE PROCEDURE p AS BEGIN x = GEN_ID(g$1, 1); END', 'SELECT 1 FROM RDB$DATABASE;']);
   });
});

describe('SQL Server batches', () => {
   const script = [
      'CREATE TABLE [t;x] (id INT)',
      'GO',
      'CREATE PROCEDURE p AS',
      'BEGIN',
      '   SELECT 1; SELECT \'GO\'',
      '   GOTO done',
      '   done:',
      'END',
      'go 2',
      '/* GO',
      'GO */ SELECT N\'',
      'GO',
      '\' AS a; SELECT 2 AS b',
      'GO -- end of batch',
      '-- only a comment',
      'GO'
   ].join('\n');

   const batches = [
      'CREATE TABLE [t;x] (id INT)',
      'CREATE PROCEDURE p AS\nBEGIN\n   SELECT 1; SELECT \'GO\'\n   GOTO done\n   done:\nEND',
      '/* GO\nGO */ SELECT N\'\nGO\n\' AS a; SELECT 2 AS b'
   ];

   it('splits on GO lines only, not on semicolons', () => {
      expect(querySplitter(script, 'mssql')).toEqual(batches);
      expect(querySplitter('SELECT 1; SELECT 2', 'mssql')).toEqual(['SELECT 1; SELECT 2']);
      expect(querySplitter('SELECT 1\r\nGO\r\nSELECT 2', 'mssql')).toEqual(['SELECT 1', 'SELECT 2']);
   });

   it('splits a script read in chunks like the whole script', () => {
      for (const size of [1, 2, 3, 7, 16, 50]) {
         const statements: string[] = [];
         let rest = '';
         for (let i = 0; i < script.length; i += size) {
            const result = splitStatements(rest + script.slice(i, i + size), 'mssql');
            statements.push(...result.statements);
            rest = result.rest;
         }
         statements.push(...splitStatements(rest, 'mssql', { final: true }).statements);
         expect(statements, `chunks of ${size}`).toEqual(batches);
      }
   });

   it('keeps comments inside [identifiers]', () => {
      expect(removeComments('SELECT [a--b], 1 -- x', 'mssql')).toBe('SELECT [a--b], 1 ');
   });
});

describe('statementOfResult', () => {
   it('finds the statement of a result, without comments and terminator', () => {
      expect(statementOfResult('-- not; a statement\nSELECT 1 ;\nSELECT 2', 'duckdb', 0)).toBe('SELECT 1');
      expect(statementOfResult('SELECT 1; SELECT \';\' AS a -- end', 'duckdb', 1)).toBe('SELECT \';\' AS a');
      expect(statementOfResult('SELECT 1', 'duckdb', 1)).toBeUndefined();
      expect(statementOfResult('SELECT 1', 'duckdb', -1)).toBeUndefined();
   });
});
