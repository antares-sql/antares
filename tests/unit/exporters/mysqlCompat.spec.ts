/**
 * Rewrites of the compatible MySQL/MariaDB export: the dump must import on other versions and on the other server.
 */
import { describe, expect, it } from 'vitest';

import { portableCollations, portableConditionalComments, portableSqlMode, stripDefiner } from '../../../src/main/libs/exporters/sql/mysqlCompat';

describe('mysql compatible export', () => {
   it('rewrites server-specific collations', () => {
      expect(portableCollations('`s` varchar(5) COLLATE utf8mb4_0900_ai_ci) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci'))
         .toBe('`s` varchar(5) COLLATE utf8mb4_unicode_ci) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
      expect(portableCollations('COLLATE=utf8mb4_uca1400_ai_ci')).toBe('COLLATE=utf8mb4_unicode_ci');
      expect(portableCollations('DEFAULT COLLATE = utf8mb4_0900_as_cs')).toBe('DEFAULT COLLATE = utf8mb4_unicode_ci');
      expect(portableCollations('COLLATE uca1400_as_cs')).toBe('COLLATE utf8mb4_unicode_ci');
      expect(portableCollations('collate utf8mb3_de_0900_ai_ci')).toBe('collate utf8mb3_unicode_ci');
      expect(portableCollations('COLLATE utf8mb4_uca1400_german2_ai_ci')).toBe('COLLATE utf8mb4_unicode_ci');
   });

   it('keeps binary collations binary', () => {
      expect(portableCollations('COLLATE utf8mb4_0900_bin')).toBe('COLLATE utf8mb4_bin');
      expect(portableCollations('COLLATE uca1400_bin')).toBe('COLLATE utf8mb4_bin');
   });

   it('leaves portable collations and string literals alone', () => {
      expect(portableCollations('COLLATE utf8mb4_general_ci')).toBe('COLLATE utf8mb4_general_ci');
      expect(portableCollations('COLLATE utf8mb4_unicode_520_ci')).toBe('COLLATE utf8mb4_unicode_520_ci');
      expect(portableCollations('DEFAULT \'utf8mb4_0900_ai_ci\'')).toBe('DEFAULT \'utf8mb4_0900_ai_ci\'');
   });

   // SHOW CREATE TABLE of MySQL 8 has them too: MariaDB would run the MySQL 8-only ones (its version numbers are higher)
   it('drops MySQL 8 conditional comments and unwraps older ones', () => {
      expect(portableConditionalComments('`location` geometry NOT NULL /*!80003 SRID 0 */,')).toBe('`location` geometry NOT NULL,');
      expect(portableConditionalComments('`c` int DEFAULT NULL /*!80023 INVISIBLE */')).toBe('`c` int DEFAULT NULL');
      expect(portableConditionalComments(') ENGINE=InnoDB\n/*!50100 PARTITION BY HASH (`id`)\nPARTITIONS 4 */'))
         .toBe(') ENGINE=InnoDB\nPARTITION BY HASH (`id`)\nPARTITIONS 4');
      expect(portableConditionalComments('`s` varchar(5) DEFAULT \'a\' /* plain */')).toBe('`s` varchar(5) DEFAULT \'a\' /* plain */');
   });

   it('strips the definer of a view', () => {
      expect(stripDefiner('CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `v` AS select 1'))
         .toBe('CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `v` AS select 1');
      expect(stripDefiner('CREATE DEFINER=`a``b`@`10.0.0.%` VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE DEFINER=\'u\'@\'localhost\' VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE DEFINER=root@localhost VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
   });

   it('keeps only portable SQL modes', () => {
      expect(portableSqlMode('STRICT_TRANS_TABLES,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION')).toBe('STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION');
      expect(portableSqlMode('TIME_TRUNCATE_FRACTIONAL')).toBe('');
      expect(portableSqlMode('PIPES_AS_CONCAT,EMPTY_STRING_IS_NULL,SIMULTANEOUS_ASSIGNMENT')).toBe('PIPES_AS_CONCAT');
      expect(portableSqlMode('')).toBe('');
   });
});
