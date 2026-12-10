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

   // MariaDB 11 has UCA 14 collations for other character sets too
   it('keeps the character set of the collation', () => {
      expect(portableCollations('CHARACTER SET ucs2 COLLATE ucs2_uca1400_ai_ci')).toBe('CHARACTER SET ucs2 COLLATE ucs2_unicode_ci');
      expect(portableCollations('COLLATE utf16_uca1400_bin')).toBe('COLLATE utf16_bin');
   });

   it('keeps binary collations binary', () => {
      expect(portableCollations('COLLATE utf8mb4_0900_bin')).toBe('COLLATE utf8mb4_bin');
      expect(portableCollations('COLLATE uca1400_bin')).toBe('COLLATE utf8mb4_bin');
   });

   it('leaves portable collations and string literals alone', () => {
      expect(portableCollations('COLLATE utf8mb4_general_ci')).toBe('COLLATE utf8mb4_general_ci');
      expect(portableCollations('COLLATE utf8mb4_unicode_520_ci')).toBe('COLLATE utf8mb4_unicode_520_ci');
      expect(portableCollations('DEFAULT \'utf8mb4_0900_ai_ci\'')).toBe('DEFAULT \'utf8mb4_0900_ai_ci\'');
      expect(portableCollations('COMMENT \'sorted COLLATE utf8mb4_0900_ai_ci\'')).toBe('COMMENT \'sorted COLLATE utf8mb4_0900_ai_ci\'');
   });

   // SHOW CREATE TABLE of MySQL 8 has them too: MariaDB would run the MySQL 8-only ones (its version numbers are higher)
   it('drops MySQL 8 conditional comments and unwraps older ones', () => {
      expect(portableConditionalComments('`location` geometry NOT NULL /*!80003 SRID 0 */,')).toBe('`location` geometry NOT NULL,');
      expect(portableConditionalComments('`c` int DEFAULT NULL /*!80023 INVISIBLE */')).toBe('`c` int DEFAULT NULL');
      expect(portableConditionalComments(') ENGINE=InnoDB\n/*!50100 PARTITION BY HASH (`id`)\nPARTITIONS 4 */'))
         .toBe(') ENGINE=InnoDB\nPARTITION BY HASH (`id`)\nPARTITIONS 4');
      expect(portableConditionalComments('`s` varchar(5) DEFAULT \'a\' /* plain */')).toBe('`s` varchar(5) DEFAULT \'a\' /* plain */');
   });

   it('leaves conditional comments inside literals alone', () => {
      expect(portableConditionalComments('`c` int COMMENT \'uses /*!80000 hint\',\n  `pt` point NOT NULL /*!80003 SRID 0 */'))
         .toBe('`c` int COMMENT \'uses /*!80000 hint\',\n  `pt` point NOT NULL');
      expect(portableConditionalComments('`c` int COMMENT \'it\'\'s /*!40101 x */\'')).toBe('`c` int COMMENT \'it\'\'s /*!40101 x */\'');
   });

   // Rows may violate a check that was not enforced: an enforced one would reject them on import
   it('drops NOT ENFORCED check constraints', () => {
      expect(portableConditionalComments('CREATE TABLE `t` (\n  `x` int,\n  CONSTRAINT `c1` CHECK ((`x` > 0)) /*!80016 NOT ENFORCED */,\n  CONSTRAINT `c2` CHECK ((`x` < 9))\n) ENGINE=InnoDB'))
         .toBe('CREATE TABLE `t` (\n  `x` int,\n  CONSTRAINT `c2` CHECK ((`x` < 9))\n) ENGINE=InnoDB');
      expect(portableConditionalComments('CREATE TABLE `t` (\n  `x` int,\n  CONSTRAINT `c1` CHECK ((`x` > 0)) /*!80016 NOT ENFORCED */\n) ENGINE=InnoDB'))
         .toBe('CREATE TABLE `t` (\n  `x` int\n) ENGINE=InnoDB');
   });

   it('strips the definer of a view', () => {
      expect(stripDefiner('CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `v` AS select 1'))
         .toBe('CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `v` AS select 1');
      expect(stripDefiner('CREATE DEFINER=`a``b`@`10.0.0.%` VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE DEFINER=\'u\'@\'localhost\' VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE DEFINER=root@localhost VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      expect(stripDefiner('CREATE VIEW v AS select 1')).toBe('CREATE VIEW v AS select 1');
      // MariaDB roles have no host
      expect(stripDefiner('CREATE ALGORITHM=UNDEFINED DEFINER=`app_role` SQL SECURITY DEFINER VIEW v AS select 1'))
         .toBe('CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW v AS select 1');
   });

   it('keeps only portable SQL modes', () => {
      expect(portableSqlMode('STRICT_TRANS_TABLES,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION')).toBe('STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION');
      expect(portableSqlMode('TIME_TRUNCATE_FRACTIONAL')).toBe('');
      expect(portableSqlMode('PIPES_AS_CONCAT,EMPTY_STRING_IS_NULL,SIMULTANEOUS_ASSIGNMENT')).toBe('PIPES_AS_CONCAT');
      expect(portableSqlMode('')).toBe('');
   });
});
