import { describe, expect, it } from 'vitest';

import { CreateTableColumn, mapColumn, parameterLength, ParameterTypeRow, parseCreateTableColumns, parseEvent, parseReturnType, parseRoutine, parseTrigger, vectorToText } from '../../../src/main/libs/db/engines/mysql/MySQLParsers';

describe('MySQL parseCreateTableColumns', () => {
   const columns = (definitions: string) =>
      parseCreateTableColumns(`CREATE TABLE \`t\` (\n${definitions}\n) ENGINE=InnoDB`) as Record<string, CreateTableColumn>;

   it('separates DEFAULT from a column CHECK (#757)', () => {
      const { data } = columns('  `data` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`data`))');
      expect(data.default).toBe('NULL');
      expect(data.check).toBe('json_valid(`data`)');
   });

   it('reads DEFAULT values containing keywords, spaces and parentheses', () => {
      const result = columns([
         '  `a` varchar(20) NOT NULL DEFAULT \'CHECK (x) COMMENT\' COMMENT \'note\',',
         '  `b` datetime(3) DEFAULT current_timestamp(3) ON UPDATE current_timestamp(3),',
         '  `c` int(11) DEFAULT (1 + 2) CHECK (`c` > 0)'
      ].join('\n'));
      expect(result.a.default).toBe('\'CHECK (x) COMMENT\'');
      expect(result.a.check).toBeUndefined();
      expect(result.b.default).toBe('current_timestamp(3)');
      expect(result.c.default).toBe('(1 + 2)');
      expect(result.c.check).toBe('`c` > 0');
   });

   it('reads generation expressions with nested calls, commas and quotes', () => {
      const result = columns([
         '  `id` int NOT NULL,',
         '  `label` varchar(40) GENERATED ALWAYS AS (concat(_latin1\'#,\',upper(`id`),_latin1\'it\\\'s\')) VIRTUAL,',
         '  `total` decimal(12,2) GENERATED ALWAYS AS ((`price` * `qty`)) STORED NOT NULL,',
         '  `qty` int DEFAULT NULL,',
         '  PRIMARY KEY (`id`)'
      ].join('\n'));
      expect(Object.keys(result)).toEqual(['id', 'label', 'total', 'qty']);
      expect(result.label.generated).toBe('concat(_latin1\'#,\',upper(`id`),_latin1\'it\\\'s\')');
      expect(result.total.generated).toBe('(`price` * `qty`)');
      expect(result.qty.default).toBe('NULL');
      expect(result.id.generated).toBeUndefined();
   });

   it('finds the columns after a table name with parentheses', () => {
      const result = parseCreateTableColumns('CREATE TABLE `t(1)` (\n  `a` int DEFAULT 1\n)') as Record<string, CreateTableColumn>;
      expect(result.a.default).toBe('1');
   });
});

describe('MySQL parseTrigger', () => {
   it('parses a single statement trigger (no BEGIN ... END)', () => {
      expect(parseTrigger('CREATE DEFINER=`root`@`%` TRIGGER `products_bi` BEFORE INSERT ON `products` FOR EACH ROW SET NEW.price = ABS(NEW.price)', 'products_bi')).toEqual({
         definer: '`root`@`%`',
         sql: 'SET NEW.price = ABS(NEW.price)',
         name: 'products_bi',
         table: 'products',
         activation: 'BEFORE',
         event: 'INSERT'
      });
   });

   it('parses a BEGIN ... END trigger', () => {
      const trigger = parseTrigger('CREATE DEFINER=`app`@`localhost` TRIGGER `log_au` AFTER UPDATE ON `orders` FOR EACH ROW BEGIN\n  INSERT INTO log VALUES (NEW.id);\nEND', 'log_au');
      expect(trigger).toMatchObject({ sql: 'BEGIN\n  INSERT INTO log VALUES (NEW.id);\nEND', table: 'orders', activation: 'AFTER', event: 'UPDATE' });
   });

   it('reads a schema-qualified table with spaces and backticks in its name (MariaDB)', () => {
      const trigger = parseTrigger('CREATE DEFINER=`root`@`%` TRIGGER `db`.`a b_trg` AFTER INSERT ON `db`.`a ``b`` c` FOR EACH ROW SET @a = 1', 'a b_trg');
      expect(trigger).toMatchObject({ table: 'a `b` c', activation: 'AFTER', event: 'INSERT', sql: 'SET @a = 1' });
   });

   it('reads timing and event from the header, not from the body or the name', () => {
      const trigger = parseTrigger('CREATE DEFINER=`root`@`%` TRIGGER `AFTER_DELETE_x` BEFORE INSERT ON `t` FOR EACH ROW UPDATE other SET n = n + 1', 'AFTER_DELETE_x');
      expect(trigger).toMatchObject({ activation: 'BEFORE', event: 'INSERT', sql: 'UPDATE other SET n = n + 1' });
   });

   it('skips FOLLOWS / PRECEDES', () => {
      const trigger = parseTrigger('CREATE DEFINER=`root`@`%` TRIGGER `b` BEFORE INSERT ON `t` FOR EACH ROW FOLLOWS `a` SET NEW.x = 1', 'b');
      expect(trigger.sql).toBe('SET NEW.x = 1');
   });
});

describe('MySQL parseRoutine', () => {
   it('separates characteristics from the body', () => {
      const routine = parseRoutine('CREATE DEFINER=`root`@`%` PROCEDURE `get_product`(IN p_id INT, OUT p_name VARCHAR(100))\n    READS SQL DATA\n    COMMENT \'Get a product\'\nBEGIN SELECT name INTO p_name FROM products WHERE id = p_id; END');
      expect(routine).toEqual({
         definer: '`root`@`%`',
         sql: 'BEGIN SELECT name INTO p_name FROM products WHERE id = p_id; END',
         comment: 'Get a product',
         security: 'DEFINER',
         deterministic: false,
         dataAccess: 'READS SQL DATA'
      });
   });

   it('parses a single statement body', () => {
      expect(parseRoutine('CREATE DEFINER=`root`@`%` PROCEDURE `p`()\nSELECT 1').sql).toBe('SELECT 1');
   });

   it('ignores keywords inside the body', () => {
      const routine = parseRoutine('CREATE DEFINER=`root`@`%` PROCEDURE `p`()\nBEGIN\n  -- not DETERMINISTIC, NO SQL, SQL SECURITY INVOKER\n  SELECT 1;\nEND');
      expect(routine).toMatchObject({ deterministic: false, dataAccess: 'CONTAINS SQL', security: 'DEFINER' });
   });

   it('parses functions: RETURNS, DETERMINISTIC, NOT DETERMINISTIC', () => {
      const func = parseRoutine('CREATE DEFINER=`root`@`%` FUNCTION `f`(p_id int) RETURNS decimal(10,2)\n    DETERMINISTIC\n    SQL SECURITY INVOKER\nRETURN 1');
      expect(func).toMatchObject({ returns: 'decimal(10,2)', deterministic: true, security: 'INVOKER', sql: 'RETURN 1' });
      expect(parseRoutine('CREATE FUNCTION `f`() RETURNS int NOT DETERMINISTIC RETURN 1').deterministic).toBe(false);
      expect(parseRoutine('CREATE FUNCTION `f`() RETURNS varchar(10) CHARSET utf8mb4 RETURN \'a\'')).toMatchObject({ returns: 'varchar(10) CHARSET utf8mb4', sql: 'RETURN \'a\'' });
   });

   it('handles parentheses and quotes inside parameters', () => {
      expect(parseRoutine('CREATE PROCEDURE `p`(IN a DECIMAL(10,2), IN b ENUM(\'x)\',\'y\'))\nSELECT a').sql).toBe('SELECT a');
   });

   it('reads the comment as it is, and nothing else from it', () => {
      const statement = 'CREATE DEFINER=`root`@`%` PROCEDURE `p`()\n    COMMENT \'It\'\'s C:\\\\new\\nNO SQL DETERMINISTIC SQL SECURITY INVOKER\'\nSELECT 1';
      expect(parseRoutine(statement)).toMatchObject({ comment: 'It\'s C:\\new\nNO SQL DETERMINISTIC SQL SECURITY INVOKER', sql: 'SELECT 1', deterministic: false, dataAccess: 'CONTAINS SQL', security: 'DEFINER' });
   });
});

describe('MySQL parseReturnType', () => {
   it('splits type and length', () => {
      expect(parseReturnType('varchar(100) CHARSET utf8mb4')).toEqual({ returns: 'VARCHAR', returnsLength: 100 });
      expect(parseReturnType('int')).toEqual({ returns: 'INT', returnsLength: NaN });
   });

   // #955: the scale was lost (+'12,2' = NaN) and the function was saved back as DECIMAL
   it('keeps precision and scale together', () => {
      expect(parseReturnType('decimal(12,2)')).toEqual({ returns: 'DECIMAL', returnsLength: '12,2' });
   });
});

describe('MySQL parameterLength', () => {
   const row = (props: Partial<ParameterTypeRow>): ParameterTypeRow =>
      ({ NUMERIC_PRECISION: null, NUMERIC_SCALE: null, DATETIME_PRECISION: null, CHARACTER_MAXIMUM_LENGTH: null, ...props });

   it('keeps the scale of decimal parameters (#955)', () => {
      expect(parameterLength(row({ NUMERIC_PRECISION: 12, NUMERIC_SCALE: 2 }))).toBe('12,2');
   });

   it('omits a zero scale', () => {
      expect(parameterLength(row({ NUMERIC_PRECISION: 10, NUMERIC_SCALE: 0 }))).toBe(10);
   });

   it('falls back to datetime precision and character length', () => {
      expect(parameterLength(row({ DATETIME_PRECISION: 6 }))).toBe(6);
      expect(parameterLength(row({ CHARACTER_MAXIMUM_LENGTH: 100 }))).toBe(100);
      expect(parameterLength(row({}))).toBe('');
   });
});

describe('MySQL parseEvent', () => {
   it('parses a recurring event', () => {
      expect(parseEvent('CREATE DEFINER=`root`@`%` EVENT `cleanup` ON SCHEDULE EVERY 1 DAY STARTS \'2030-01-01 00:00:00\' ON COMPLETION NOT PRESERVE DISABLE COMMENT \'Nightly\' DO DELETE FROM products WHERE price = 0', 'cleanup')).toEqual({
         definer: '`root`@`%`',
         sql: 'DELETE FROM products WHERE price = 0',
         name: 'cleanup',
         comment: 'Nightly',
         state: 'DISABLE',
         preserve: false,
         execution: 'EVERY',
         every: ['1', 'DAY'],
         starts: '2030-01-01 00:00:00',
         ends: '',
         at: ''
      });
   });

   it('parses a one-time event', () => {
      expect(parseEvent('CREATE DEFINER=`root`@`%` EVENT `once` ON SCHEDULE AT \'2030-05-01 10:00:00\' ON COMPLETION PRESERVE ENABLE DO CALL p()', 'once'))
         .toMatchObject({ execution: 'ONCE', at: '2030-05-01 10:00:00', preserve: true, state: 'ENABLE', every: [] });
   });

   it('reads the state from the header, not from the body', () => {
      expect(parseEvent('CREATE EVENT `e` ON SCHEDULE EVERY 1 HOUR ON COMPLETION NOT PRESERVE DISABLE DO UPDATE flags SET mode = \'ENABLE\'', 'e').state).toBe('DISABLE');
   });

   it('reads the comment as it is, and nothing else from it or from the name', () => {
      const name = 'a DO b EVERY 3';
      const statement = `CREATE DEFINER=\`root\`@\`%\` EVENT \`${name}\` ON SCHEDULE AT '2030-05-01 10:00:00' ON COMPLETION NOT PRESERVE DISABLE COMMENT 'It''s to DO, ENABLE EVERY 2 DAY' DO SELECT 'don''t DO'`;
      expect(parseEvent(statement, name)).toMatchObject({ comment: 'It\'s to DO, ENABLE EVERY 2 DAY', sql: 'SELECT \'don\'\'t DO\'', state: 'DISABLE', execution: 'ONCE', every: [], at: '2030-05-01 10:00:00', preserve: false });
   });
});

describe('MySQL enum values', () => {
   const enumValues = (type: string) => mapColumn({
      COLUMN_NAME: 'c', COLUMN_KEY: '', DATA_TYPE: 'x', COLUMN_TYPE: type, EXTRA: '', IS_NULLABLE: 'YES'
   } as Parameters<typeof mapColumn>[0], false).enumValues;

   it('keeps the whole list, also with parentheses in the values', () => {
      expect(enumValues('enum(\'a\',\'b (c)\',\'d\')')).toBe('\'a\',\'b (c)\',\'d\'');
      expect(enumValues('set(\'a\',\'b\')')).toBe('\'a\',\'b\'');
      expect(enumValues('varchar(10)')).toBeNull();
   });
});

describe('MySQL mapColumn', () => {
   const row = (props: Record<string, unknown>) => ({
      COLUMN_NAME: 'c',
      COLUMN_KEY: '',
      COLUMN_DEFAULT: null as string,
      TABLE_SCHEMA: 's',
      TABLE_NAME: 't',
      NUMERIC_PRECISION: null as number,
      NUMERIC_SCALE: null as number,
      DATETIME_PRECISION: null as number,
      CHARACTER_MAXIMUM_LENGTH: null as number,
      IS_NULLABLE: 'YES',
      ORDINAL_POSITION: 1,
      CHARACTER_SET_NAME: null as string,
      COLLATION_NAME: null as string,
      EXTRA: '',
      COLUMN_COMMENT: '',
      ...props
   }) as never;

   it('reads the VECTOR dimensions, not its length in bytes', () => {
      expect(mapColumn(row({ DATA_TYPE: 'vector', COLUMN_TYPE: 'vector(3)', CHARACTER_MAXIMUM_LENGTH: 12 }), false))
         .toMatchObject({ type: 'VECTOR', numLength: 3 });
   });

   it('reads the integer display width', () => {
      expect(mapColumn(row({ DATA_TYPE: 'int', COLUMN_TYPE: 'int(11) unsigned', NUMERIC_PRECISION: 10 }), false))
         .toMatchObject({ type: 'INT', numLength: 11, unsigned: true });
   });

   it.each([
      ['VIRTUAL GENERATED', 'VIRTUAL'],
      ['STORED GENERATED', 'STORED'],
      ['PERSISTENT GENERATED', 'STORED'] // MariaDB < 10.2
   ])('reads the expression and the storage of %s columns', (extra, storage) => {
      expect(mapColumn(row({ DATA_TYPE: 'int', COLUMN_TYPE: 'int(11)', EXTRA: extra, GENERATION_EXPRESSION: '`a` * 2' }), false))
         .toMatchObject({ generated: '`a` * 2', generatedStorage: storage });
   });

   it('takes the expression from SHOW CREATE TABLE (MySQL 8 escapes it in information_schema)', () => {
      const createColumns = { l: { name: 'l', type: 'VARCHAR', length: '40', default: null as string, generated: 'concat(_latin1\'#\',`id`)' } };
      expect(mapColumn(row({ COLUMN_NAME: 'l', DATA_TYPE: 'varchar', COLUMN_TYPE: 'varchar(40)', EXTRA: 'VIRTUAL GENERATED', GENERATION_EXPRESSION: 'concat(_latin1\\\'#\\\',`id`)' }), createColumns).generated)
         .toBe('concat(_latin1\'#\',`id`)');
   });

   it('does not take expression defaults for generated columns', () => {
      const column = mapColumn(row({ DATA_TYPE: 'datetime', COLUMN_TYPE: 'datetime', EXTRA: 'DEFAULT_GENERATED', COLUMN_DEFAULT: 'CURRENT_TIMESTAMP' }), false);
      expect(column.generated).toBeUndefined();
   });
});

describe('MySQL vectorToText', () => {
   it('reads float32 values with the shortest text that reads back the same', () => {
      const data = Buffer.alloc(24);
      [1, 2.5, 0.1, -3.4e38, 4e20, 1e-7].forEach((value, i) => data.writeFloatLE(value, i * 4));
      expect(vectorToText(data)).toBe('[1,2.5,0.1,-3.4e+38,4e+20,1e-7]');
      expect(vectorToText(Buffer.alloc(0))).toBe('[]');
   });
});
