# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [1.1.0-beta.3](https://github.com/antares-sql/antares/compare/v1.1.0-beta.2...v1.1.0-beta.3) (2026-12-31)


### Features

* create a new database from the tools menu in PostgreSQL and SQL Server ([b3dfa9c](https://github.com/antares-sql/antares/commit/b3dfa9c566907a9652a592eda4b544d1dc95905a)), closes [#779](https://github.com/antares-sql/antares/issues/779)
* **translation:** complete the Arabic translation with automatic texts ([131a343](https://github.com/antares-sql/antares/commit/131a343aec853b704baebf5bac6e675a1b5693b0))
* **translation:** complete the Brazilian Portuguese translation with automatic texts ([a21f7a7](https://github.com/antares-sql/antares/commit/a21f7a7e35a0cb140a4ad5c3b9b4cbde3e39aa24))
* **translation:** complete the Catalan translation with automatic texts ([b5530a1](https://github.com/antares-sql/antares/commit/b5530a17dc3eeb83a9c7983ef0759942ad2759c8))
* **translation:** complete the Czech translation with automatic texts ([152ad53](https://github.com/antares-sql/antares/commit/152ad533530f67bc55260de81a014ec49eb501c8))
* **translation:** complete the Dutch translation with automatic texts ([3bd416a](https://github.com/antares-sql/antares/commit/3bd416a9f1c9f3efda90014860397b80921ce3bf))
* **translation:** complete the French translation with automatic texts ([7339419](https://github.com/antares-sql/antares/commit/733941956ca1d970c2d19c081d06e68983a04d5d))
* **translation:** complete the German translation with automatic texts ([1f379ea](https://github.com/antares-sql/antares/commit/1f379eac89053bd42c4ffaba72ae2fa059cd7f7d))
* **translation:** complete the Hebrew translation with automatic texts ([84e9533](https://github.com/antares-sql/antares/commit/84e95334b2ab3e22485a9247868ece46645db0ea))
* **translation:** complete the Indonesian translation with automatic texts ([214ab0d](https://github.com/antares-sql/antares/commit/214ab0d31f7a2c7fb1e5abc118a1c33de8ce6d79))
* **translation:** complete the Japanese translation with automatic texts ([39dd747](https://github.com/antares-sql/antares/commit/39dd747ad0839114e6109d338eb6ad7622c54b31))
* **translation:** complete the Korean translation with automatic texts ([38a0bfa](https://github.com/antares-sql/antares/commit/38a0bfa61f5cf75ad9e1d97e481201eb7e39b733))
* **translation:** complete the Polish translation with automatic texts ([1e8de98](https://github.com/antares-sql/antares/commit/1e8de98261d943d1eb4f3628716ce5f5d39ac5b3))
* **translation:** complete the Russian translation with automatic texts ([fb48f56](https://github.com/antares-sql/antares/commit/fb48f56c26c966aa07642d9fcf7c46ee470a76a6))
* **translation:** complete the Simplified Chinese translation with automatic texts ([c52ae2c](https://github.com/antares-sql/antares/commit/c52ae2c023df79906c89ff80e222e98bc68f8a64))
* **translation:** complete the Spanish translation with automatic texts ([489d21a](https://github.com/antares-sql/antares/commit/489d21a54f73660b119195f7b5268f523e34fe2b))
* **translation:** complete the Traditional Chinese translation with automatic texts ([d71b42b](https://github.com/antares-sql/antares/commit/d71b42bf7154d24f5fed4c4e64463c1d01edffe0))
* **translation:** complete the Ukrainian translation with automatic texts ([1aa227e](https://github.com/antares-sql/antares/commit/1aa227ea6a17072f0d9c5c8ad407590ca0959974))
* **translation:** complete the Uzbek translation with automatic texts ([2e14314](https://github.com/antares-sql/antares/commit/2e1431490ef75150879802d8034c5d5c683132e2))
* **translation:** complete the Vietnamese translation with automatic texts ([800d5d3](https://github.com/antares-sql/antares/commit/800d5d3b67b67192147bce55707b015c6dcd4345))
* **translation:** tell in the settings when a translation is partly automatic ([d9264f6](https://github.com/antares-sql/antares/commit/d9264f68d577aa8ad49979713c961e1ed2bbff2b))
* **UI:** all the indexes and foreign keys of the columns in the header of the results ([6076fd7](https://github.com/antares-sql/antares/commit/6076fd71f53bdeb4caec4a6e7be6f919572c730f))
* **UI:** format action in the context menu of the SQL editors ([40262a6](https://github.com/antares-sql/antares/commit/40262a6e42780c6273bdae27671d394aa7a04a56))
* **UI:** option to show the type of the columns under their name in the results ([317ba09](https://github.com/antares-sql/antares/commit/317ba0930143c68a575c591665986bb3c4037df6))


### Bug Fixes

* a cell changed by someone else overwritten without a warning ([f9e4e14](https://github.com/antares-sql/antares/commit/f9e4e14a0804e5045571505e1a1d1249e201b740))
* arrays, points and bit strings refused when imported from a file ([06ab013](https://github.com/antares-sql/antares/commit/06ab0131f09a2c79a8fa39440cffb057b1967028))
* binary keys typed in the insert rows window read as the path of a file ([c5000ec](https://github.com/antares-sql/antares/commit/c5000ec6b070df5844349ca9227246a6236c9480))
* binary values changed when exported to CSV or JSON and imported again ([c44bb16](https://github.com/antares-sql/antares/commit/c44bb1658a98ae4828afdb4dd1fb0018c3e3baa3))
* bit strings shown and exported with other bits ([71a401b](https://github.com/antares-sql/antares/commit/71a401bdc63c0d9a03a2188d15a9f609fffb2703))
* changes of other tabs lost with a transaction left open by a script ([6fbb56b](https://github.com/antares-sql/antares/commit/6fbb56bbf2490acc71386900af5fcc97517f0c66))
* connections refused when the folder of the app has a % in its name ([9006bec](https://github.com/antares-sql/antares/commit/9006bec35869dfbe7a45f7a2d91264aec9ced35e))
* **core:** changes saved at once in manual commit after a COMMIT of the user ([e7b56ba](https://github.com/antares-sql/antares/commit/e7b56ba58e77fc6a6417f418a1084333b66c9563))
* **core:** connections through an SSH tunnel that never come back after it drops ([1190894](https://github.com/antares-sql/antares/commit/1190894e2e0bad3bf95157852e43072b5b3d7c76))
* **core:** databases behind an SSH tunnel reachable from the local network ([9504f4a](https://github.com/antares-sql/antares/commit/9504f4acbb985958f894f1efcce8778e95e950bb))
* **core:** queries waiting forever when the connections of the pool run out ([7c7f005](https://github.com/antares-sql/antares/commit/7c7f00520cbfebe1f93ab7b72156c2d585f05372))
* **core:** transactions opened without a BEGIN in the script not recognized ([bb2910f](https://github.com/antares-sql/antares/commit/bb2910f4da203e3f939aea3227b03c28f3362213))
* dates of SQLite rewritten in the format of their type ([1264d92](https://github.com/antares-sql/antares/commit/1264d92269474587619b08ea57df26ae44640904))
* digits of the decimals lost in the SQL export of rows ([1656409](https://github.com/antares-sql/antares/commit/1656409c6d84752e9cd2ae789bbe94584e64827f))
* digits of the DOUBLE values changed when written without exponent ([1b708b9](https://github.com/antares-sql/antares/commit/1b708b95470096fc9b2e1ce1f99a83b75a5bbc53))
* digits of the numbers inside JSON values lost reading PostgreSQL and MySQL rows ([7825b09](https://github.com/antares-sql/antares/commit/7825b09b088753d42db66d0ede378f430193aa8f))
* **DuckDB:** wrong text of the triggers when two connections read them together ([feddfdd](https://github.com/antares-sql/antares/commit/feddfdd9da65a93213a47d5bb00fc769d1a8c75e))
* every connection refused when the folder of the app has a space in its name ([f451485](https://github.com/antares-sql/antares/commit/f4514854768388dbdb47736f237a963743f1df92))
* **Firebird SQL:** bytes of the OCTETS columns read as a text ([6aea493](https://github.com/antares-sql/antares/commit/6aea49327bd0c3c636919322b6df4823b09b5698))
* **Firebird SQL:** last digit of the times lost, DATE values not found or not imported ([111c4b7](https://github.com/antares-sql/antares/commit/111c4b74cd914536173f762e1c058e5b57f30c84))
* **Firebird SQL:** some doubles refused by Firebird 3 ([b8a5a8e](https://github.com/antares-sql/antares/commit/b8a5a8e4376d49ce46951b7057fd60da17318c83))
* fraction of seconds lost in the SQL export of all the rows ([431addc](https://github.com/antares-sql/antares/commit/431addc729da82a3ce94585a17b8b009272b70e5))
* fraction of seconds of TIMESTAMP and DATETIME in the SQL export ([684fadd](https://github.com/antares-sql/antares/commit/684fadd1709381a3d5cf75531536265da98ba985))
* **MacOS:** notice of new versions never shown ([4d948eb](https://github.com/antares-sql/antares/commit/4d948eb49d0a769503204a3b12908fafd57a3bec))
* **MySQL:** binary expressions shown as a JSON of their bytes ([dac644c](https://github.com/antares-sql/antares/commit/dac644c7f5e70f4349d6e97ae1fcc218bf1d1526))
* names of the columns copied or exported from the grid ([c5adddf](https://github.com/antares-sql/antares/commit/c5adddfa90bdb43f34c0c9fd2ee0830c44374b31))
* NaN and Infinity lost or refused, texts of numeric columns run as SQL ([b6f242c](https://github.com/antares-sql/antares/commit/b6f242c8cdbd5683f93d89b73e01ea4c709e0ad9))
* **PostgreSQL:** switch of the database ignored with a connection string ([17c6a35](https://github.com/antares-sql/antares/commit/17c6a35653ec518648afd7d76e3fcb8ecc7249da))
* primary and unique keys shown as plain indexes in PostgreSQL and SQLite results ([421c9ac](https://github.com/antares-sql/antares/commit/421c9ace1d48f66809b6b457b8cd3d7376547d7d))
* rows other than the chosen one changed from the results of a query ([066577a](https://github.com/antares-sql/antares/commit/066577a503c6a407859ea0d6274ed58ca7f42054))
* rows with an empty binary value and no key not found when changed ([276a51b](https://github.com/antares-sql/antares/commit/276a51b4477eb4ce02c668fd26f82f5945f56cb6))
* rows without a key not found by the values of some types ([5f4ccb9](https://github.com/antares-sql/antares/commit/5f4ccb90512125e22767061132f7234c9ce41865))
* script of a query tab run again after a change of its rows ([6d69954](https://github.com/antares-sql/antares/commit/6d699544619c73b17ef46fa98229f72c877a8b93))
* spatial values changed or refused when exported ([3a8d3a0](https://github.com/antares-sql/antares/commit/3a8d3a0c7c57e788a13a2d5a02957da60cf713d5))
* **SQL Server:** digits of large DECIMAL and MONEY values lost ([ed519ff](https://github.com/antares-sql/antares/commit/ed519ffaeea162a9cf0c577513c35c5c1c091114))
* **SQL Server:** dump refused with SQL_VARIANT values of different types ([90e1c95](https://github.com/antares-sql/antares/commit/90e1c950d70d59a415e29b3010eb5a862a9f5d0a))
* **SQL Server:** offsets and SQL_VARIANT values changed when read, dumped or copied ([e883657](https://github.com/antares-sql/antares/commit/e883657229cafee9ac2fb3c1af7efaf8943bf7a4))
* **SQLite:** copy of tables to SQLite stopped by a transaction already open ([e2016f5](https://github.com/antares-sql/antares/commit/e2016f541ca312a5ea51cc99cfc5d602a4957295))
* **SQLite:** texts of a BOOLEAN column replaced by 0 when the cell was saved ([b9b20d6](https://github.com/antares-sql/antares/commit/b9b20d6499789b9754f1814251ae76df57b65a73))
* time zone of the dates lost in the SQL export of rows ([5f3ebb8](https://github.com/antares-sql/antares/commit/5f3ebb8b4ac37df62f1ac3f4d47e2981451d36cd))
* total size of a schema missing with materialized views, or added to the one of the others ([8a33e2f](https://github.com/antares-sql/antares/commit/8a33e2f860bbb080fac20edf8918a9ed94b237ce))
* **translation:** correct the Arabic delete button and delete confirmation ([ba4e5e3](https://github.com/antares-sql/antares/commit/ba4e5e38553eaba5a59eb222745ddc5619899d5c))
* **translation:** count the texts of the nested groups in the coverage of a language ([586da59](https://github.com/antares-sql/antares/commit/586da59e3604551c157ee6e6c79fc3abca6efbbc))
* **translation:** typo in the English text of the domain name ([5b99c9c](https://github.com/antares-sql/antares/commit/5b99c9c8168748eccf069e774339998334787763))
* **translation:** wrong meaning of some automatic texts ([9d97093](https://github.com/antares-sql/antares/commit/9d9709334449ab526ef588f9b2b7ac4274a5dac5))
* **UI:** AI chat button and logo misplaced in the titlebar with right-to-left languages ([8c43ac6](https://github.com/antares-sql/antares/commit/8c43ac6bd9c68b57da874f2e57a514088e378328))
* **UI:** confirmation of the queries of the AI agents that doesn't open ([3e105a8](https://github.com/antares-sql/antares/commit/3e105a89e0ffec0210fc5ea7cb17097f6787ef05))
* **UI:** copied text replaced by the cell of the grid changed before ([a4dc31f](https://github.com/antares-sql/antares/commit/a4dc31f5726083f6b00fd960d39fae1b2e023613))
* **UI:** database names shown in uppercase in the database select ([88e5f7c](https://github.com/antares-sql/antares/commit/88e5f7c71ba446cf30ef0244672ca0014525adb8))
* **UI:** error on window resize after its remote object was released ([0f3cffa](https://github.com/antares-sql/antares/commit/0f3cffa8f8d821f6abf4b9797601c886ce6bef7a))
* **UI:** header of the row numbers not aligned with the numbers ([a374f6f](https://github.com/antares-sql/antares/commit/a374f6f6a5211363d1629f776f59644a9c633fdc))
* **UI:** make the right-to-left layout the mirror of the left-to-right one ([859561a](https://github.com/antares-sql/antares/commit/859561aa65d84467f0ab23bbdd565556ffc23928))
* **UI:** mirror the directional icons in right-to-left languages ([4bdd598](https://github.com/antares-sql/antares/commit/4bdd5989c7c2f66ff51fae71549278e2ce4e8cc8))
* **UI:** open transactions lost without notice switching the database ([40fe6b4](https://github.com/antares-sql/antares/commit/40fe6b4a8b21191f3b1c9794c3d52a8c1f23b9f4))
* **UI:** results without a table have no name in their tab ([19ff1f5](https://github.com/antares-sql/antares/commit/19ff1f5912c9ba553c22d3f3f8561600259f6f29))
* **UI:** selected cell hidden under the header of the grid moving with the arrows ([9ed6608](https://github.com/antares-sql/antares/commit/9ed66088a0a8f13ce6e7e0bd8c215f0305f49efe))
* **UI:** size tooltip of the schemas taller than the ones of the tables ([eb5d6b5](https://github.com/antares-sql/antares/commit/eb5d6b522589bb0a5307376b33731edb97b1c8bd))
* **UI:** tab with manual commit marked as unsaved without a transaction open ([e57602c](https://github.com/antares-sql/antares/commit/e57602cb07421e816510b4f7b48dcdc4e158ff0a))
* **UI:** transaction left open and out of sight going back to auto commit ([a993c57](https://github.com/antares-sql/antares/commit/a993c57760ab303fc69d0b5b9ef3cf9a83d57029))
* values changed when exported to Parquet ([5b6462f](https://github.com/antares-sql/antares/commit/5b6462fa8e94f81752f4b090a36313a26358a5f0))
* values of the JSON files changed by the import ([eeb5ad2](https://github.com/antares-sql/antares/commit/eeb5ad2395ce65bfa74c0372c582cc2c01a82fd8))
* **Windows:** check of the sender of the IPC calls turned on again ([ee11a79](https://github.com/antares-sql/antares/commit/ee11a79a3c0ce3b25a3eea53169df3c19effd0e8)), closes [#683](https://github.com/antares-sql/antares/issues/683) [#700](https://github.com/antares-sql/antares/issues/700)

## [1.1.0-beta.2](https://github.com/antares-sql/antares/compare/v1.1.0-beta.1...v1.1.0-beta.2) (2026-12-29)


### Features

* **core:** comparison of the structure of two schemas ([73a4a85](https://github.com/antares-sql/antares/commit/73a4a85258702e238d2c8af9862b2150690c0404))
* **core:** copy a schema to another connection ([3be4c2a](https://github.com/antares-sql/antares/commit/3be4c2a56434dcdea9a4c7d5ce116032b81f32b0))
* **core:** copy tables to a connection of another engine ([359a3e4](https://github.com/antares-sql/antares/commit/359a3e4b3fb28d7952cbf3bd428117a66ca27bb0))
* **core:** copy to a new SQLite or DuckDB file ([5da42b1](https://github.com/antares-sql/antares/commit/5da42b1be2122a24a7d20c96ff3a33ce6a9eb46c))
* **core:** schema creation option and gzip or zip files in SQL export and import ([24aa197](https://github.com/antares-sql/antares/commit/24aa197b6c07c55f7a13c7f206204e51ebc1bb1d))
* **core:** SQL dumps go in the schema chosen at import ([122b303](https://github.com/antares-sql/antares/commit/122b303703a5d2f623e76bc42e1faafd5f454fda))
* **core:** SQL files for another engine ([9c02bb0](https://github.com/antares-sql/antares/commit/9c02bb04dd8a0009ff58f6dc5d07319660e209ff))
* **core:** SQL import recognizes the schema named in the file ([ca7b727](https://github.com/antares-sql/antares/commit/ca7b727ac41a75379a8eab6688e500c21529b55f))
* **UI:** bar beside the line numbers on the lines changed since the last save ([9ef655c](https://github.com/antares-sql/antares/commit/9ef655cc02c272e504041b62cc920bedddc3aaf0))
* **UI:** check of the rows that would stop a migration script ([ee58d20](https://github.com/antares-sql/antares/commit/ee58d205e676e953589a5f0b0bdebf8bef882f12))
* **UI:** choose the destination schema before importing an SQL file ([aeb2b8d](https://github.com/antares-sql/antares/commit/aeb2b8d75aa5c14e84eb8d5a82ceb7ba904650f7))
* **UI:** colors for all the data types ([79d7641](https://github.com/antares-sql/antares/commit/79d76412b25b3ad5e43712b9d68391fc41065493))
* **UI:** explorer elements highlighted while their context menu is open ([bfc0945](https://github.com/antares-sql/antares/commit/bfc09459e5aad8b77f0d6e6f5f5346ecdd1080c8))
* **UI:** migration script for SQLite, DuckDB and Firebird SQL ([e18d780](https://github.com/antares-sql/antares/commit/e18d780004fee5e4eaacf5e15c0153286cb89fdc))
* **UI:** migration script from the comparison of two schemas ([d0e341d](https://github.com/antares-sql/antares/commit/d0e341d7b45bf01b8fba13e6ed30cb56f9980ddc))
* **UI:** schema of the tab in use moved from the tab toolbars to the footer ([5e74160](https://github.com/antares-sql/antares/commit/5e741601a4cd0c4a33753c8a75b1545797eae877))
* **UI:** tab with the differences between two schemas ([84ab7ae](https://github.com/antares-sql/antares/commit/84ab7ae3eff32e8fbc63c7ea60c30ddbd88bdecc))
* **UI:** three more folder colors ([97889a7](https://github.com/antares-sql/antares/commit/97889a7f64fd841f85493b30f96319e650ee9ac3))
* **UI:** types of a copy chosen from a list, with their colors ([1e7f892](https://github.com/antares-sql/antares/commit/1e7f89212b207573950af6699b98b9d1cc6c4c1b))
* **UI:** unsaved changes highlighted in the table settings ([e6e7bcb](https://github.com/antares-sql/antares/commit/e6e7bcb365f373ecc7f03a5812999ec0f8deef83))


### Bug Fixes

* **core:** app data export losing attached databases and keeping SSH passwords that were excluded ([3860658](https://github.com/antares-sql/antares/commit/386065814e131d4b4d46eefbadc7caf0209d91dc))
* **core:** copies to Firebird and SQL Server keep every digit of doubles ([1b0354c](https://github.com/antares-sql/antares/commit/1b0354c1425c1f3a0a9c76a657f00b8a99d7505b))
* **core:** details of internal errors sent to the AI agents by the MCP server ([9f6b37c](https://github.com/antares-sql/antares/commit/9f6b37c6e9fbce87068f5c15d6bc2b89415628f8))
* **core:** end of nested comments followed by an asterisk, schemas of statements after them ([2418366](https://github.com/antares-sql/antares/commit/24183661d4879e396a1395551f2b34dbffa4e032))
* **core:** export of all the rows stuck when the file can't be written ([512ebe2](https://github.com/antares-sql/antares/commit/512ebe2fc440f13e64243fcba1f894ed29c4d4dd))
* **core:** exports and copies can be stopped while they are prepared ([73b1b11](https://github.com/antares-sql/antares/commit/73b1b11bf38156844cd4cc5552c385846a878144))
* **core:** foreign keys on more columns in the DDL of tables ([ec8ca5c](https://github.com/antares-sql/antares/commit/ec8ca5cc677509f191da8a747c0a03dc30def62a))
* **core:** foreign keys on several columns changed in the table editor ([eda9512](https://github.com/antares-sql/antares/commit/eda951264c691e2a10e9f5095ec2f5afb2f85123))
* **core:** handle nested block comments in PostgreSQL and SQL Server scripts ([78e8ffc](https://github.com/antares-sql/antares/commit/78e8ffc4d700b93784ef5be3ab7024fc940da4cb))
* **core:** import and opening of UTF-16 SQL files, like the scripts of SQL Server Management Studio ([25c0357](https://github.com/antares-sql/antares/commit/25c035743f4994f31bd8243dbb7b0b3477487266))
* **core:** rows with NULL in their unique key not deleted, without an error ([259386d](https://github.com/antares-sql/antares/commit/259386d5dc36845d311ccce0f3fc5cccea6a1c13))
* **core:** schema to choose in the import of a dump that creates its own ([8d1f30d](https://github.com/antares-sql/antares/commit/8d1f30d24e2257da0bf752fb5b761c03290a4b9c))
* **core:** scripts with transactions and routines run from a query tab ([abb7543](https://github.com/antares-sql/antares/commit/abb7543f2d69182cb90d766df52281980b835966))
* **core:** transactions left open by a failed script ([20cd639](https://github.com/antares-sql/antares/commit/20cd6395b8684f7bba47f49d4a512dc8e502fa09))
* **deps:** security updates of the packages used by the MCP server ([bf65c44](https://github.com/antares-sql/antares/commit/bf65c440816c52e5c31acf352edd554b6b5040d7))
* **DuckDB:** data summary failing on dates before 1677 or after 2262 ([4dce8e2](https://github.com/antares-sql/antares/commit/4dce8e2b9c67f85270a61c3579211a12b7dd01c3))
* **DuckDB:** errors of copies, imports and exports are notified once ([92c9819](https://github.com/antares-sql/antares/commit/92c9819d798280a63e897a87c9f021f43af7a095))
* dump of a table that doesn't exist anymore only drops it ([c27f582](https://github.com/antares-sql/antares/commit/c27f582439af0becb94fe9dad558a115e9e5afcc))
* export that never ends when the connection is lost ([c91426c](https://github.com/antares-sql/antares/commit/c91426c1c6fd7c412b34d87428adbbf3153acc42))
* failed or cancelled export replaces the file that was there with an incomplete one ([a072052](https://github.com/antares-sql/antares/commit/a07205240147533368ad8ee065f095d62da5af11))
* **Firebird SQL:** functions and packages left out of dumps and copies in silence ([edabedd](https://github.com/antares-sql/antares/commit/edabedd86071bae65a09af8387a8ab882f472463))
* **Firebird SQL:** texts without a character set changed in dumps when not UTF-8 ([94eceb0](https://github.com/antares-sql/antares/commit/94eceb03bff42476b775e7cc66768722fe7f03e5))
* **Firebird SQL:** texts without a character set changed in silence by a copy to another engine ([7fe634d](https://github.com/antares-sql/antares/commit/7fe634de0e02194b96e5c5590a469009cb5d4232))
* import of an SQL file refused by the main process on read-only connections ([4d84cd7](https://github.com/antares-sql/antares/commit/4d84cd724d8424a5cedcc188d9db89aa73ae6a96))
* line break in the name of a table runs the rest of it as SQL when a dump is imported ([4dba51b](https://github.com/antares-sql/antares/commit/4dba51b6f6141d11239d4220a250d458c93b94f3))
* loss of row-level security not told in the preview of a copy to another engine ([1862e76](https://github.com/antares-sql/antares/commit/1862e769848e7e16d003b50e07772147b6f9509d))
* **MariaDB:** JSON values kept as they are in SQL exports ([3f7a256](https://github.com/antares-sql/antares/commit/3f7a2563ab651664582575087c33b08e6c58c9e9))
* **MySQL:** dump of a server with ANSI_QUOTES can't be imported ([d3a0255](https://github.com/antares-sql/antares/commit/d3a02551c5c2ca08e067ca593a5bf7e65002448d))
* **MySQL:** generated values out of range refused, not changed, in tables without transactions ([7b3f1a7](https://github.com/antares-sql/antares/commit/7b3f1a788c0ee1134ec6f15431490259f2d43e6e))
* **MySQL:** import of dumps whose routines end with END$$, like the ones of phpMyAdmin ([4b1bea9](https://github.com/antares-sql/antares/commit/4b1bea9e390690fe92e1189064a4d30215494c32))
* **MySQL:** last digit of doubles in SQL exports ([bd5ea87](https://github.com/antares-sql/antares/commit/bd5ea879f07d7f0568cfb665fc6d79c15863b65c))
* **MySQL:** last digit of doubles in the grids ([3f35498](https://github.com/antares-sql/antares/commit/3f35498548b80ff295bb0992de298dedda03514a))
* **MySQL:** migration script cuts the values that don't fit on servers not strict ([ff7d1a1](https://github.com/antares-sql/antares/commit/ff7d1a168347a74456ebbf9a754a3102cf6dd795))
* **MySQL:** values too long are refused, not cut, importing a file into a table without transactions ([5d342b2](https://github.com/antares-sql/antares/commit/5d342b2b95af15dcfb78772db02403196c1e08b3))
* **PostgreSQL:** arrays refused or changed when exported, copied and edited ([089028e](https://github.com/antares-sql/antares/commit/089028e2bb32f7000af8c4a2705dddccf6c4cdb9))
* **PostgreSQL:** change of indexes and constraints with uppercase letters or spaces in their name ([b910f98](https://github.com/antares-sql/antares/commit/b910f9811a1f9f6c6f337e3f0e26e26b29abe610))
* **PostgreSQL:** dump without the rows hidden by row-level security says nothing ([0f921ae](https://github.com/antares-sql/antares/commit/0f921ae7a9ea0cf521e7608d6eb87dbd3342a01c))
* **PostgreSQL:** floats rounded to 15 digits by servers before version 12 ([3f0a3e4](https://github.com/antares-sql/antares/commit/3f0a3e41353c96d20733b573688f48e7cebf5330))
* **PostgreSQL:** intervals shown as JSON, and changed or lost by exports and edits ([4e27633](https://github.com/antares-sql/antares/commit/4e2763383e18f4c699c56d81544322aa18437c85))
* **PostgreSQL:** migration script that cut the values too long for a new type ([e47404d](https://github.com/antares-sql/antares/commit/e47404d21b870dbeaa3969dbeb83d9bd05c1c0f4))
* **PostgreSQL:** partitions and inheritance of the tables kept in SQL exports ([a1f4124](https://github.com/antares-sql/antares/commit/a1f4124239938a2818133f9281ddbb560d7ee6b0))
* **PostgreSQL:** row-level security and its policies missing in dumps and copies ([7b6ae7d](https://github.com/antares-sql/antares/commit/7b6ae7dc75d9b2e380eb5add56d3af6b174e8856))
* **PostgreSQL:** rows with arrays or JSON not found when edited or deleted in tables without a key ([adf41ba](https://github.com/antares-sql/antares/commit/adf41ba2d8e67d210908f4538b11c573e2c1d4de))
* **PostgreSQL:** rows with JSON numbers like 1.50 or other spaces not found in tables without a key ([760f277](https://github.com/antares-sql/antares/commit/760f2774d8a17783b0ddb2256aa0d1bef519d1bb))
* **PostgreSQL:** rows with JSON or arrays not changed nor deleted without a key ([b21533b](https://github.com/antares-sql/antares/commit/b21533bb735413f33ddcd390710cafda1d1a1835))
* **PostgreSQL:** wrong or no row changed by geometric values in tables without a key ([4ebc7d3](https://github.com/antares-sql/antares/commit/4ebc7d39b3f46eed27adb1aaac139eddffa37be1))
* rows with NUL characters or not UTF-8 lost in SQLite and DuckDB dumps ([de0bcdb](https://github.com/antares-sql/antares/commit/de0bcdb2ac23ae21ea08eed41017f5fc54a7f1f0))
* **SQL Server:** all the decimals of money values in SQL exports ([9af00ce](https://github.com/antares-sql/antares/commit/9af00ceebe0c9e57a0dcae7fc83cb18c36feeee6))
* **SQL Server:** encrypted or unreadable modules left out of dumps and copies in silence ([4dfb23f](https://github.com/antares-sql/antares/commit/4dfb23f9b90b66e0b8d2059d41ff1a55f5e9a1f7))
* **SQL Server:** identity of the fields without a key lost in the table editor ([9752238](https://github.com/antares-sql/antares/commit/9752238520ad8a54a7049b7c16e11bb99156f331))
* **SQL Server:** kind, order and included columns of the indexes lost in exports and copies ([566ae86](https://github.com/antares-sql/antares/commit/566ae8600c9434977a52484a1625cc459b8902da))
* **SQL Server:** rows hidden by a security policy missing in dumps and copies with no error ([551b8ff](https://github.com/antares-sql/antares/commit/551b8ffae0b97de8e17067daf019276adfb4282a))
* **SQL Server:** security policies missing in dumps and copies ([d79c202](https://github.com/antares-sql/antares/commit/d79c202de8fb8f077b837b53479faadafcf4fdf1))
* **SQL Server:** sequences, synonyms and types left out of dumps and copies in silence ([aefa3ec](https://github.com/antares-sql/antares/commit/aefa3ecd562db161679aeeee51f0b4c5ce7a05c3))
* **SQL Server:** SQL export of tables with XML indexes ([a3e549f](https://github.com/antares-sql/antares/commit/a3e549f622de9bb7bfa01f72c076fdd03c548049))
* **SQLite:** condition of partial indexes lost when written without a space after WHERE ([e1533ed](https://github.com/antares-sql/antares/commit/e1533ed2227c09b78f6c21cee11604ba6ef33615))
* **SQLite:** import of an incomplete dump drops the tables and loses their rows ([1b3195f](https://github.com/antares-sql/antares/commit/1b3195f4bb6c3ab9327fc0e17e2c46f5c4c7d091))
* **translation:** restore the action placeholder in Indonesian ([aac354f](https://github.com/antares-sql/antares/commit/aac354f5dc9d01dcd895ff31a0b1d137ef84d9eb))
* **UI:** accent of the theme previews no longer follows the active theme ([47a8e4c](https://github.com/antares-sql/antares/commit/47a8e4cca5b4f5e9977b2611625a410ceaacc451))
* **UI:** AUTO_INCREMENT of a field cleared if its row was drawn again while the indexes were loading ([58c9238](https://github.com/antares-sql/antares/commit/58c92381f0eb9b9bc3b45b8fa615e91ccba5da4c))
* **UI:** connections opened by the comparison of schemas shown as opened by the user ([083d72d](https://github.com/antares-sql/antares/commit/083d72d7c071f26d5cb35403daa6b042075e236b))
* **UI:** copy window keeps its destination when opened again ([a863852](https://github.com/antares-sql/antares/commit/a863852ed429943f5dd68abe01d4a74746932eb2))
* **UI:** light text on saturated mid-tone accents ([89bc4a9](https://github.com/antares-sql/antares/commit/89bc4a9550b9ce20ab3dae18ed0e8ee2a926fa2f))
* **UI:** path fields look like the other inputs, AI tab icon aligned ([3b917e8](https://github.com/antares-sql/antares/commit/3b917e814f09082850d660282cfa1eca52b53368))
* **UI:** scale of the numbers missing in the types of the insert rows window ([38a4cdc](https://github.com/antares-sql/antares/commit/38a4cdc34e5233bfdbf16a66b9850c15d45616ad))
* **UI:** size icon of schemas aligned with the ones of tables ([2321997](https://github.com/antares-sql/antares/commit/2321997587915a9abd60e39f4aa115939e344722))
* **UI:** text of a restored query tab lost when its file is missing ([83160c5](https://github.com/antares-sql/antares/commit/83160c5ac1a6c5127c1c7e4e799adbe722241687))
* wrong rows changed in tables without a key when a text has '= null', in SQLite and Firebird SQL ([1fb7994](https://github.com/antares-sql/antares/commit/1fb7994c02a8c238692444c8f57ab8eedc464a14))


### Improvements

* **PostgreSQL:** statements without results are not parsed ([3a6eb68](https://github.com/antares-sql/antares/commit/3a6eb68f7a1294e5794ddcc362f941268643ea26))

## [1.1.0-beta.1](https://github.com/antares-sql/antares/compare/v1.1.0-beta.0...v1.1.0-beta.1) (2026-12-27)


### Features

* **core:** connection to MySQL, MariaDB and PostgreSQL through a local socket, closes [#880](https://github.com/antares-sql/antares/issues/880) ([32091ca](https://github.com/antares-sql/antares/commit/32091caceefadf797ca7f68397e0c6eae4b6b891))
* **SQLite:** attached databases, closes [#1018](https://github.com/antares-sql/antares/issues/1018) ([c3d54af](https://github.com/antares-sql/antares/commit/c3d54af197ca5ccba0bb9e6a02530a3f079a016a))
* **translation:** complete Traditional Chinese (zh-TW) translation ([c11c68d](https://github.com/antares-sql/antares/commit/c11c68da1a474ef192da0329fc67a0cdf53a6cb1))
* **UI:** "Edit cell" in the context menu of the data grid ([cca1017](https://github.com/antares-sql/antares/commit/cca101776e9c858b0d592a113934ccbac1fdb513))
* **UI:** "Edit" instead of "Settings" in the tooltip of the edit tabs ([42c8f0b](https://github.com/antares-sql/antares/commit/42c8f0b52fa6e33a9492f263a8a31d82d7bdfda6))
* **UI:** clearer temporary tabs, with a dashed underline and "Keep open" ([5a397b1](https://github.com/antares-sql/antares/commit/5a397b12cfada6da241a88468f93dd2595b7bcf1)), closes [#1085](https://github.com/antares-sql/antares/issues/1085)
* **UI:** column headers shown for results without rows ([67249c2](https://github.com/antares-sql/antares/commit/67249c24f6e75fc7dcb643a52cdac9f1f0ff217c))
* **UI:** copy the values of a column from the data grid, closes [#593](https://github.com/antares-sql/antares/issues/593) ([7a592a8](https://github.com/antares-sql/antares/commit/7a592a873b554a17ce6a77812bf0457024e0e8d9))
* **UI:** CSV options remembered for the next exports and copies, closes [#1020](https://github.com/antares-sql/antares/issues/1020) ([83d5455](https://github.com/antares-sql/antares/commit/83d5455e65b3c595807a4365798a6b488bba0087))
* **UI:** double click between columns to fit their content ([fecbec4](https://github.com/antares-sql/antares/commit/fecbec4f1b04b351ee8dd9ce26db12992cc575cc))
* **UI:** edit shortcut and consistent icons in the explorer context menus ([2bc64c4](https://github.com/antares-sql/antares/commit/2bc64c41feb22c8ed00d6eab07f3c71c8879281a))
* **UI:** exact total rows of tables, closes [#1026](https://github.com/antares-sql/antares/issues/1026) ([4c5da11](https://github.com/antares-sql/antares/commit/4c5da1106c2d59b9310b3dee2569812bcc1b6720))
* **UI:** favorite tables on top of the explorer, closes [#1009](https://github.com/antares-sql/antares/issues/1009) ([4639a0b](https://github.com/antares-sql/antares/commit/4639a0bffd95fea0573dd2d7b0630fed8b62c950))
* **UI:** format and clear buttons at the bottom right of the SQL editors ([fcb9b5a](https://github.com/antares-sql/antares/commit/fcb9b5a3314184d6b81b79184522dc953dc88ddf))
* **UI:** notification after every copy ([dcb90f0](https://github.com/antares-sql/antares/commit/dcb90f044407a09bdd913d9c3dfc91f6251a4d6b))
* **UI:** open a query of the console in a query tab ([21710fc](https://github.com/antares-sql/antares/commit/21710fcf45fafc8d6f0d8feff7e11bd72b65407f))
* **UI:** open the filtered rows of a table as a query, closes [#826](https://github.com/antares-sql/antares/issues/826) ([a3f6311](https://github.com/antares-sql/antares/commit/a3f631143442057bdf5b8def1dac6eee14ce20dc))
* **UI:** red button and clear verb in the confirmations that delete something, closes [#391](https://github.com/antares-sql/antares/issues/391) ([e000149](https://github.com/antares-sql/antares/commit/e000149ac28b4732a1a2d834ab2b6c4881cbb060))
* **UI:** resize columns and fit them to their content in every table ([ba63335](https://github.com/antares-sql/antares/commit/ba63335e806c561dfa6290e48155ba2025a72e43))
* **UI:** review data changes before saving them, closes [#720](https://github.com/antares-sql/antares/issues/720) ([5ea345a](https://github.com/antares-sql/antares/commit/5ea345a5d6aac593308e2202634727efd5e643fd))
* **UI:** search the explorer with regular expressions, closes [#980](https://github.com/antares-sql/antares/issues/980) ([594b8a1](https://github.com/antares-sql/antares/commit/594b8a16dfecc1945499df99b3cb0d507a9b4d5c))
* **UI:** SQL INSERT export without the auto increment columns, closes [#395](https://github.com/antares-sql/antares/issues/395) ([fa8c2fe](https://github.com/antares-sql/antares/commit/fa8c2fe83777f2a075c30dcb66bfd7b23e731f87))
* **UI:** toolbars of the tabs hide every text before moving actions to a menu ([f39bbb0](https://github.com/antares-sql/antares/commit/f39bbb0038ff453319edfec5162c2ee000b461be))


### Bug Fixes

* **core:** escape quotes and write JSON values in CSV exports ([0090028](https://github.com/antares-sql/antares/commit/0090028d85d27bfae3a52e4f797f0a45f32577d9)), closes [#516](https://github.com/antares-sql/antares/issues/516) [#770](https://github.com/antares-sql/antares/issues/770)
* **core:** late cancel stopping the next query of the tab in MySQL, MariaDB and PostgreSQL ([04a1be8](https://github.com/antares-sql/antares/commit/04a1be892ca85a6795d044d75a6fae749d3364f2))
* **core:** limited queries with duplicate column names not sortable in MySQL, MariaDB and Firebird ([be18949](https://github.com/antares-sql/antares/commit/be189494a3ccc31c8828e720def75ddc4aacd143))
* **core:** 转义 CSV 表头中的分隔符、引号和换行符 ([98d6082](https://github.com/antares-sql/antares/commit/98d6082c1052467bc2d42cd755b4e0552a2e0576))
* **MySQL:** results with computed columns not sortable ([0fb3f85](https://github.com/antares-sql/antares/commit/0fb3f85bf73a35730c45d1aacb1afad203328629))
* **PostgreSQL:** materialized views not deleted from the context menu ([697c4d8](https://github.com/antares-sql/antares/commit/697c4d82aa85fb665f3409c609ee212a71407fe1))
* **SQL Server:** limited queries with duplicate column names not sortable ([f308d48](https://github.com/antares-sql/antares/commit/f308d489dceb5c4e1cf8d7867fbb9761b7b012ba))
* **SQL Server:** results with unnamed columns not sortable ([b3c369d](https://github.com/antares-sql/antares/commit/b3c369d465d6ee4f49e6f5ca9c9225bd06898239))
* **SQL Server:** rowversion and period columns left out of the SQL INSERT copied or exported ([eb4260a](https://github.com/antares-sql/antares/commit/eb4260aaf89cea075ce0dab6608f969424a51227))
* **SQLite:** structure of attached tables with the name of a table of the main database ([66e13f6](https://github.com/antares-sql/antares/commit/66e13f6d133eda50d2749ca166b6e2ae8dd2dca3))
* **UI:** binary values broken when copying a row as SQL or Markdown ([e32a213](https://github.com/antares-sql/antares/commit/e32a21367b6a121f2bbf68347939099063567207))
* **UI:** binary values written as JSON when copying a row as CSV ([437d875](https://github.com/antares-sql/antares/commit/437d8754fd59de4cbd0d98c38906d1b54b9c2d14))
* **UI:** clicks on a column header lost while sorting, closes [#617](https://github.com/antares-sql/antares/issues/617) ([ebaf0ca](https://github.com/antares-sql/antares/commit/ebaf0ca5c0f4405505db980d7441e8b80c7864e9))
* **UI:** column widths changing while scrolling the results ([902995e](https://github.com/antares-sql/antares/commit/902995eccbe211a203c0055f10520c6535761e71))
* **UI:** context menu shown again after cancelling a deletion ([6ca259b](https://github.com/antares-sql/antares/commit/6ca259bc9d5872a2301fba09ee5f6f149d8ed214))
* **UI:** generated columns left out of the SQL INSERT copied or exported ([afc143d](https://github.com/antares-sql/antares/commit/afc143da35d3c167ee46f8b89b4c3f3724ede0f0))
* **UI:** light icon of the copy as Markdown entry in light themes ([77a293f](https://github.com/antares-sql/antares/commit/77a293f20eb28c7f7462106efd5cc07a0c8136ef))
* **UI:** lone row number header shown in query tabs without results ([8ac55ab](https://github.com/antares-sql/antares/commit/8ac55ab5740986c7ae7b38435611d243ae4fc133))
* **UI:** rows with computed columns not copied as SQL INSERT ([98ddafd](https://github.com/antares-sql/antares/commit/98ddafdbfa5ab82490fc2b322049803cd1fe0720))
* **UI:** same shortcut assignable twice with the modifiers in another order ([87c6d3f](https://github.com/antares-sql/antares/commit/87c6d3f0a44ecf17ffa47e1dcf809cd0bd87bb6a))
* **UI:** text and highlight of a cell moving by 1px when edited ([2e72894](https://github.com/antares-sql/antares/commit/2e728948754106fc850d637e1b36fb5c1744b206))


### Improvements

* **core:** load drivers, faker and AI SDKs at first use ([07a5b69](https://github.com/antares-sql/antares/commit/07a5b69c52271d2767326ea182ceb754b52b3744))
* **UI:** fewer rendered rows in the data grid, updated while scrolling ([27226ec](https://github.com/antares-sql/antares/commit/27226ecfc2d6520a3f23571e1c59308c09f7c797))

## [1.1.0-beta.0](https://github.com/antares-sql/antares/compare/v1.0.0...v1.1.0-beta.0) (2026-12-24)


### Features

* **app:** add functionality to clear app data and query history with confirmation modals ([7a63f59](https://github.com/antares-sql/antares/commit/7a63f5950123833f9711cc750e54c5e2cd2388e3))
* **core:** chart config types, suggestion and .sql comment helpers ([a02e2b6](https://github.com/antares-sql/antares/commit/a02e2b61b11843ff9b0b57dd4674d012b759c9b6))
* **core:** estimated plan of a query for the AI agents ([df183cc](https://github.com/antares-sql/antares/commit/df183ccfdd1a270f50eafcc25a941aacc3b7c38e))
* **core:** export of all the rows in CSV, JSON, SQL, PHP and Markdown ([21c6c7f](https://github.com/antares-sql/antares/commit/21c6c7f5eb5c24ce452b0e0fd53a21caa81f09c9))
* **core:** exports and imports as background tasks with their own id ([16f492a](https://github.com/antares-sql/antares/commit/16f492a15e4962b9198a615d0c3a9ef4c8e96e87))
* **core:** generate foreign key values from the referenced table ([5365111](https://github.com/antares-sql/antares/commit/53651114ad70d8ad0d2e3ad3b98d393cdb4ed0bf))
* **core:** Parquet export on every engine ([4bb39af](https://github.com/antares-sql/antares/commit/4bb39afa25f617892c5f1c76238b647ca188aec2))
* **core:** plan of a query as one tree for PostgreSQL, MySQL and MariaDB ([35c9403](https://github.com/antares-sql/antares/commit/35c9403c9512c9676d42adcd294032f86bbe316e))
* **core:** read ~/.ssh/config in SSH tunnels ([ff82077](https://github.com/antares-sql/antares/commit/ff820777978e1f499b6e89f155306cf2c635e3d3))
* **core:** rows of a file imported into a table of any engine, as a background task ([ff587fe](https://github.com/antares-sql/antares/commit/ff587fec00e098cced453a7a4628087b5608c926))
* **core:** rows of a query read in blocks on every engine ([6ac0f22](https://github.com/antares-sql/antares/commit/6ac0f22a2ee8da6621499261abe990e72265b643))
* **core:** set_chart MCP tool for AI agents ([65d64bb](https://github.com/antares-sql/antares/commit/65d64bb1af91b184cb68e64478e1e7208c5de62b))
* **DuckDB:** create a table from a data file ([848b189](https://github.com/antares-sql/antares/commit/848b189730aaa528590a2ec38cdbcc4bf42f6b93))
* **DuckDB:** data summary of tables and query results ([b8dfbc3](https://github.com/antares-sql/antares/commit/b8dfbc37ac6cfe1437858d3404d1491ca87a77ce))
* **DuckDB:** export tables and query results to Parquet ([bd35d1b](https://github.com/antares-sql/antares/commit/bd35d1bdd178a5caa061924c4590ad32fa3f8015))
* **DuckDB:** macros and sequences in the database explorer ([2ef500e](https://github.com/antares-sql/antares/commit/2ef500e5440c86e4554613f91ae48ba605a8de6d))
* **DuckDB:** manage the extensions loaded by a connection ([67a3c49](https://github.com/antares-sql/antares/commit/67a3c49a2ab7603e61165e3747b383544604bce7))
* **DuckDB:** plan of a query, with the real timings ([6a30e63](https://github.com/antares-sql/antares/commit/6a30e63eb91b850b85d327782fe9f3b28d17fbd0))
* **DuckDB:** preview support of DuckDB databases ([434a805](https://github.com/antares-sql/antares/commit/434a805c170f386034b3bda3eb86ebd04b6e7d9a))
* **DuckDB:** query attached databases together with the connected one ([9272ca2](https://github.com/antares-sql/antares/commit/9272ca28f660a372f983c879027932a01a060f42))
* **DuckDB:** query data files in place, new database files and in-memory databases ([be085c9](https://github.com/antares-sql/antares/commit/be085c9e4faf5a06fc40d37464ad192589188c83))
* **Firebird SQL:** plan of a query ([4908f04](https://github.com/antares-sql/antares/commit/4908f042fe76186002e790654096419b0bc5a78b))
* **PostgreSQL:** errors of the user-defined types on their fields ([9a562b1](https://github.com/antares-sql/antares/commit/9a562b1afc3c87cd251edf76899d784e094a0afd))
* **PostgreSQL:** form of the user-defined types like the table editor ([88ee688](https://github.com/antares-sql/antares/commit/88ee688d803c619f8a5a5137dc3ce85bdb7a9edc))
* **PostgreSQL:** length and scale of the base type in new domains ([30487ac](https://github.com/antares-sql/antares/commit/30487acf162eb2ba6283420d768641cba7a8c329))
* **SQL Server:** plan of a query, with the real timings ([2283a6e](https://github.com/antares-sql/antares/commit/2283a6e4ab58c933c764dcac1d14fe182bf66349))
* **SQLite:** plan of a query (Explain query) ([fcb1b4d](https://github.com/antares-sql/antares/commit/fcb1b4dffcf6d1991824a8cbf454afd0e363c2a9))
* **SQLite:** show the DDL of tables ([d6b5838](https://github.com/antares-sql/antares/commit/d6b58380d8bc64dad9ffad748f1756010ed9e345)), closes [#1091](https://github.com/antares-sql/antares/issues/1091)
* **translation:** complete Brazilian Portuguese translation ([243333a](https://github.com/antares-sql/antares/commit/243333a2420fc4ec334cc9de38e18ba8903aba29))
* **translation:** complete Italian translation ([0646309](https://github.com/antares-sql/antares/commit/06463097ec09e13d924ecad693ded2ebadf7445a))
* **translation:** complete Spanish translation ([8e8b025](https://github.com/antares-sql/antares/commit/8e8b0254417ef539de7c5de0cbe7b3a1b9d11056))
* **translation:** translated percentage next to each language in the settings ([3dd80c7](https://github.com/antares-sql/antares/commit/3dd80c7e35894cff54270871932cacd99edc521d))
* **translation:** update Spanish translation ([e2e40d3](https://github.com/antares-sql/antares/commit/e2e40d3754adc2876b1d2792d8d942505777faa9)), closes [#1090](https://github.com/antares-sql/antares/issues/1090)
* **UI:** actions that would break a running task are disabled with the reason ([78e2c50](https://github.com/antares-sql/antares/commit/78e2c50bea4057e6cbda517008f48adfd680a94f))
* **UI:** ask an optional name when saving a query ([15e55c1](https://github.com/antares-sql/antares/commit/15e55c1aa35d9ed3d556a0c4b6bac5c0c4ef30c8))
* **UI:** ask the AI agent about the plan of a query ([d926f37](https://github.com/antares-sql/antares/commit/d926f37053fc569fcc2518136ea95c6de590d2b0))
* **UI:** build chart options from query results ([c679adf](https://github.com/antares-sql/antares/commit/c679adf99e6389dcaf271309a6d05727773e5e1f))
* **UI:** button to discard the unsaved changes of a connection ([d5ae919](https://github.com/antares-sql/antares/commit/d5ae91980d00a2c280cd9e9b537f0049d5714129))
* **UI:** chart fill patterns as a setting, off by default ([01f6afe](https://github.com/antares-sql/antares/commit/01f6afed6411f893eca9c6b32d914d70c6014905))
* **UI:** chart image in the results bar Copy and Export menus ([cbe8318](https://github.com/antares-sql/antares/commit/cbe831868e3d70513da563502a00c5f5ebff9d8d))
* **UI:** chart series color tokens in themes ([3c29c12](https://github.com/antares-sql/antares/commit/3c29c12b57367b448cfca68db3442ca7f15a62df))
* **UI:** chart types the result doesn't suit shown disabled, with the reason ([0c64e01](https://github.com/antares-sql/antares/commit/0c64e01f7f60204e24e3fc934349adf5673aa44b))
* **UI:** chart view for query results ([47d7e65](https://github.com/antares-sql/antares/commit/47d7e65a11507c22d09b4c7e55725d75b445217e))
* **UI:** clearer dialogs for attached databases, data summary and tables from files ([68a1897](https://github.com/antares-sql/antares/commit/68a18976c373d0cea2372e782382737cba9ded46))
* **UI:** clearer names for the SQL, rows and app data imports and exports ([ad3a14d](https://github.com/antares-sql/antares/commit/ad3a14d70384f05f67e1f60b46d7341a6a8fe37b))
* **UI:** closing Antares or disconnecting asks before stopping running tasks ([3ff9ae1](https://github.com/antares-sql/antares/commit/3ff9ae116f11562320ca8aabbd602afcdbc395ae))
* **UI:** export and import notes, saved queries, open tabs, settings and theme ([aa4e762](https://github.com/antares-sql/antares/commit/aa4e76201c90c0058c7fcda67af7613a77ab300e))
* **UI:** export the rows of a table to file from the explorer ([7c4883e](https://github.com/antares-sql/antares/commit/7c4883e7d02f0b2c678af5962e017472701c575c))
* **UI:** fill the insert rows modal with fake data in one click ([3f54ef7](https://github.com/antares-sql/antares/commit/3f54ef7d38666a14552eb044f73b4e8edfa4a719))
* **UI:** hide the tab number on file tabs and show the full file name on hover ([4df4e52](https://github.com/antares-sql/antares/commit/4df4e521ebfe8de223a262c47578cbc1a2e46ded))
* **UI:** import the rows of a file from "Insert rows" and from the table menu ([c431db6](https://github.com/antares-sql/antares/commit/c431db6eb7248d41bd15c742853e7c79aed6503b))
* **UI:** list of the open tabs at the start of the tab bar ([13ce029](https://github.com/antares-sql/antares/commit/13ce029209115faf6548dc23fe61958a384c4728))
* **UI:** logic of the column default editor with quoting of custom values ([64135d4](https://github.com/antares-sql/antares/commit/64135d492127f6df1528df7dc263d01934bab7de))
* **UI:** minimize export and import dialogs, tasks list in the side bar ([d6bbc7a](https://github.com/antares-sql/antares/commit/d6bbc7abcc7b89b6bd10a1e1530d9895d1f1602f))
* **UI:** move fields up and down from the context menu of the table editor ([df29cf8](https://github.com/antares-sql/antares/commit/df29cf8b2c54b7901301b748cfbc7ece9a0e0d0e))
* **UI:** multiple choice of the available values for SET fields ([252d692](https://github.com/antares-sql/antares/commit/252d692fdf9a26e494aec89fc00260b958506af1))
* **UI:** multiple selection in BaseSelect, used for the chart Y axis ([32090d0](https://github.com/antares-sql/antares/commit/32090d0bc84884eef7747d14a309bef8223d94ba))
* **UI:** new tab button always visible in the tab bar ([c88c52e](https://github.com/antares-sql/antares/commit/c88c52e90ba91f350089f6755dd535ab5690e081))
* **UI:** no tab number on the tabs named by the AI agent ([47b01d4](https://github.com/antares-sql/antares/commit/47b01d4a748f922c45380ecd351e625d368f5f91))
* **UI:** option to align numbers in the results grids, right by default, closes [#1088](https://github.com/antares-sql/antares/issues/1088) ([108f3bd](https://github.com/antares-sql/antares/commit/108f3bdb19978f329f3a07f93f9a30d85e43b250))
* **UI:** option to show the query toolbar above the editor, closes [#1089](https://github.com/antares-sql/antares/issues/1089) ([571755d](https://github.com/antares-sql/antares/commit/571755d29a6ec908d53d14afeeeae4fbecd0dfd1))
* **UI:** own icon for background tasks, a list of progress bars ([702098c](https://github.com/antares-sql/antares/commit/702098ce486824464aee53582177a6497745a91a))
* **UI:** plan compared with the previous one, indexes from a full scan ([3a39dd9](https://github.com/antares-sql/antares/commit/3a39dd99dc912d5357e8ef02ee875e999b83cee1))
* **UI:** plan of a query as a tree, with the costliest steps and real timings ([188a804](https://github.com/antares-sql/antares/commit/188a804fe493fb4a394474a8459669ab9515bb1e))
* **UI:** preview generated rows before inserting them ([9049d65](https://github.com/antares-sql/antares/commit/9049d65ef6a80292f5efdea08f22d5db0c613a48))
* **UI:** progressive numbers in the names of the new fields of a table ([067ca3e](https://github.com/antares-sql/antares/commit/067ca3ef7dfd4f5ad0e8bf85d47dbff200cedbb6))
* **UI:** query toolbar above the editor by default ([b3fa7e7](https://github.com/antares-sql/antares/commit/b3fa7e7f8eda08b5757156483db3d200e5a40f37))
* **UI:** recently closed tabs in the tabs menu ([32d41e8](https://github.com/antares-sql/antares/commit/32d41e8d2bc60b1c03bea71277d2b94ff73cebe7))
* **UI:** redesign the insert rows modal with one origin per column ([737d41c](https://github.com/antares-sql/antares/commit/737d41c5299e46fa16d42f5574d7b1a0dcab9669))
* **UI:** redesigned column default modal with side list and SQL preview ([f0313ec](https://github.com/antares-sql/antares/commit/f0313ec73865c8c5d9fc3753811a7babb8fd9b3e))
* **UI:** reposition query toolbar above the editor for improved accessibility ([4a7b1b0](https://github.com/antares-sql/antares/commit/4a7b1b01a67c6599392c36c8e7ebd0ee625ebcfd))
* **UI:** restyle the connection appearance modal and add more icons ([a871cf5](https://github.com/antares-sql/antares/commit/a871cf5f6ec030e025064bc4602249d229a27a23))
* **UI:** saved queries keep their chart ([6c55c4c](https://github.com/antares-sql/antares/commit/6c55c4cdcbbeaa755c5b0a8ef5f2b0b416de40a8))
* **UI:** separate export and import from the deletions in the data settings ([ac62ad9](https://github.com/antares-sql/antares/commit/ac62ad91ce4652b11b0252d4c14c0ea5e487e904))
* **UI:** shortcut to reopen the last closed tab ([4a53cbd](https://github.com/antares-sql/antares/commit/4a53cbdd55d29850fa85845b149a6b94b6f10c4a))
* **UI:** show the full connection name in the expanded sidebar ([a416ad6](https://github.com/antares-sql/antares/commit/a416ad6b64b838bfe52429c5a50a7f110a60a67f))
* **UI:** smarter file and saved queries actions in the query toolbar ([666ef54](https://github.com/antares-sql/antares/commit/666ef54d0299dcbc9f7e39a464d519d85dbe1b7a))
* **UI:** stacked, horizontal and area charts, zoom on long axes ([8b7b7e4](https://github.com/antares-sql/antares/commit/8b7b7e435a7cefc3975b2c7aa87d7d7bd85d8e7d))
* **UI:** store the chart in .sql files as a trailing comment ([ea8556f](https://github.com/antares-sql/antares/commit/ea8556f5ea48066fe13400f01855026df0b73393))
* **UI:** table from file on every engine, with the types of its columns translated and editable ([9720ece](https://github.com/antares-sql/antares/commit/9720ece2d6b4d2ec65595cf93ad7795e81ea6c0b))
* **UI:** tabs shrink to fit before the tab bar scrolls ([909e7bf](https://github.com/antares-sql/antares/commit/909e7bf9fa38c88f781192b2808c54cb7ba83da6))
* **UI:** tools menu in the explorer header ([6f8b7de](https://github.com/antares-sql/antares/commit/6f8b7deeee611574a3a3e99704b7beac45c7c364))


### Bug Fixes

* **core:** bytes of a file imported into BINARY columns as bytes ([ea2fb06](https://github.com/antares-sql/antares/commit/ea2fb06d8fa38cfc277078ef7b1f681ac10498d4))
* **core:** bytes of a Parquet file imported as bytes ([6cfa644](https://github.com/antares-sql/antares/commit/6cfa644a208bf983ec5562a60a18e0ece1d7f978))
* **core:** cancelling an export with manual commit keeps the changes of the tab ([dce8fc3](https://github.com/antares-sql/antares/commit/dce8fc36d13784bb4ab55270799e61812473b754))
* **core:** clean up saved tabs, history and AI chats of a deleted connection ([f8df3ef](https://github.com/antares-sql/antares/commit/f8df3ef3e3cf5574c2ec2e00a8d11656c1285e3a))
* **core:** close a connection deleted while it was connecting ([cd9e146](https://github.com/antares-sql/antares/commit/cd9e14637ac5dd0ff3c125d6c8019555e6590b3a))
* **core:** close the connection when deleting a connected workspace and persist recent connections ([3f62783](https://github.com/antares-sql/antares/commit/3f62783289458e0e6f305e810259db77cc4529e8))
* **core:** empty cells of a CSV imported as empty text when asked ([bbe8276](https://github.com/antares-sql/antares/commit/bbe827657a37ceacb936623745e3f4a74bac7986))
* **core:** errors and attached databases kept from the AI agent in plans ([43b91a8](https://github.com/antares-sql/antares/commit/43b91a8c794a4983f8704cd06f33cdc0b37953cf))
* **core:** EXPLAIN ANALYZE classified as the statement it runs ([e531d5e](https://github.com/antares-sql/antares/commit/e531d5e03781aab7be52faf20b5202a229837488))
* **core:** Firebird identities and DuckDB sequences moved past imported ids ([89b8486](https://github.com/antares-sql/antares/commit/89b84869f98d79ed2753ddaa54301da134616d83))
* **core:** no plan for the AI agent of a hidden table named by an alias ([1c75b50](https://github.com/antares-sql/antares/commit/1c75b503c28b76c39f784eff3d7133393280e846))
* **core:** report the exit of an AI agent instead of a protocol error ([5f8fb20](https://github.com/antares-sql/antares/commit/5f8fb202458f18c220eddd8ff1f75aee8097af1a))
* **core:** safer jump hosts and ProxyCommand of ~/.ssh/config ([ee33a20](https://github.com/antares-sql/antares/commit/ee33a208c635c1283e2be5c806f3c519a398b665))
* **core:** values of a CSV imported as the preview shows them ([bed5207](https://github.com/antares-sql/antares/commit/bed5207048f45c44d4133a741ee306c11b5ba7c1))
* **deps:** bump marked to 18.4 and migrate renderers ([aa3b4f0](https://github.com/antares-sql/antares/commit/aa3b4f04f1ec1c992060587f5f5aaf7c3bca565b))
* **deps:** bump mysql2 past GHSA-3f6p-5ww8-9rcr ([b255db8](https://github.com/antares-sql/antares/commit/b255db821e8d379dde1d271ecde3fb44c37c8e7b))
* **deps:** bump sql-formatter to 15.10 and keep case of function names without parentheses ([767c924](https://github.com/antares-sql/antares/commit/767c924e88edcccdece07ab14a081cca8e29c0eb))
* **deps:** update vulnerable dependencies (cross-spawn, mysql2 and transitive) ([d3b5750](https://github.com/antares-sql/antares/commit/d3b5750b1bd0fef9d7281711f15d84a591545208))
* **DuckDB:** collation of the columns lost in dumps and when a table is rebuilt ([49d3d90](https://github.com/antares-sql/antares/commit/49d3d909396952c7315f984f396f5927fbfe0868))
* **DuckDB:** crash when PostgreSQL and MySQL servers are attached together ([86f4196](https://github.com/antares-sql/antares/commit/86f41967e7fc1d9e572762ba5a2d76788cf963f8))
* **DuckDB:** decimals in lists, structs and maps rounded or refused when importing a dump ([8c4ce29](https://github.com/antares-sql/antares/commit/8c4ce29bb429bb0bb862d97f073863d7d95e3724))
* **DuckDB:** import and structure changes of tables with foreign keys to themselves ([fb7e0e9](https://github.com/antares-sql/antares/commit/fb7e0e95a35c381840695cbd3c40ed83fd809692))
* **DuckDB:** no error after cancelling a SQL import ([e695324](https://github.com/antares-sql/antares/commit/e695324b440a9f78856ccb767cb1807b5a628dc3))
* **DuckDB:** no plan for the AI agent of a query that reads files or URLs ([3533164](https://github.com/antares-sql/antares/commit/3533164aefe72921cdd73a81724a9611b10ce388))
* **DuckDB:** parquet export could change data or lose uncommitted changes ([f5af624](https://github.com/antares-sql/antares/commit/f5af624c9b3ba77d9e1e0f97cc0b922e2cf69390))
* **Firebird SQL:** escape object names in introspection and DDL queries ([dcbb229](https://github.com/antares-sql/antares/commit/dcbb229601d0c791e6a8edf3ac46755574e1a780))
* **Firebird SQL:** generators of BEFORE INSERT triggers moved past the imported ids ([fe8fc1e](https://github.com/antares-sql/antares/commit/fe8fc1e435822f7dab669cb570fd37f2318c5498))
* **Firebird SQL:** rows of a file imported in blocks of EXECUTE BLOCK ([38a81c6](https://github.com/antares-sql/antares/commit/38a81c68460aed02facb520196f7034b82888801))
* **Linux:** declare ALSA dependency in the deb package ([6f7fe15](https://github.com/antares-sql/antares/commit/6f7fe158e0a79d6975cbc5de6c9f1cea94eac549))
* **MySQL:** escape object names and comments in introspection and DDL queries ([b4b5a96](https://github.com/antares-sql/antares/commit/b4b5a96957b9937f1449d7e79b625fffe7992f2d))
* **MySQL:** import into a table without transactions keeps no duplicates ([9f44fce](https://github.com/antares-sql/antares/commit/9f44fceaf9c669710bfcd4e4a67387bed2449742))
* **PostgreSQL:** escape object names and comments in introspection and DDL queries ([59eb30d](https://github.com/antares-sql/antares/commit/59eb30db242e174df66ca14faf6ea53bebdd8f12))
* **PostgreSQL:** sequences moved past the ids imported from a file ([93605d7](https://github.com/antares-sql/antares/commit/93605d7e7c54cc4c2d2f0ab648b3d5fc6f57a7b7))
* **SQLite:** escape object names in introspection and DDL queries ([79449ed](https://github.com/antares-sql/antares/commit/79449ed07a4d4082a4007f5b0455e1ba5774cc56))
* **SQLite:** foreign keys not recognized in table data and in the insert rows modal ([0222e2e](https://github.com/antares-sql/antares/commit/0222e2e5f4dc5d202aad55cd390816e3aaf541f1))
* **SQLite:** list of the existing values of a foreign key failed with an error ([1b0abe9](https://github.com/antares-sql/antares/commit/1b0abe9f09370e555c550e85f4b19d575f88a695))
* **SQLite:** rename of tables referenced by foreign keys ([aadfb94](https://github.com/antares-sql/antares/commit/aadfb94b33ac49208785d0905e253a8b74a8baf7))
* **SQLite:** structure changes of tables referenced by foreign keys ([4d6cef3](https://github.com/antares-sql/antares/commit/4d6cef347158a03b470fd508b057378a1dd9e319))
* **translation:** spelling of Exécuter and Exécution in French ([0fe7ac4](https://github.com/antares-sql/antares/commit/0fe7ac4b97fb807cf4014fa676e6d2eabd48deb9))
* **UI:** active tab out of sight when the tab bar gets narrower ([46d7ca8](https://github.com/antares-sql/antares/commit/46d7ca8d518da679434d5c70aa58499722afa740))
* **UI:** add support for Flatpak agent error handling and localization ([cfd1af9](https://github.com/antares-sql/antares/commit/cfd1af9901ce820085a7fc213683c1d197e09c59))
* **UI:** automatic columns are not matched to the columns of an imported file ([d0e6a80](https://github.com/antares-sql/antares/commit/d0e6a80d5110ef177bc1a2fc0afd6e518082704d))
* **UI:** buttons keep a focus halo after a click ([e4720a4](https://github.com/antares-sql/antares/commit/e4720a4de5f8af020183392f10b14c8ab41afa71))
* **UI:** buttons of the notes header as tall as the connection select ([f333336](https://github.com/antares-sql/antares/commit/f33333664c9de201924b910eeca3e0ca8a100ec1))
* **UI:** case and vertical alignment of the tools menu items ([35c6142](https://github.com/antares-sql/antares/commit/35c6142924f960ba6f6b2c421c012ffc4818832d))
* **UI:** chart columns named as the grid headers, not the driver's row keys ([6a25637](https://github.com/antares-sql/antares/commit/6a25637ca713c048800e81f6b027723a38715766))
* **UI:** chart review fixes ([ad1f3e3](https://github.com/antares-sql/antares/commit/ad1f3e3806c2b18a20fbafa8844b00882a2bed36))
* **UI:** chart time axis empty with timestamps the drivers give as text ([742e9f4](https://github.com/antares-sql/antares/commit/742e9f467a519f68f16859a2f61211e96287516c))
* **UI:** chart tooltip in the theme colors, dates and numbers formatted for the locale ([ef73ad6](https://github.com/antares-sql/antares/commit/ef73ad60f3e582cf1638dd0b88b7b8de25823051))
* **UI:** chart type icons and Y axis text cut inside its field ([4286efa](https://github.com/antares-sql/antares/commit/4286efabf771f8beb09d6f47fe4dcaa4459ac6f8))
* **UI:** chart view kept after a run, with a chart proposed for the new result ([7a650c5](https://github.com/antares-sql/antares/commit/7a650c5142db20548a675a66781e4ce2466238e2))
* **UI:** checkboxes out of their cells in the table structure ([5463f90](https://github.com/antares-sql/antares/commit/5463f90fb4c0a1b7d5bb63db1915ad3d12c1be85))
* **UI:** disabled switches could be toggled, app select for the hosts of ~/.ssh/config ([facffa6](https://github.com/antares-sql/antares/commit/facffa669ef75510223163e546c4c494801bd08f))
* **UI:** error in the empty workspace when another connection is selected ([8cd81b7](https://github.com/antares-sql/antares/commit/8cd81b77ac6503cff3e1b34f5350ea94fa9b08ce))
* **UI:** every chart category label shown, slanted when many or long ([0d9d8ad](https://github.com/antares-sql/antares/commit/0d9d8adce3beac79acfb1ed460091b74ee1bf223))
* **UI:** format and clear buttons of the query editor over the open menus ([522f665](https://github.com/antares-sql/antares/commit/522f6655c3e6f88fd8a1a3d6a4379230bb93467d))
* **UI:** grid/chart toggle and Y axis picker styles ([f00e188](https://github.com/antares-sql/antares/commit/f00e18883ccb63a98aad53deef76bff0af7e8943))
* **UI:** hover of tables and elements ends where the one of schemas and folders does ([9af4d84](https://github.com/antares-sql/antares/commit/9af4d8497b6a15d2d68bd0113534c699dc7f4747))
* **UI:** inline cell editor as tall as the cell, its text on the same line as the cell text ([ce1a3dc](https://github.com/antares-sql/antares/commit/ce1a3dcf725a6e04912291f094b81678ffca9638))
* **UI:** keep the insert rows preview header still on hover ([fb72bc8](https://github.com/antares-sql/antares/commit/fb72bc890974064d24e6597b34882e30c0f5f638))
* **UI:** keep unchanged column defaults and escape backslashes on MySQL ([7b0ea33](https://github.com/antares-sql/antares/commit/7b0ea33610b5bbd76134181fbc4ec9d4b1c7839d))
* **UI:** key icons of the results header aligned with the column names ([535c91d](https://github.com/antares-sql/antares/commit/535c91d8f435f8fa2418519c3519a4de53987eb6))
* **UI:** labels of the CSV export options cut in several languages ([b24ce03](https://github.com/antares-sql/antares/commit/b24ce036a3b2f694f4f1c6a0ac633d3a8746dea6))
* **UI:** list of the schema select under the format and clear buttons of the query editor ([35134ad](https://github.com/antares-sql/antares/commit/35134addca555fd1237500345203255a6a4b9d63))
* **UI:** minimized dialogs land on the tasks icon, whatever the window size ([2b21b60](https://github.com/antares-sql/antares/commit/2b21b609d78081ac140692dce1b3b567c7f732e2))
* **UI:** name of a connection moving over its icon while dragged ([b411519](https://github.com/antares-sql/antares/commit/b4115194838d13ef0ac709e7080483efc38968fb))
* **UI:** names cut too early in a narrow database explorer ([6ea85ee](https://github.com/antares-sql/antares/commit/6ea85eea127e6432bcb8b1585edca58567a25abb))
* **UI:** narrowed column titles cut with an ellipsis, column name in the header tooltip ([1125072](https://github.com/antares-sql/antares/commit/1125072109f3c229f76e63982d53bc5432e9e956))
* **UI:** narrowed numeric column titles no longer spill over the previous column ([bc89c33](https://github.com/antares-sql/antares/commit/bc89c33bb21c472fdcb03c8abf734b182c7fc44e))
* **UI:** Parquet named as the other formats in the Export menu ([a25642e](https://github.com/antares-sql/antares/commit/a25642e5678648e51e435e65a83fd853053aa193))
* **UI:** plan of a query scrolls when the results area is short ([4b753e1](https://github.com/antares-sql/antares/commit/4b753e135f489c63145157980d3604fc77b8f9e6))
* **UI:** proposed chart draws one measure, id columns as categories ([123678c](https://github.com/antares-sql/antares/commit/123678c0d768ca87e5dd8aa92101761c26f3bcc6))
* **UI:** remove the text shadow of the highlighted option in selects ([cc7257b](https://github.com/antares-sql/antares/commit/cc7257ba3b85892b4b156576cdbeedd8c6c64cdd))
* **UI:** right-aligned numbers moving aside when edited in the results grid ([1463744](https://github.com/antares-sql/antares/commit/14637445e0c2132b7a3a9a1328101bbd6ac50d2f))
* **UI:** Run and its menu joined in one block, with no gap between them ([bbd8029](https://github.com/antares-sql/antares/commit/bbd80292ff3fe854e0168648915de4f255a65c6f))
* **UI:** same space above and below the buttons of the query toolbar at the top ([7fbc88f](https://github.com/antares-sql/antares/commit/7fbc88fc7ca4626e2dea0777fb2fce3c0a60bcb9))
* **UI:** save as note stays disabled after saving the query to a file ([1ce6443](https://github.com/antares-sql/antares/commit/1ce6443a6ffcbbe899bcf2657f0b3dd258bcfd8b))
* **UI:** scroll tabs in split groups and overlay the tab bar scrollbar ([0e56d11](https://github.com/antares-sql/antares/commit/0e56d1196106ee8d982ef7a199b300724daa18b5))
* **UI:** scroll the query tab to reach the chart in a short window ([47588c1](https://github.com/antares-sql/antares/commit/47588c179c4c8f87bc97a16a5087d5b8eeb92730))
* **UI:** select inside a label closes after choosing an option ([84c28bd](https://github.com/antares-sql/antares/commit/84c28bda18dce6b668be17fc3b8bbbaa5fed0213))
* **UI:** selected connection at the very edge of the sidebar at startup ([3b5935c](https://github.com/antares-sql/antares/commit/3b5935cebe95fe1a57bbf3465617cfe1ec917749))
* **UI:** show the whole focus ring of the query name field ([e47020d](https://github.com/antares-sql/antares/commit/e47020ddc086f54319cc95164ac72152e7c47ec3))
* **UI:** sidebar icons not centered because of the selection mark ([51be337](https://github.com/antares-sql/antares/commit/51be337dbff7a853af32210bc8a9da7d01ea63f1))
* **UI:** SQLite UNSIGNED BIG INT columns right-aligned, numeric type check cached ([adf7168](https://github.com/antares-sql/antares/commit/adf71685d41780dc66fa0e6a273a0b3c3b1f8542))
* **UI:** suggest current date defaults that each server and column type accepts ([0e8f526](https://github.com/antares-sql/antares/commit/0e8f5265196371a029f915c223e9cdf2b9e4a39a))
* **UI:** switches and checkboxes not showing their new state when toggled with Space ([1028c0e](https://github.com/antares-sql/antares/commit/1028c0ec321861d508af20e615f01e36d67afb5c))
* **UI:** task hourglass centered on the explorer names, number badge in the proportions of its glyph ([9f75b91](https://github.com/antares-sql/antares/commit/9f75b914b9b30d99a1a5472a94b150e4f8cf41cb))
* **UI:** text moving up by 1px when editing a cell of the table structure ([cb2a168](https://github.com/antares-sql/antares/commit/cb2a168c6de10d00e0c15af60a29e6af9125f321))
* **UI:** text moving when a cell is edited with a select ([62ce11c](https://github.com/antares-sql/antares/commit/62ce11c32375879853c56eb4ac33e6eb3c2ae59b))
* **UI:** text of the edited cells moving by 1px at some text sizes and display scales ([a1055b7](https://github.com/antares-sql/antares/commit/a1055b75730415968edd37c9b9d92283e583bc41))
* **UI:** uneven space at the sides of the connection form buttons ([64209e4](https://github.com/antares-sql/antares/commit/64209e4287fa5a2d41d2098e7775affac59eb4f2))
* **UI:** vertical centering of the items in the column default dialog ([267f813](https://github.com/antares-sql/antares/commit/267f81384daabfb6a77fea5643ede3cfeef32da2))
* **UI:** warning icon of the export dialog centered on the first line of its text ([4a6b57f](https://github.com/antares-sql/antares/commit/4a6b57fa3bc671bc40c17e4750bf3120625aeda4))
* **Windows:** folder of an exported file opened in front of the app ([314c900](https://github.com/antares-sql/antares/commit/314c900ac82206da82c2db7f7ad40a125aff93fb))

## [1.0.0](https://github.com/antares-sql/antares/compare/v0.7.36-beta.7...v1.0.0) (2026-12-14)


### Features

* **UI:** about logo extra ([bdf2946](https://github.com/antares-sql/antares/commit/bdf2946089a4953f255311e7c7e5f0fe7e39a43d))
* **UI:** bundle Source Code Pro as the code font ([ef33391](https://github.com/antares-sql/antares/commit/ef333917b385bc4b08b0df5eac490e97f327bf66))
* **UI:** bundle Source Sans 3 as the interface font ([53f3efa](https://github.com/antares-sql/antares/commit/53f3efa1d517dc80952a50771157aa823d91aa9e))
* **UI:** code editor font setting (default, system or an installed monospace font) ([4ce4ffc](https://github.com/antares-sql/antares/commit/4ce4ffc84b42c93a42421537918c5e9baecb369f))
* **UI:** interface font setting (default, system or an installed font) ([5dfdcd2](https://github.com/antares-sql/antares/commit/5dfdcd22cacb9cb0afbebe9de806945aa538b2e8))


### Bug Fixes

* **SQL Server:** decimal and money values keep the digits of their scale in results ([f96bdf4](https://github.com/antares-sql/antares/commit/f96bdf4c58bee6b23c3fcd14d770c557b070ca56))
* **UI:** adjust box-shadow for connection accent in SettingBar ([7ac3d12](https://github.com/antares-sql/antares/commit/7ac3d121667f4e396046599c3b690d5612894da4))
* **UI:** align schema header and table key icons with their rows ([90a553b](https://github.com/antares-sql/antares/commit/90a553b3cab2841fd2dc04e02739a9a089cd7c4b))
* **UI:** center the interface text on the icons beside it ([a75de19](https://github.com/antares-sql/antares/commit/a75de1936d990e3488780ec0699fcd6fbf068bf4))
* **UI:** restart session button of AI chat errors resends the unanswered message ([4e18395](https://github.com/antares-sql/antares/commit/4e1839563678d0f0e8e1c74a959bff382b2489b7))
* **UI:** right click outside an open context menu opens the menu of the clicked element ([6e22dc0](https://github.com/antares-sql/antares/commit/6e22dc0b58e64892a9db37ed1309efc3934ab271))
* **UI:** vertically center query and data tab icons ([f48517b](https://github.com/antares-sql/antares/commit/f48517b16271d1a6e16d11bbfb4c4cf1242cbd18))

### [0.7.36-beta.7](https://github.com/antares-sql/antares/compare/v0.7.36-beta.6...v0.7.36-beta.7) (2026-12-13)


### Features

* **core:** failed statement and partial results of a script in its error ([05869b6](https://github.com/antares-sql/antares/commit/05869b60294e7bfe2f75eba09ff9cfafa4b32573))
* **core:** verify the host key of SSH tunnel servers ([4f21282](https://github.com/antares-sql/antares/commit/4f21282279477d5c8339b3478e3c9af82400df5d))
* **scrollbars:** implement custom scrollbars that fade in and out based on activity ([4b8aa52](https://github.com/antares-sql/antares/commit/4b8aa52a412559cce440daf5392b9c579b893f73))
* **UI:** address and read-only lock under the connection names in the expanded left bar ([fa63772](https://github.com/antares-sql/antares/commit/fa637724158fa6bbd974aaa874fba245a2abb159))
* **UI:** app styled cut/copy/paste menu for fields instead of the system one ([c597fec](https://github.com/antares-sql/antares/commit/c597fec7d6211013fdc01dc35ad60952d4af8080))
* **UI:** app styled query editor menu with run selected query and run query at cursor entries ([45d7b07](https://github.com/antares-sql/antares/commit/45d7b073b93f8863604ba2159f379098ac72767f))
* **UI:** ask to trust SSH host keys in a localized dialog ([8d49216](https://github.com/antares-sql/antares/commit/8d49216ffb0f656209b6e18ef9c55ad06f3ee0b0))
* **UI:** autocomplete columns of subquery aliases and CTEs in the query editor ([f2f0487](https://github.com/antares-sql/antares/commit/f2f0487875ea55306588e75dbf9bdf6c022d07e7))
* **UI:** autocomplete columns of table aliases in the query editor ([617f2aa](https://github.com/antares-sql/antares/commit/617f2aaf41f2eb42fe0f5d87218851e3f593add0))
* **UI:** autocomplete elements of other schemas after schema name in the query editor ([ee8c269](https://github.com/antares-sql/antares/commit/ee8c269831aefe8dd2b5db5e52661450903d0905))
* **UI:** autocomplete offers only the elements that fit the clause at the cursor ([153f051](https://github.com/antares-sql/antares/commit/153f051824d29b50188e29da572fd61590d7b6bd))
* **UI:** brand icons of ClickHouse, CockroachDB, TiDB, libSQL and YugabyteDB ([af3693f](https://github.com/antares-sql/antares/commit/af3693fefe9127c37c125b5d15d3fbc08a4f36bc))
* **UI:** button to show the full connection names in the left bar ([f6e4fb1](https://github.com/antares-sql/antares/commit/f6e4fb1c7eff67c6c633bbe101200c211e4c93c1))
* **UI:** clearer name and a hint for the copy shortcut format setting ([da59126](https://github.com/antares-sql/antares/commit/da59126f9169f0e8d57b98ae1c14d6099ecb069e))
* **UI:** close tab entry in the tab context menu ([ee4362a](https://github.com/antares-sql/antares/commit/ee4362a832ae3dcc2c386127e4a50c5469706f06))
* **UI:** default commit mode of new query tabs ([b1b0c7b](https://github.com/antares-sql/antares/commit/b1b0c7bfd4c72c55e646b1040a2589ca053b5a8a))
* **UI:** hover tab to show the connection names, open folders tinted with their color ([ec8caf4](https://github.com/antares-sql/antares/commit/ec8caf4bf36aeead7b1b18142702fd675ef41add))
* **UI:** indentation setting for the code editors and format query ([4b242ec](https://github.com/antares-sql/antares/commit/4b242ece38e90c9477d1121585431ba4de723a0a))
* **UI:** link the interface and code editor text sizes ([115b18d](https://github.com/antares-sql/antares/commit/115b18d97157be83b1cc9c33342593d21e16ff68))
* **UI:** localized confirmation before an export replaces a file ([b2f877f](https://github.com/antares-sql/antares/commit/b2f877f6814f11040e4984e8721859a36bae46a7))
* **UI:** option for the case of the keywords written by format query ([647ccfb](https://github.com/antares-sql/antares/commit/647ccfb68a84dc1134f5d7f0c148180f992ba02b))
* **UI:** optional row numbers in the results grid ([c60d130](https://github.com/antares-sql/antares/commit/c60d130f015aa6dd3bc97cac20a439c46fdb0d2a))
* **UI:** position of the error marked in the failed statement and selected in the editor ([27e281f](https://github.com/antares-sql/antares/commit/27e281f951e891eda459f7f18a8c253c98567e58))
* **UI:** query errors shown in the results panel instead of a toast ([a05ed15](https://github.com/antares-sql/antares/commit/a05ed15c6f138b87313283b10f8cda12c647c90b))
* **UI:** reduce motion setting, visual effects moved to the appearance settings ([83f2bbf](https://github.com/antares-sql/antares/commit/83f2bbffab10e7b0e4c4d15e46b1286a3c12db26))
* **UI:** separators and destructive actions in the error color in every context menu ([c1ea20a](https://github.com/antares-sql/antares/commit/c1ea20a42e7ef4fd7804aeb736dfc79e7614c4e6))
* **UI:** setting for the size of the query history, or to turn it off ([ac828ec](https://github.com/antares-sql/antares/commit/ac828ecda00bd8516d4908525cb91c2d6f54cdfe))
* **UI:** setting to close brackets and quotes automatically in the code editors ([068577c](https://github.com/antares-sql/antares/commit/068577c17604e74f0775f4adf826ada6237c54f0))
* **UI:** setting to keep error notifications until they are closed ([e9a97b4](https://github.com/antares-sql/antares/commit/e9a97b46ec4a3d622eeaa12330e6cc2fcb5d9bea))
* **UI:** setting to turn off the data type colors in the data grids ([a2d40b5](https://github.com/antares-sql/antares/commit/a2d40b5a3d74fecbcb73e38d2966922ac68c3b45))
* **UI:** settings sections in a side navigation, Themes renamed to Appearance ([680051c](https://github.com/antares-sql/antares/commit/680051cca318fcdcef684f3589e28189f97f12da))
* **UI:** side list modals with the look of the settings navigation ([3998410](https://github.com/antares-sql/antares/commit/3998410cbb630b59e15f54a94a1546f7bc920fe3))
* **UI:** statement that stopped a script, partial results and show in editor in the query error ([2da7ab6](https://github.com/antares-sql/antares/commit/2da7ab6c9d46213cc0b8dd8ae3e4f826d5be43cd))
* **UI:** table context menu grouped, with open data, copy DDL and destructive actions set apart ([ead749e](https://github.com/antares-sql/antares/commit/ead749e2a8b1afc8dc28bf5e210d580f8d1823e1))
* **UI:** tables hidden from the AI agent marked in the database explorer ([dced1ed](https://github.com/antares-sql/antares/commit/dced1edcdc4cbb4597ca4b1a19cbb83c2f5bc32b))
* **UI:** workspace tools, explorer actions and new elements in the command palette ([841a99f](https://github.com/antares-sql/antares/commit/841a99f0886a6bb3a3bb3d12ae8476b9f20a4de9))
* **Windows:** let users choose the installation folder in the NSIS installer ([96605ed](https://github.com/antares-sql/antares/commit/96605eddb11931d95b5aa9f7a634625ec90079fb))


### Bug Fixes

* **core:** close clients left open by failed connections ([4ff4256](https://github.com/antares-sql/antares/commit/4ff4256223e804da27e1901475c92bf0197c4de0))
* **core:** crash of main reporting an uncaught error without a window ([4874a8a](https://github.com/antares-sql/antares/commit/4874a8aa1c53db663647c36380c1f39a019bc39a))
* **core:** deny new windows before they are created ([a92c31f](https://github.com/antares-sql/antares/commit/a92c31fdce6e98fb245fc6817e7fadad74333d3c))
* **core:** export and import never answering when the connection config fails ([06c60ac](https://github.com/antares-sql/antares/commit/06c60ac3e5b75bf67f91d37957d9586bebbae6d0))
* **core:** export cancelled by the user reported as an error ([fecc08d](https://github.com/antares-sql/antares/commit/fecc08d04b7bc9449527270402e36a98c33c8b3c))
* **core:** import aborted by the user reported as an error ([8bbab80](https://github.com/antares-sql/antares/commit/8bbab808aca4932ca44822eb8894154dc395a4d5))
* **core:** unhandled error after an SSH tunnel fails to open ([bdfeb5a](https://github.com/antares-sql/antares/commit/bdfeb5a7cf73c8afbb0a15544111d1ebd7f6c0da))
* **core:** wrong envelope when an export does not replace an existing file ([3563119](https://github.com/antares-sql/antares/commit/356311974199ab023fbcf2b8db31e7316c7eac7d))
* **Linux:** keep the AI agents' working folders out of the shared /tmp ([882722a](https://github.com/antares-sql/antares/commit/882722aebdc27518754349634af86a87da43eb8c))
* **SQLite:** foreign keys referencing the primary key implicitly have no reference field ([11c6e16](https://github.com/antares-sql/antares/commit/11c6e1683c86d082ac4cd31a99755229f9ff872e))
* **UI:** active tab hidden by the scroll of the tab bar ([1f41775](https://github.com/antares-sql/antares/commit/1f417751a52bd6bfcdb761552c83844ca3330dfa))
* **UI:** add scroll event handler to hide poppers in the setting bar ([460a663](https://github.com/antares-sql/antares/commit/460a66363034f50390dfaf6f66c749779a08394b))
* **UI:** autoscroll cursor when closing a tab with the middle button ([b2bb82d](https://github.com/antares-sql/antares/commit/b2bb82d6dd179da091afe3fd33672e9f1605aa7c))
* **UI:** changelog showing an error after the sanitizing ([92225b8](https://github.com/antares-sql/antares/commit/92225b8d24928086cb93bebcdddf4f552a220115))
* **UI:** columns of the tables in the query missing from the autocomplete ([6ff6da8](https://github.com/antares-sql/antares/commit/6ff6da8ca861ebb2082559fa44a3d8eac74104db))
* **UI:** connecting badge and image preview still animated with reduced motion ([473823d](https://github.com/antares-sql/antares/commit/473823d6c8a675913bc80293fe58ddde204d2cd4))
* **UI:** dropdown menus and dialogs still slide in with reduced motion ([e785e2d](https://github.com/antares-sql/antares/commit/e785e2d0cab45d8b744b4c8c1bdb19148581af76))
* **UI:** expand tab easier to click and visible on dark themes ([b5caf84](https://github.com/antares-sql/antares/commit/b5caf845a9c72960a7c6e4fd4e427bf831b67687))
* **UI:** expand tab fades out within 300ms after the pointer leaves ([91e0793](https://github.com/antares-sql/antares/commit/91e0793b195f03a2b2f9494d6af89313c7e4570f))
* **UI:** expand tab lingers after the pointer leaves, hit area as large as the tab ([fd455ab](https://github.com/antares-sql/antares/commit/fd455abe3bf7039700aa8105695fd6f7de904196))
* **UI:** focus shadow on the first button of a dialog opened with the mouse ([6869887](https://github.com/antares-sql/antares/commit/6869887fbd9649599e5a2a2263d4ea5f141f434c))
* **UI:** footer color transition, no tooltip on the expand tab ([4360eec](https://github.com/antares-sql/antares/commit/4360eeccc13ee45bb49566b858f493e22c9a8670))
* **UI:** icons of the setting bar moving when it expands ([75d945f](https://github.com/antares-sql/antares/commit/75d945f5e6f93f975247fa6ae9f3533088f11f30))
* **UI:** incomplete indexes, foreign keys and checks dropped silently on confirm ([f191a1d](https://github.com/antares-sql/antares/commit/f191a1d3fb8843aad0fecfae30892ac56fbc45b1))
* **UI:** narrower expanded left bar, muted expand tab ([dd56ce7](https://github.com/antares-sql/antares/commit/dd56ce757a6d08f0c4ed76d781debbf08018b370))
* **UI:** no tables to pick when their schema was never opened in the explorer ([b708daa](https://github.com/antares-sql/antares/commit/b708daaff4ab490c540d923ebc2115813fa4d770))
* **UI:** Restore of indexes, foreign keys and checks ignores confirmed changes ([1c70033](https://github.com/antares-sql/antares/commit/1c7003372928f7079a3c8d420cf3e174c7d3ac01))
* **UI:** restored tabs no longer run again the query of routines and functions ([409843f](https://github.com/antares-sql/antares/commit/409843f67c0ef9861e1c9dcc7b4524cf14b71090))
* **UI:** results and affected rows written out in the query tab ([aa93b87](https://github.com/antares-sql/antares/commit/aa93b87cf5cdb4cc47a0315ad4e5999ecb8496b9))
* **UI:** sanitize custom connection icons ([92efab1](https://github.com/antares-sql/antares/commit/92efab1c7de788bb09be00515e46e6145549512e))
* **UI:** sanitize the release changelog ([4483840](https://github.com/antares-sql/antares/commit/4483840a3b0fd7e9e46c5a820820090b49ea5939))
* **UI:** very small and very big numbers shown in scientific notation ([9959c13](https://github.com/antares-sql/antares/commit/9959c1301ebcca5dc72724d5eb68ec2a6562071e))
* **UI:** words joined in the changelog where the release notes had parentheses ([37bd47d](https://github.com/antares-sql/antares/commit/37bd47d5928945bb7673fcf7f459ee2a278fd9cd))
* **users-management:** prevent false dirty state during loading ([cb4fa2f](https://github.com/antares-sql/antares/commit/cb4fa2fd3bfcc3bbcb9d4720ccc749d7383b3e18))

### [0.7.36-beta.6](https://github.com/antares-sql/antares/compare/v0.7.36-beta.5...v0.7.36-beta.6) (2026-12-10)


### Features

* **core:** add a read-only server variables tool ([5d5f8f7](https://github.com/antares-sql/antares/commit/5d5f8f72c41e5ede333e840ebea28462b753f6d2))
* **core:** add ACP session with native tool denial ([703033b](https://github.com/antares-sql/antares/commit/703033babe0bd74e750c92e032ce439b26eb862b))
* **core:** add agent process launcher ([1c383e3](https://github.com/antares-sql/antares/commit/1c383e39c1d0e17f6e3fa1819b6638c55aa3a6b3))
* **core:** add AI agent presets hardened against native tools ([d964f4b](https://github.com/antares-sql/antares/commit/d964f4b263497f22a097e2e0ba3461b9142cc4f5))
* **core:** add AI connection policy types ([4ad4a86](https://github.com/antares-sql/antares/commit/4ad4a860e7aa4c5192ca405144379df0098d6e55))
* **core:** add AI session manager and IPC ([98d4178](https://github.com/antares-sql/antares/commit/98d41781ec55247ba1c264da5d1bf18071add8fc))
* **core:** add AI tab bridge between main and renderer ([b0a824a](https://github.com/antares-sql/antares/commit/b0a824aaf83ef06780d90d84755a0c8a484d728d))
* **core:** add Antares MCP server with structure tools ([b98f34b](https://github.com/antares-sql/antares/commit/b98f34b60bb117cd8264cbbb125b7dbad231d5d0))
* **core:** add MCP tools for AI tabs ([2897230](https://github.com/antares-sql/antares/commit/289723094ea8d2bf9a26e8d60c937573c71ab090))
* **core:** add structure reader for AI tools ([a7b0776](https://github.com/antares-sql/antares/commit/a7b07762b9a59780d18c1405c5ec91a0c12444c0))
* **core:** add version-aware customizations resolver ([22d56c1](https://github.com/antares-sql/antares/commit/22d56c120d1fc9ae7fb2d0f93fa69017831ed992))
* **core:** AI agent works on query tabs by access permission ([32fa471](https://github.com/antares-sql/antares/commit/32fa471bb795e9bc5ccfc6f5ebcdc2105889a8a5))
* **core:** AI agents on by default and settings shown in every build ([83cbde2](https://github.com/antares-sql/antares/commit/83cbde266edb69ac7549e49a6596f8f60b942b13))
* **core:** app help tool for AI agents ([c3810b5](https://github.com/antares-sql/antares/commit/c3810b5596756d6559fb574cfcaea1bede6cfc53))
* **core:** built-in Ollama agent for local models ([291a81c](https://github.com/antares-sql/antares/commit/291a81cada454bd7d4407dcc3856cb3912af13b8))
* **core:** classify SQL statements for AI run summaries ([880d5d5](https://github.com/antares-sql/antares/commit/880d5d544ceeefcd0aeaf27c3150537cabd85016))
* **core:** command palette shortcuts and run-shortcut-event channel ([c2fb17b](https://github.com/antares-sql/antares/commit/c2fb17be05f14b46e169b037347224484d8b563e))
* **core:** create and alter generated columns in the table designer ([e8ae0b5](https://github.com/antares-sql/antares/commit/e8ae0b5f3a689bad32b6a2f57fb627cf14424848))
* **core:** enable AI agents from the settings ([5ba2745](https://github.com/antares-sql/antares/commit/5ba27456ba7d1e40bee17216939950c14e7bef5a))
* **core:** hide the Gemini CLI AI agent preset ([764ab20](https://github.com/antares-sql/antares/commit/764ab20c4b946e7ba53dcecade59f7544c47bc13))
* **core:** read the expression and storage of generated columns ([7e24e42](https://github.com/antares-sql/antares/commit/7e24e42c56246dd4f9627df8d7becc16f8c244b0))
* **core:** send AI prompts with workspace context ([9913fd0](https://github.com/antares-sql/antares/commit/9913fd04aeaf7ca21002742afd425f1999a94fe5))
* **core:** serve the Antares MCP server over localhost HTTP ([8a945a2](https://github.com/antares-sql/antares/commit/8a945a2a3043a7cab7ba5a7f23aa61cfee360799))
* **core:** show and edit VECTOR values as text in the data grid ([6db00e2](https://github.com/antares-sql/antares/commit/6db00e25d57064b62e34098b555ddaed445cbac6))
* **core:** update AI wave parameters for improved visual effects ([8c29a28](https://github.com/antares-sql/antares/commit/8c29a28eb4cf8bc98edd08864d0c3aa03e1a37e4))
* **core:** warn when the server is older than the oldest supported version ([5adb915](https://github.com/antares-sql/antares/commit/5adb915b45deeef1af4f7dc40e0af08155d2d76a))
* **docs:** update AI agents section with app help integration details ([3442f76](https://github.com/antares-sql/antares/commit/3442f76e22e462857a0d365c515ea0cbd0768e43))
* **Firebird SQL:** BOOLEAN, INT128, DECFLOAT and time zone types ([009f334](https://github.com/antares-sql/antares/commit/009f334ecf4c2991445b3024a09cd9c6c1ad4aa5))
* **Firebird SQL:** partial indexes on Firebird 5 ([1feba11](https://github.com/antares-sql/antares/commit/1feba11891525e446ff6d8eaaabb0e712cf9726d))
* **MySQL:** add UUID, INET4 and INET6 types for MariaDB ([21547b4](https://github.com/antares-sql/antares/commit/21547b4ec1490a20b74760b27e8598e8174b7462)), closes [#1080](https://github.com/antares-sql/antares/issues/1080)
* **MySQL:** compatible export without definers, conditional comments and server-specific collations ([e867f27](https://github.com/antares-sql/antares/commit/e867f270b18eb74269220e9ea0284b363c7c205e))
* **MySQL:** VECTOR type on MySQL 9.0 and MariaDB 11.7 ([f9014e7](https://github.com/antares-sql/antares/commit/f9014e796d96aa57ec4cbb0922a33687d149e36a))
* **PostgreSQL:** read the server version from server_version_num ([4ba2fef](https://github.com/antares-sql/antares/commit/4ba2fef62237b9e25d5978fc2bb3385754f02284))
* **SQL Server:** JSON and VECTOR types on SQL Server 2025 ([79c8132](https://github.com/antares-sql/antares/commit/79c81321789e6ef736b8c8b56dff61c65d0bae3c))
* **SQL Server:** treat Azure SQL as the latest version ([1f18e77](https://github.com/antares-sql/antares/commit/1f18e7720e9756e221c9502c06766d1f364ab05f))
* **translation:** update Spanish (Spain) translation ([55900cb](https://github.com/antares-sql/antares/commit/55900cbc59b0b4cbaf3c2533c8952283bf46ce5a)), closes [#1081](https://github.com/antares-sql/antares/issues/1081)
* **UI:** add AI agent settings and connection opt-in ([e37f5cd](https://github.com/antares-sql/antares/commit/e37f5cdf381e020d100d67af71b8bc17735e2e63))
* **UI:** add AI chat model ([b537c1f](https://github.com/antares-sql/antares/commit/b537c1ff3ef5fc2712276b7c06bbe5162fe4b6d4))
* **UI:** add AI chat sidebar ([a330618](https://github.com/antares-sql/antares/commit/a3306189a19bdf9f470a7db82daa664d585fd8c3))
* **UI:** add AI chat store ([0bd82b3](https://github.com/antares-sql/antares/commit/0bd82b3a85b4ff7dc917d79193ccc36f0b662232))
* **UI:** add chat cards for AI tabs and suggestions ([d283d9d](https://github.com/antares-sql/antares/commit/d283d9dc365abad70ca409f8654ab7be580dd2df))
* **UI:** add copyable preset commands in the AI agent modal ([538324c](https://github.com/antares-sql/antares/commit/538324c489f00151f985d9da90476a880350d419))
* **UI:** agent icon and model above the answers in the AI chat ([13a4f82](https://github.com/antares-sql/antares/commit/13a4f8259cec8d5a8299c2792bc99a43fbb7c868))
* **UI:** AI icon with a spark badge ([08d79e1](https://github.com/antares-sql/antares/commit/08d79e192c7685c63f9074eff82271d2f6e925b8))
* **UI:** AI tab in the connection form ([3e6fc96](https://github.com/antares-sql/antares/commit/3e6fc96e3cc6f1739b94f8de4ef7945f22c89612))
* **UI:** all connections modal as a list grouped by folder ([1dc2848](https://github.com/antares-sql/antares/commit/1dc2848e2fb40ea7a0b9a4aa70d2204d16e5da30))
* **UI:** brand icons of the AI agents in the agent selects ([dbfe510](https://github.com/antares-sql/antares/commit/dbfe5101cea212cf719c103ac5c93265ddad0936))
* **UI:** choose the model of the AI agent from the chat ([325a3d0](https://github.com/antares-sql/antares/commit/325a3d0aa2dc12e3bef5893074c0fc89d48eae30))
* **UI:** command palette in the titlebar ([72d348c](https://github.com/antares-sql/antares/commit/72d348cf821c1331e5c42da5a1abf61d2f6aa5b8))
* **UI:** command palette search, ranking and items ([3a99646](https://github.com/antares-sql/antares/commit/3a996461a8937a788686f3d3c75f68e1212ef8c7))
* **UI:** confirm agent SQL before running it ([ba3b4ef](https://github.com/antares-sql/antares/commit/ba3b4efdaab42a31dbb65107db0a916c4235c57c))
* **UI:** edit AI agents in a dialog ([8d4f69a](https://github.com/antares-sql/antares/commit/8d4f69a583332d1d57fe6901ccc6b370d043e0c1))
* **UI:** generated columns in the table designer and the data grid ([48c560e](https://github.com/antares-sql/antares/commit/48c560ea02c72663cfa6c4402706709619edae64))
* **UI:** handle AI tab requests in the renderer ([9a0d517](https://github.com/antares-sql/antares/commit/9a0d517f8f4a133cf3f01f18bde6d74197bf1bb2))
* **UI:** hide a table from the AI agent from the explorer context menu ([da456ec](https://github.com/antares-sql/antares/commit/da456ec6f092d24f0808aa62434010091f397e15))
* **UI:** hide AI agents that Antares cannot make safe ([84b093a](https://github.com/antares-sql/antares/commit/84b093a0ab665ee6196b5e2f7f5bf5aa61d7d234))
* **UI:** history of AI chats per connection ([7a7b17d](https://github.com/antares-sql/antares/commit/7a7b17d27d7049c5180db75f9289f14e7e7b16ea))
* **UI:** lava lamp waves on the tab the AI agent works on ([6fa9d56](https://github.com/antares-sql/antares/commit/6fa9d563286e808b4fa9d8e46471d067bcb2d220))
* **UI:** links to the AI agent guides on the website ([35f2421](https://github.com/antares-sql/antares/commit/35f2421b39173c067ab354b00a15065076eb437f))
* **UI:** manage and test AI agents in the settings ([0bc8b58](https://github.com/antares-sql/antares/commit/0bc8b58d2cbfac8b9b5fb5bce84b36ed49ae8192))
* **UI:** mention query tabs with @ in the AI chat ([93181e9](https://github.com/antares-sql/antares/commit/93181e90d4f615f21fbcb77f9308cd9a25ab19fc))
* **UI:** mention schemas with @ in the AI chat ([235aff6](https://github.com/antares-sql/antares/commit/235aff60392829c02f8c948c376a6af157609902))
* **UI:** no connection chip in the AI chat context ([f7ed4d5](https://github.com/antares-sql/antares/commit/f7ed4d571bbe5bda04cb0f1b1141d1b08620c6ed))
* **UI:** redesign query history modal ([b25d3db](https://github.com/antares-sql/antares/commit/b25d3dbb3292077098faa5cbda50229ea047de3e))
* **UI:** restyle notes modal like the query history ([e1da315](https://github.com/antares-sql/antares/commit/e1da3155c86acfb68308647b1d1012cfff577941))
* **UI:** restyle the AI chat and add agent selector, [@table](https://github.com/table) mentions, agent commands and edit diffs ([f699847](https://github.com/antares-sql/antares/commit/f69984725580667f171df69bce63f55e07cddbd6))
* **UI:** revoking the AI access turns the tab into an ordinary query tab ([bdf06ee](https://github.com/antares-sql/antares/commit/bdf06ee53d5e496df6a021adc8fa1ef8e586f31c))
* **UI:** search field in the processes list ([6b44ee2](https://github.com/antares-sql/antares/commit/6b44ee252844fffde6f36f6ea698ab59777369a5))
* **UI:** show AI tabs and their states ([8e2fc9a](https://github.com/antares-sql/antares/commit/8e2fc9a008a96a460c86cf43b4c7e29c097b8c6e))
* **UI:** single explorer search over schemas and elements ([af11ca4](https://github.com/antares-sql/antares/commit/af11ca4fb8994a20c7aafc0bbb96d77d4e5180f5))
* **UI:** single file path with save dialog in schema export ([9471c47](https://github.com/antares-sql/antares/commit/9471c47f0fc3e18cd2e6950cc4cce70332c02ae2))
* **UI:** table search in the schema export modal ([f31a06b](https://github.com/antares-sql/antares/commit/f31a06bb03161d2107d678e502a10358b6d1185d))
* **UI:** tables hidden from the AI agent in the connection form ([3b807cd](https://github.com/antares-sql/antares/commit/3b807cd2f3acf9531861cde0b364eb4dc26c2fc7))


### Bug Fixes

* add dateTimeLiteral method and update formatValue for Firebird timestamp precision ([fefe500](https://github.com/antares-sql/antares/commit/fefe500c2a35b71fec411ec3744dcb37b8946ad9))
* **core:** add new default shortcuts to the saved lists of upgrading users ([4c9323a](https://github.com/antares-sql/antares/commit/4c9323a7135ba33ea788ece0b8076603d6ce9cf5))
* **core:** always launch preset AI agents with the preset arguments ([71e57ef](https://github.com/antares-sql/antares/commit/71e57efbb75d49403db0921a69fc66a71571915c))
* **core:** drop extra arguments that undo the hardening of preset AI agents ([41cd750](https://github.com/antares-sql/antares/commit/41cd750b7312c48ce3a55e5cdf7b3a2fc267b853))
* **core:** harden Claude and Copilot AI presets from real agent probes ([dbff584](https://github.com/antares-sql/antares/commit/dbff584a1c5c587abb98792b1f1e3ab8db7d00ce))
* **core:** log in to Claude with the agent's bundled CLI ([6768609](https://github.com/antares-sql/antares/commit/67686093966d325f83d97e11935ab79b5cf7010d))
* **core:** mask values in database errors given to the AI agent ([3ddc391](https://github.com/antares-sql/antares/commit/3ddc39162f376efaeb4f011ef702cc33794cfbe3))
* **core:** pass only known schemas from AI tools to the client ([139f752](https://github.com/antares-sql/antares/commit/139f7523cde26a2c5351bfd02ff0a3cfcb619899))
* **core:** refuse AI agents that run native tools unasked ([288ac2d](https://github.com/antares-sql/antares/commit/288ac2d42342709ad8067d1c4b1509bc547b6011))
* **core:** restart the AI session when its agent is edited ([ee52016](https://github.com/antares-sql/antares/commit/ee52016c524826aa3473d9297fc4a572b57de7ae))
* **core:** run tool calls that Ollama models write as text ([d5e0326](https://github.com/antares-sql/antares/commit/d5e03260d9a3c544ade435fb2e621c567382fb1d))
* **core:** show the detail of AI agent internal errors ([10b2741](https://github.com/antares-sql/antares/commit/10b2741231d31b57a3c5fc8fb31b1aa6e8d42e5e))
* **core:** tell the agent the id of the active query tab ([1677cd5](https://github.com/antares-sql/antares/commit/1677cd55736e6d8ed523edfa7fe1c945dd836cce))
* **core:** type MCP host close handlers ([023a03b](https://github.com/antares-sql/antares/commit/023a03b27829419531d35165017f35a604240839))
* **Firebird SQL:** open procedures on Firebird 3 ([7bc5f99](https://github.com/antares-sql/antares/commit/7bc5f99c9eb3f40089002566dd3808ef2f1c58d2))
* **Firebird SQL:** reads no longer wait for the pending changes of query tabs on Firebird 3 ([92c7972](https://github.com/antares-sql/antares/commit/92c79727cfabcec0c7aed05bf5d550783cdd1d47))
* **Firebird SQL:** show TIME and time zone values in the data grid ([d03c876](https://github.com/antares-sql/antares/commit/d03c8763453c1bad61c01bc25651c07c224021aa))
* **Flatpak:** run AI agents on the host through flatpak-spawn ([d606122](https://github.com/antares-sql/antares/commit/d6061220abd8dd022f55fa017e9ea8b249c2a08a))
* **Flatpak:** use the app cache for the agent test folder ([2b66fca](https://github.com/antares-sql/antares/commit/2b66fcae3b13057ba255514c4a1e822169ea825e))
* **MySQL:** apply the detected client and version customizations on connection ([9b7b947](https://github.com/antares-sql/antares/commit/9b7b94729da8fe2f8d6fec97239bc78f6d95ee40))
* **MySQL:** compatible export review fixes: zip extension, literals, NOT ENFORCED checks, roles ([81ab655](https://github.com/antares-sql/antares/commit/81ab6555da124e844b557a10b2edfd0f51c21cd0))
* **MySQL:** read generation expressions from SHOW CREATE TABLE ([0d22d7b](https://github.com/antares-sql/antares/commit/0d22d7ba4297dc9c36842a2f66a8e7eb0aa23cc0))
* **MySQL:** use the dialect of the server when a connection points to the other engine ([b0520b4](https://github.com/antares-sql/antares/commit/b0520b4066a7f44166c5af01dead9c3b727b309a))
* **PostgreSQL:** add enum values on PostgreSQL 11 ([3ca658b](https://github.com/antares-sql/antares/commit/3ca658b0b34cf7393af8c54e4bd3a3f747346235))
* **PostgreSQL:** offer JSONPATH from PostgreSQL 12 ([dbe139e](https://github.com/antares-sql/antares/commit/dbe139eabc37bd82092bb8018aa2d92100e40c93))
* remove unused input for baseType selection in WorkspaceTabPropsUserType ([99b57b2](https://github.com/antares-sql/antares/commit/99b57b2b4c89f8ef2c68be38c116b6f0df8d77c5))
* remove unused shapes glyph from badges ([b3a4053](https://github.com/antares-sql/antares/commit/b3a4053e5ceeb972f2a4eec008d31d7089d1eeaa))
* **rtl:** correct resize and modal close spacing ([9c9ea01](https://github.com/antares-sql/antares/commit/9c9ea01af613953fe92f320027a74ba940c5dfca))
* **Snap:** explain that AI agents cannot run in the Snap ([781c53d](https://github.com/antares-sql/antares/commit/781c53dbbd5b56c113b5931cb3641bb03d84b65b))
* tab change detection and loading state management across components ([a9be7aa](https://github.com/antares-sql/antares/commit/a9be7aa49bb228eb5ea7977e2a4f68c887a96be4))
* **tests:** destructure variables from getVariables response ([043f6a8](https://github.com/antares-sql/antares/commit/043f6a897d251ae5d04e15504fcf53c02e4483ba))
* **UI:** a narrow tab group no longer draws over the other one ([6c4a737](https://github.com/antares-sql/antares/commit/6c4a737533e23f9616ed60c25b43cbe85cf4cf56))
* **UI:** Add agent button in the style of the other primary buttons ([f7cbff9](https://github.com/antares-sql/antares/commit/f7cbff9e987c6576c17d48c4b60cb48345f2020d))
* **UI:** AI chat chips removed only by their x, readable commands, aligned agent select and loader ([8fd64f5](https://github.com/antares-sql/antares/commit/8fd64f55abc90786247cafc2e58ae5135901e2f4))
* **UI:** AI chat header as tall as the tab bar ([887b070](https://github.com/antares-sql/antares/commit/887b070e8e7e962fcfb0db7c5c8a00b18389c4f5))
* **UI:** AI settings visibility and chat panel layout ([0a747ac](https://github.com/antares-sql/antares/commit/0a747aca2fdf09d18b25c0160f2e49fca619f785))
* **UI:** AI tool calls of a later turn are not merged into an earlier one ([6d6ee33](https://github.com/antares-sql/antares/commit/6d6ee335f9bcf0f047e42d0b37adbe25a1218f52))
* **UI:** align the export button with the refresh button in the processes list ([7ab698f](https://github.com/antares-sql/antares/commit/7ab698feecf8a1c8d2630940e708880802f914ec))
* **UI:** align the text of the AI context chips with their icons ([4a94b1f](https://github.com/antares-sql/antares/commit/4a94b1ffdc37c513a7f7b6ff4f5771f525527593))
* **UI:** an AI agent switched in the chat gets the conversation so far ([4020386](https://github.com/antares-sql/antares/commit/402038614eaaebeac1255ab374bd82e695f628d8))
* **UI:** ask the AI run confirmation before the tab gets busy ([d660328](https://github.com/antares-sql/antares/commit/d660328736144a721694b144383593c01e7d8802))
* **UI:** center icon and label of every button by construction ([9d71087](https://github.com/antares-sql/antares/commit/9d71087fe061c42228d0edac42b0586d8e6e9bf7))
* **UI:** center the icons of the AI context chips ([231152f](https://github.com/antares-sql/antares/commit/231152ffd6fd2fb7e0843bfa4658f60abc2f7721))
* **UI:** focus the first confirmation input of the AI run dialog ([8278a43](https://github.com/antares-sql/antares/commit/8278a4343d593132d2599f92b7bd139e39e42b2c))
* **UI:** hide the AI chat button when no connection is open ([b748edc](https://github.com/antares-sql/antares/commit/b748edc03359775c736c0f20eb53109477602477))
* **UI:** keep select list anchored when its toolbar reflows ([fcb0e18](https://github.com/antares-sql/antares/commit/fcb0e18ce2d503b04a8e96cf89b9120f6ebd6cd7))
* **UI:** keyboard sorting, focus trap and context menu in the processes list ([0fae57b](https://github.com/antares-sql/antares/commit/0fae57b3f75f5064727a6597b36883bb5b8ee7f6))
* **UI:** new AI chat starts a new agent session ([05ae449](https://github.com/antares-sql/antares/commit/05ae449231419156f23f4799368092b77a8e3a35))
* **UI:** no context chip for a schema or tab already mentioned in the AI chat ([c1e92fd](https://github.com/antares-sql/antares/commit/c1e92fd3ffe487ad09e39a849f326682e5b31b37))
* **UI:** no focus on the refresh button when the processes and variables modals open with the mouse ([784af32](https://github.com/antares-sql/antares/commit/784af32a5604e3d5d7893e351d349beb6e6da020))
* **UI:** no focus shadow on links clicked with the mouse ([473d6d9](https://github.com/antares-sql/antares/commit/473d6d9e71ac5c334acd00ccfc98f93814f6ceee))
* **UI:** no initial focus on the path field of the schema export modal ([7a3d0b7](https://github.com/antares-sql/antares/commit/7a3d0b77ed1922f5c0c559e9af70f767491b5835))
* **UI:** open settings shortcut always opens the general tab ([54fdb89](https://github.com/antares-sql/antares/commit/54fdb894a20f519d8300758036c9ca5e9e3521f7))
* **UI:** remove the text shadow of buttons ([3959773](https://github.com/antares-sql/antares/commit/39597739392f55041f082922da34bef34f125de7))
* **UI:** retain tab group during drag ([8960f2a](https://github.com/antares-sql/antares/commit/8960f2a4d235de502b2e511cf54a9963a801c448))
* **UI:** searchable selects with groups highlight a choosable option ([176b54f](https://github.com/antares-sql/antares/commit/176b54fbe45cb0a3661c378780f2dbcfc19770b1))
* **UI:** select option highlight follows the cursor over option content ([63e64ab](https://github.com/antares-sql/antares/commit/63e64ab5b3a32b1be3dee488607fd58204ae1883))
* **UI:** shorter AI agent checkbox label in the connection form ([fd15fbd](https://github.com/antares-sql/antares/commit/fd15fbd04ace11416c667e4cc268cb0a3096c8b7))
* **UI:** show the math written by AI agents as text symbols ([1d85014](https://github.com/antares-sql/antares/commit/1d8501459ecd14291c84f6d8edf699c7eb3e5817))
* **UI:** spectre components follow the connection folder accent ([aaa1111](https://github.com/antares-sql/antares/commit/aaa11112a5182030256fd2bccb0c536351d3e4f9))
* **UI:** tab contents fill the height left after layout changes ([f772bd4](https://github.com/antares-sql/antares/commit/f772bd4371924a066a3dadacdae429715cd51b0b))
* **UI:** text of the AI chat can be selected and copied ([3412fe7](https://github.com/antares-sql/antares/commit/3412fe76dbcb3af2916fd619e2da3f7c0bb8f0ad))
* update icon names and add shapes glyph for better clarity in Workspace components ([7f6b40f](https://github.com/antares-sql/antares/commit/7f6b40f5dbed13cc51af4c20a8c864542a65b2d9))

### [0.7.36-beta.5](https://github.com/antares-sql/antares/compare/v0.7.36-beta.4...v0.7.36-beta.5) (2026-12-01)


### Features

* add GitHub Actions workflow for AUR publishing ([1bcb11a](https://github.com/antares-sql/antares/commit/1bcb11abc8e03edf618fefc7fc242134f4cd468e))
* **translation:** missing Italian strings ([70b7bac](https://github.com/antares-sql/antares/commit/70b7bace009fa041aa0122fd1f0c67f9915dbb8f))
* **UI:** drag a tab onto the content to split or move it to the other group ([2794dc3](https://github.com/antares-sql/antares/commit/2794dc3c0fdae818b509199bd64d2a12fee6e432))
* **UI:** hide table columns, filters and hidden columns kept in the tab, fixes [#584](https://github.com/antares-sql/antares/issues/584) ([ade673a](https://github.com/antares-sql/antares/commit/ade673ad81e48d2811fb28b98de2beb2cb5b561f))
* **UI:** resizable divider between the split tab groups ([8e3c28a](https://github.com/antares-sql/antares/commit/8e3c28ad71a2c72468ba461b5bb574172b3434c9))
* **UI:** split the workspace tabs in two groups from the tab context menu ([fa28148](https://github.com/antares-sql/antares/commit/fa28148d283565da3305548b2c0ed40bc78bf40f))
* **UI:** table filters in a popover with chips, filter by cell value and raw WHERE ([6e58ad2](https://github.com/antares-sql/antares/commit/6e58ad22984b259358e8cd5c18434ede4dcad346))
* **UI:** the console shares the height with the tabs instead of covering them ([8a1393f](https://github.com/antares-sql/antares/commit/8a1393fbae5aeccf9c77742c58d6e842a05cefe7))


### Bug Fixes

* **core:** huge query results crashed the app, query tabs sort by running the query, fixes [#771](https://github.com/antares-sql/antares/issues/771) ([240fbc2](https://github.com/antares-sql/antares/commit/240fbc23aed14c4c3a664bb51f15b50efb93eaa3))
* **core:** table total ignored the filters and blocked the grid, fixes [#802](https://github.com/antares-sql/antares/issues/802) ([1f94275](https://github.com/antares-sql/antares/commit/1f94275f38dcbcd148a53ad1e072f4d1973a426f))
* **UI:** complete SQL keywords in upper case, fixes [#953](https://github.com/antares-sql/antares/issues/953) ([449dbd2](https://github.com/antares-sql/antares/commit/449dbd2b372103474ad713e73442e0b7369879bf))
* **UI:** connections dragged out of a folder vanished from the sidebar, fixes [#969](https://github.com/antares-sql/antares/issues/969) ([5fdb16d](https://github.com/antares-sql/antares/commit/5fdb16de7c0051ab2755361050604e76d2f43d77))
* **UI:** console dragged below the closing height looks closed until released ([1e64b6d](https://github.com/antares-sql/antares/commit/1e64b6d60884bd1dda1600d1350b12f767ef6464))
* **UI:** tab drop zones as tall as the tabs area, no stray tab after a drop ([dda41da](https://github.com/antares-sql/antares/commit/dda41da6020390518ea5a820bef8ba43518cbcf2))
* **UI:** tab groups divider and drop zones stop at the console, divider line full height ([5b93451](https://github.com/antares-sql/antares/commit/5b9345148c8eb45ae51944dd1f3e9144d65b4863))
* update author link to personal website ([f30d4af](https://github.com/antares-sql/antares/commit/f30d4afe44cb027b0624630f12545ff76f66b68f))

### [0.7.36-beta.4](https://github.com/antares-sql/antares/compare/v0.7.36-beta.3...v0.7.36-beta.4) (2026-11-29)


### Features

* app icon restyle ([7425d11](https://github.com/antares-sql/antares/commit/7425d112117b99136fcd7c18538f7f35fcd487b6))
* **dev:** implement dynamic port assignment for development server ([4d4a2f3](https://github.com/antares-sql/antares/commit/4d4a2f3a3f982ddf5b642ca99428a252cb7cf1e1))
* **icons:** add SQL Server and DuckDB logos to brand icons ([78188a4](https://github.com/antares-sql/antares/commit/78188a482f5d1e58b73b55a9233ddceab7a7dd9c))
* **README:** update logo to use new banner image ([ea007f1](https://github.com/antares-sql/antares/commit/ea007f19d31a2c99a978aa022eab880cb2bdc437))
* **SQL Server:** add SQL Server client with connection, structure and query support ([9b54faa](https://github.com/antares-sql/antares/commit/9b54faa2fb963d8e48b0fcd4778fa771e8df22e2))
* **SQL Server:** create, alter, duplicate tables and table DDL ([0c25e32](https://github.com/antares-sql/antares/commit/0c25e323f4b44b357ab002cc036412c4ffbf7110))
* **SQL Server:** edit binary, bit and MAX length values ([affb58b](https://github.com/antares-sql/antares/commit/affb58b6d7af59bc100f9a86572863d0b4bb09b6))
* **SQL Server:** preview label in the connection panels ([6e7c592](https://github.com/antares-sql/antares/commit/6e7c592897526aad3df89f96f250cc26e366fc07))
* **SQL Server:** schema export and import ([90d59a7](https://github.com/antares-sql/antares/commit/90d59a71fa77623bf48acfc0754ee9a7659c65bc))
* **SQL Server:** Unicode, binary and bit literals in generated SQL, docs ([fdebb1e](https://github.com/antares-sql/antares/commit/fdebb1ee260ae90d0c19bd0d6e185f30703d5d54))
* **SQL Server:** users management, server options and column collations ([6e6fadb](https://github.com/antares-sql/antares/commit/6e6fadb3ecfa7931fe236babfd3e82aed89c4bf9))
* **SQL Server:** views, triggers, stored procedures and functions ([505e0cb](https://github.com/antares-sql/antares/commit/505e0cb3f2cdf63596e9a14ca9fbfd9fd67e9d80))
* **SQL Server:** Windows (NTLM) and Microsoft Entra ID authentication ([53281b0](https://github.com/antares-sql/antares/commit/53281b035c3ab7431aaa430de1be8653e8ac5c59))
* **tests:** add test for loading SQLite native addon from app.asar.unpacked ([12ea5dc](https://github.com/antares-sql/antares/commit/12ea5dcecb6a8148a718c16f9958bb9efd48bcff))
* **UI:** add offset prop to BaseVirtualScroll for improved scrolling behavior ([8d72a21](https://github.com/antares-sql/antares/commit/8d72a21edcdb251ebde379965570302b772f2455))
* **UI:** date and time inputs overwrite digits instead of shifting them ([d23f66e](https://github.com/antares-sql/antares/commit/d23f66e7123eb8dc2d6b77376647a4c6cd140a87))
* **UI:** keyboard radio groups for theme, icon and color pickers ([57b772b](https://github.com/antares-sql/antares/commit/57b772bea8b5dafb1ceacf7b38066d36ed530edc))
* **UI:** log-style console with filter, follow and copy all ([7a7d575](https://github.com/antares-sql/antares/commit/7a7d5750110631f0c2cdeb48beee95b8fdf7fc33))
* **UI:** overwrite editing logic for masked date inputs ([8b9182f](https://github.com/antares-sql/antares/commit/8b9182f842955e2daa3088af0e398802fcafb5a5))
* **UI:** screen reader announcements and focus after connecting ([c43d478](https://github.com/antares-sql/antares/commit/c43d47893274e5dab86bd821d02c529add216f98))


### Bug Fixes

* **core:** temp tabs of other databases reused after switching database ([ddfa3d4](https://github.com/antares-sql/antares/commit/ddfa3d4371d6192fbe49d510f499150755280b12))
* **SQL Server:** hide the variables placeholder of the tools menu ([0d46e57](https://github.com/antares-sql/antares/commit/0d46e57c794be69f273cd2215b846581b211142f))
* **SQL Server:** module definitions with LF line ends, no SQL security for routines ([79c9b38](https://github.com/antares-sql/antares/commit/79c9b38ff36bc42fe17909ea5579e5383e48587c))
* **tests:** update getDebugConnections test to include Firebird sample databases ([d9c3aed](https://github.com/antares-sql/antares/commit/d9c3aed8e9a58e783a7e68a2338e22ce21ee8ed8))
* **UI:** accessible names for editors, tabs, tab lists, menus and overlays ([f0e3f9f](https://github.com/antares-sql/antares/commit/f0e3f9f007f006a2878af1ec82c041a0123f29c7))
* **UI:** appearance dialogs did not handle Escape themselves ([6884397](https://github.com/antares-sql/antares/commit/68843978e16a83efe8f45f31a81980f067671a3b))
* **UI:** auto-refresh menu reachable with the keyboard ([ef5ec38](https://github.com/antares-sql/antares/commit/ef5ec3885686f12a710999c40b23a625c2e6301e))
* **UI:** combobox semantics and keyboard focus for selects ([862b850](https://github.com/antares-sql/antares/commit/862b8507cf8b028e045068a4f31cfc95a6351595))
* **UI:** console dropped new entries after 1000 logs ([ce085c1](https://github.com/antares-sql/antares/commit/ce085c1c267634e318ca934a341cf2556091839b))
* **UI:** deleting a digit that is already 0 doesn't add an empty undo step ([d9257de](https://github.com/antares-sql/antares/commit/d9257dec4e227a03aada43379d82034011dd5333))
* **UI:** dialog focus trap skipped fixed-position controls ([9ed2f06](https://github.com/antares-sql/antares/commit/9ed2f0628e270cf1bfcf77096587f2d59faa7b9b))
* **UI:** edit table structure fields with the keyboard ([54d0338](https://github.com/antares-sql/antares/commit/54d03384a0d1c95cba6a49159e218ffde2d12bed))
* **UI:** Enter and Space on clickable icons threw instead of clicking ([477c90e](https://github.com/antares-sql/antares/commit/477c90ebc55581d556fc24f963a15a5099f97bd3))
* **UI:** Escape in the delete confirmation also closed all connections ([96591f7](https://github.com/antares-sql/antares/commit/96591f727b30207242ac57f1981446ed7d2307e4))
* **UI:** file pickers usable with the keyboard ([c5a1d02](https://github.com/antares-sql/antares/commit/c5a1d02e02f7aaab4a5c6cffb3aa7fb4e67b58cb))
* **UI:** format result counts with the UI language instead of the system locale ([ef27d5a](https://github.com/antares-sql/antares/commit/ef27d5a6989ab082a3756abaaf8d748d07d4a25a))
* **UI:** highlight SQL outside the editor with the editor tokenizer ([28b4db5](https://github.com/antares-sql/antares/commit/28b4db525fb5b6f3d9239ca180677af9f1d3144a))
* **UI:** inline select editors confirm on blur again after a keyboard choice ([09e6423](https://github.com/antares-sql/antares/commit/09e642350c6368137c10e45de2507c541705a5e7))
* **UI:** keyboard access to the remaining mouse-only controls ([4e95539](https://github.com/antares-sql/antares/commit/4e9553963bf8484d1a417d467c35103e26dcd83f))
* **UI:** keyboard selection in the structure side lists ([76c7aef](https://github.com/antares-sql/antares/commit/76c7aef2b1b310c8e35e795dc3eb784e244f03b9))
* **UI:** keys in a dialog opened from a context menu closed the dialog ([b431650](https://github.com/antares-sql/antares/commit/b43165036f45f946d0b2863b0e871d3887f2fe66))
* **UI:** no focus ring around a dialog focused at startup ([82deeb0](https://github.com/antares-sql/antares/commit/82deeb0ae43c7d673c2ca399b3cfb720000c5207))
* **UI:** notes panel controls usable with the keyboard ([05a42ca](https://github.com/antares-sql/antares/commit/05a42caa5dcb97ddc110f90bcf9fbdef5cc1570b))
* **UI:** shorter label of the test connection button ([a4f1f22](https://github.com/antares-sql/antares/commit/a4f1f225b937921a5943055a22ca3fb6ac94e9c5))
* **UI:** structure type and collation editors named and return the focus to their cell ([c1940eb](https://github.com/antares-sql/antares/commit/c1940ebd662e4d842de786233a8acbf1c236eade))
* **UI:** tree semantics for the database explorer ([644f785](https://github.com/antares-sql/antares/commit/644f78588a87ae9fcaccd3a337c7dfba9b4aeaca))
* **workspaces:** update database handling during workspace switching ([7c154ff](https://github.com/antares-sql/antares/commit/7c154ff6a12092ac46382ece418c74bed482a8a9))


### Improvements

* **UI:** theme gallery cards use the gallery thumbnails ([dd0af1f](https://github.com/antares-sql/antares/commit/dd0af1fbde75e1d93a6f3b6c25a5aac8abcb1cc1))

### [0.7.36-beta.3](https://github.com/antares-sql/antares/compare/v0.7.36-beta.2...v0.7.36-beta.3) (2026-11-27)


### Features

* add icon library with markup and styling ([339f1d7](https://github.com/antares-sql/antares/commit/339f1d73e6da31b150dc175ea87412eaa31638e1))
* add support for partial indexes with WHERE clause ([38b45d0](https://github.com/antares-sql/antares/commit/38b45d0d8dfd307c0dd5d5039dc95411d43c318c))
* copy query results to clipboard with markdown table format ([e4626b5](https://github.com/antares-sql/antares/commit/e4626b53cf70c1e0e05166d4d5446f6fb9875d6c))
* **core:** SQL export for SQLite and Firebird ([4889021](https://github.com/antares-sql/antares/commit/4889021b6c3cb2a0a81d31d1d24a81da2e3996ec))
* **core:** SQL import for SQLite and Firebird ([1b1a185](https://github.com/antares-sql/antares/commit/1b1a185d22d9e9d2f25be94fef0c773c86787d14))
* **FocusTrap:** track keyboard modality for focus restoration after dialog closure ([1cd8dfd](https://github.com/antares-sql/antares/commit/1cd8dfd783c3e7aca84bd7a235d3177f002f086f))
* **icon:** update iconography guidelines and introduce Antares icon set ([e5ee1e0](https://github.com/antares-sql/antares/commit/e5ee1e09e15fa6c3d7ec832e2e8ee61e6ce15ed1))
* **Scratchpad:** add keyboard shortcut to close scratchpad on Escape key ([3b81f49](https://github.com/antares-sql/antares/commit/3b81f499e1560c61dea69152c3f259d04985a6da))
* **UI:** accessible dialogs, notifications and tab bars ([98d831c](https://github.com/antares-sql/antares/commit/98d831cc11549f025592763b0d6f3b20851119c3))
* **UI:** accessible names for form controls ([0391f4e](https://github.com/antares-sql/antares/commit/0391f4e42429d6f1b720c4667bd459dece115c61))
* **UI:** add locale flags to language selection in settings modal ([b67b177](https://github.com/antares-sql/antares/commit/b67b1776f0311feac663b9453d3bfdf0f396a61d))
* **UI:** complete right-to-left mirroring ([7554819](https://github.com/antares-sql/antares/commit/7554819189a101255a832fd4bf69a2956d145f51))
* **UI:** enhance client option display with icons in connection panels ([76a331c](https://github.com/antares-sql/antares/commit/76a331c5efc9e51cca9fb5cff97456b4f8614de3))
* **UI:** F6 navigation between the main areas and landmarks ([9f6140f](https://github.com/antares-sql/antares/commit/9f6140f8de48199b6cf7359d655e261ecc0a5852))
* **UI:** hide the export button after a completed export ([b5c65ec](https://github.com/antares-sql/antares/commit/b5c65eca2f51c711919aa68d49c369b79030bc76))
* **UI:** keyboard accessible setting bar (connections, folders, actions) ([2197645](https://github.com/antares-sql/antares/commit/2197645bbb1e7d5844adc43ea720c54edbf738e6))
* **UI:** keyboard navigable context menus ([2ea5168](https://github.com/antares-sql/antares/commit/2ea5168887cee1ff24867a6486086ec036f2b9a3))
* **UI:** keyboard navigable dropdown menus and remaining controls ([0da8f34](https://github.com/antares-sql/antares/commit/0da8f34eeeeb7b993d05cc8272edbe334396b123))
* **UI:** keyboard navigation of the database explorer ([c3b09e5](https://github.com/antares-sql/antares/commit/c3b09e5290d15d0fcf8129206b990d7b56fbafb4))
* **UI:** keyboard navigation of the workspace tab bar ([18bfc76](https://github.com/antares-sql/antares/commit/18bfc7635dfa2ebd588c1dd8f50980a1dd2a4752))
* **UI:** mark unconfirmed changes in the table structure modals ([cf16541](https://github.com/antares-sql/antares/commit/cf16541ea46f95d7e44abba1063b3ea60a29740a)), closes [#1063](https://github.com/antares-sql/antares/issues/1063)
* **UI:** right-to-left layout for Arabic and Hebrew ([1d05c93](https://github.com/antares-sql/antares/commit/1d05c93ebec7a9f83f8bcff164dbdab13e8ff2b3))
* **UI:** theme-aware brand and database engine icons ([2544e29](https://github.com/antares-sql/antares/commit/2544e2914897d0d699127975f744f31b8f18d135))
* **UI:** visible keyboard focus indicator and reduced motion support ([e6514a3](https://github.com/antares-sql/antares/commit/e6514a30c868518896e21d0dffee03e18377549b))
* **zoom:** implement zoom shortcuts to adjust interface text size ([13fa39d](https://github.com/antares-sql/antares/commit/13fa39da7c828717b9244b1d4326698a2bbaa6bc))


### Bug Fixes

* **core:** export and import failed in the packaged app ([23687c3](https://github.com/antares-sql/antares/commit/23687c3ba2dac77432a5a98fa75c4b4aea5b3110))
* **core:** return the columns of composite indexes in key order ([4e4fec9](https://github.com/antares-sql/antares/commit/4e4fec9d1fec87b68e5496d4709ffb2b4ce82daa)), closes [#1015](https://github.com/antares-sql/antares/issues/1015)
* **Firebird SQL:** DECFLOAT columns failed with error -804 ([57eedae](https://github.com/antares-sql/antares/commit/57eedaeecbe50db3fa7845322759f777af83c916))
* **Firebird SQL:** export of GENERATED ALWAYS identity columns ([04e5622](https://github.com/antares-sql/antares/commit/04e5622cf89406eda94ad8a96a1f70abec66c4c2))
* **Firebird SQL:** queries returning Firebird 4 types no longer hang ([636eba2](https://github.com/antares-sql/antares/commit/636eba21a824aa4b4f5da25ee7efe314934b615e))
* **Firebird SQL:** show and edit indexes created with CREATE INDEX ([f843ba2](https://github.com/antares-sql/antares/commit/f843ba25b188f6a5d9ba598b3b3e0d80d7c20c1d)), closes [#1062](https://github.com/antares-sql/antares/issues/1062)
* **import:** handle custom icons during data import and ensure unique entries ([d95f465](https://github.com/antares-sql/antares/commit/d95f46548e6d0c985e774675e39b1e80f3801744))
* **MySQL:** import of mysqldump and mariadb-dump scripts ([3556acb](https://github.com/antares-sql/antares/commit/3556acbaa1fcc8c2c499046d50f5e2fd6c7fb663))
* **MySQL:** rename, reorder and single ALTER for table check changes ([096ca37](https://github.com/antares-sql/antares/commit/096ca3753e1ef5081ede765728b77df1c5eac132))
* **MySQL:** table checks of other tables with the same constraint name listed on MariaDB ([4d244b3](https://github.com/antares-sql/antares/commit/4d244b3ae8cf599150c782db036e1fc295a22ebe))
* **PostgreSQL:** import of pg_dump and pgAdmin plain dumps ([f8f6826](https://github.com/antares-sql/antares/commit/f8f6826c77d8fe2c4237253de2fec7c9ab9554f9))
* **schema diagram:** adjust SVG viewport transformation and background insertion ([c915e1d](https://github.com/antares-sql/antares/commit/c915e1df1095ee7670eecd101fe539046308914e))
* **TheSettingBar:** remove text-light class from setting bar icons ([a035dc7](https://github.com/antares-sql/antares/commit/a035dc7fd91f4b25f4e7058692408d53e0bf4d4d))
* **UI:** add bordered prop to QueryEditor for better visual distinction ([11a415f](https://github.com/antares-sql/antares/commit/11a415fbdc7ee8c099d7bc5daf0c8c2e0d729565))
* **UI:** adjust folder element styles for better alignment and visibility ([30367a7](https://github.com/antares-sql/antares/commit/30367a779964d1f88773be170130dd4f39a5c393))
* **UI:** edit JSONB, XML, TINYTEXT and CLOB cells in the editor modal ([3137008](https://github.com/antares-sql/antares/commit/3137008befa90fdb08fa3616bb183535dbf06c3b))
* **UI:** explorer and history search match plain text, case insensitive ([b9494b7](https://github.com/antares-sql/antares/commit/b9494b7d53a79004b30f62804da70e0604b2f4ef))
* **UI:** handle undefined table options in WorkspaceTabPropsTable and adjust actions panel styling ([e16f741](https://github.com/antares-sql/antares/commit/e16f741c9b7be245699c065b19bd34e1c7623681))
* **UI:** hide default focus ring for pointer input modality on context menu items ([c10ea32](https://github.com/antares-sql/antares/commit/c10ea32298c0133f19fea8649739b79066636d4b))
* **UI:** improve folder reveal behavior and scrolling in SettingBarConnectionsFolder ([92d9258](https://github.com/antares-sql/antares/commit/92d9258f45aaea7cbbbfb3efe0b62f146055564b))
* **UI:** insert rows dialog always focuses its first editable field ([c28f67b](https://github.com/antares-sql/antares/commit/c28f67b73782aa150c1da2737fe8d62b3e7a44d8))
* **UI:** no focus halo on setting bar icons after closing a dialog with the mouse ([a28a302](https://github.com/antares-sql/antares/commit/a28a302ff6a694b8ea98e9494ee9c86ec8b8386f))
* **UI:** no focus outline after mouse clicks and no autofocus on close buttons ([6438d85](https://github.com/antares-sql/antares/commit/6438d85ef299b1938d74fe603690706d55be351c))
* **UI:** prevent default focus ring on context menu when opened with mouse ([11ad05c](https://github.com/antares-sql/antares/commit/11ad05c246b4638381b3c9a8bac7e370dbb62fae))
* **UI:** remove unused notifications store and simplify error handling in SQL formatter ([9903d4e](https://github.com/antares-sql/antares/commit/9903d4e09c93cfd4c7f6a5a5b4cca1931dfdc477))
* **UI:** remove window and IPC listeners left behind by closed modals, tabs and workspaces ([f193be8](https://github.com/antares-sql/antares/commit/f193be8bcc76293a553f1dd918318a5528782cbf))
* **UI:** restore focus to grid after context menu interaction to maintain shortcut functionality ([2a7be8d](https://github.com/antares-sql/antares/commit/2a7be8d81236723911f3ef56062c46a7e1f4c6d4))
* **UI:** results grid keyboard trap and screen reader semantics ([653ce1b](https://github.com/antares-sql/antares/commit/653ce1b89318edcd46ce89d6db948ce2752fc99a))
* **UI:** show the position of each field in the indexes modal ([347ce1e](https://github.com/antares-sql/antares/commit/347ce1e355d5f3f5c2be2bdbda4b626746d096b1))
* **UI:** streamline tab shortcut handling and remove unused tab event listeners ([223a0af](https://github.com/antares-sql/antares/commit/223a0af4011f2a5c563e09ad21cae36063ee9074))


### Improvements

* **core:** faster and more reliable MySQL and PostgreSQL exports ([987735b](https://github.com/antares-sql/antares/commit/987735b9fabf4a486e196b4c7ce794b49652163a))
* **UI:** constant-time selected row lookups in the results grid ([a499267](https://github.com/antares-sql/antares/commit/a49926764a9c1f472b807a7aa3c9c11cc7964c26))

### [0.7.36-beta.2](https://github.com/antares-sql/antares/compare/v0.7.36-beta.1...v0.7.36-beta.2) (2026-11-22)


### Features

* **styles:** implement shape and border width tokens for consistent UI design ([9e3614b](https://github.com/antares-sql/antares/commit/9e3614b3b03fe89767430cf9d7fab1fc5d4fd19c))
* **UI:** browse and install themes from the gallery ([9ac03b3](https://github.com/antares-sql/antares/commit/9ac03b3b44c34a7a5a957eb2e7a7b225f72c0ba5))
* **UI:** installable themes with their own code editor colors ([9ce9d6c](https://github.com/antares-sql/antares/commit/9ce9d6c21ddee4eb9b8a72e0bbd83326b79a01d6))
* **UI:** interface text size setting ([93440b5](https://github.com/antares-sql/antares/commit/93440b55a858036a498d071dcbaf9ba808633446))
* **UI:** theme file format, token list and validation ([897cf8b](https://github.com/antares-sql/antares/commit/897cf8b4932e4121bfbd6673da5d6504a4d10543))
* **UI:** theme token for the placeholder color of inputs ([5e836ef](https://github.com/antares-sql/antares/commit/5e836eff502b421476e3ca32081f0d7b62fe4ef8)), closes [#bcc3](https://github.com/antares-sql/antares/issues/bcc3)
* **UI:** themes can remap the folder color palette and the default accent ([a3a868d](https://github.com/antares-sql/antares/commit/a3a868d09f7a2f9a254d274f22cd316a6440eaff))


### Bug Fixes

* **UI:** table refresh button sat higher than the other toolbar buttons ([29f750b](https://github.com/antares-sql/antares/commit/29f750bd9656a34f84f62334670c16107a4e2628))
* **UI:** theme card actions and text size selectors in the Themes settings ([e262455](https://github.com/antares-sql/antares/commit/e2624556b40d0f13f6b57ac6dc7b4633d0129ed5))
* **UI:** vertical alignment of the table refresh button ([5398a55](https://github.com/antares-sql/antares/commit/5398a556b154383b474da7c5c3e939f7232fe932))

### [0.7.36-beta.1](https://github.com/antares-sql/antares/compare/v0.7.36-beta.0...v0.7.36-beta.1) (2026-11-20)


### Features

* add Docker support for Linux builds with new scripts and configuration ([899ed49](https://github.com/antares-sql/antares/commit/899ed49addc9e48a606f87b7d3ce61eb425a2709))
* add SKILL.md for generating user-facing release notes from CHANGELOG.md ([bdd3585](https://github.com/antares-sql/antares/commit/bdd358527e2758d889f1bed69978ff3a521d059e))
* **core:** sample databases for the debug connections ([bb14bf7](https://github.com/antares-sql/antares/commit/bb14bf7b8b445536ffd197ae3704f7f42b404ad5))
* **core:** schema diagram with tables and foreign key relations ([58d9528](https://github.com/antares-sql/antares/commit/58d95289590d144fcda493b3e22a10ed68981f41))
* **core:** users management for MySQL, MariaDB, PostgreSQL and Firebird SQL ([9648cb1](https://github.com/antares-sql/antares/commit/9648cb1dd34028608c30bb7a9b1b98b352e9a129))
* **PostgreSQL:** user-defined types management ([1229dff](https://github.com/antares-sql/antares/commit/1229dff67d79cdef8f22df688f7f4469c1014958))
* **tests:** add querySplitter tests for PostgreSQL dollar quoting ([db12edc](https://github.com/antares-sql/antares/commit/db12edcc5e31d863bb79ad80aa92e41205a737a7))
* **UI:** Ace-compatible editor shortcuts that don't override the app ones ([d312655](https://github.com/antares-sql/antares/commit/d312655b2f8770c710420aa9f05d25b9bca1cb1e))
* **UI:** CodeMirror 6 for the text editor, with the Ace themes converted ([c59dd16](https://github.com/antares-sql/antares/commit/c59dd163809edb14b80ea816844ec6cf5683a376))
* **UI:** CodeMirror 6 query editor with per-engine SQL dialects ([23e71bc](https://github.com/antares-sql/antares/commit/23e71bc265f2d29dc46eeeda1d42caa525e8ca68))


### Bug Fixes

* **core:** keep BIGINT values beyond 2^53 exact in SQLite and Firebird, fixes [#997](https://github.com/antares-sql/antares/issues/997) ([aec3418](https://github.com/antares-sql/antares/commit/aec3418db8cdc1d45d595db79eb03c0278097280))
* **core:** keep every column of results with duplicate names, fixes [#634](https://github.com/antares-sql/antares/issues/634) [#975](https://github.com/antares-sql/antares/issues/975) ([8154168](https://github.com/antares-sql/antares/commit/8154168a538f0067c7e4a1424f4e300a431145c4))
* **core:** never replace the key of saved connections, fixes [#913](https://github.com/antares-sql/antares/issues/913) ([500c71c](https://github.com/antares-sql/antares/commit/500c71ce864e23f178ac0af614169911b5c208cf))
* **core:** recover connections closed while idle, fixes [#820](https://github.com/antares-sql/antares/issues/820) [#990](https://github.com/antares-sql/antares/issues/990) [#790](https://github.com/antares-sql/antares/issues/790) ([17a0921](https://github.com/antares-sql/antares/commit/17a0921cea2cdf9fe4532022e336eab9b4c21906))
* **core:** reliable sequential exports and imports, fixes [#970](https://github.com/antares-sql/antares/issues/970) [#841](https://github.com/antares-sql/antares/issues/841) [#1024](https://github.com/antares-sql/antares/issues/1024) [#897](https://github.com/antares-sql/antares/issues/897) ([bb0a6d1](https://github.com/antares-sql/antares/commit/bb0a6d199c9d698d6391614810d8764bf6f8c2ff))
* **core:** restore file path selection in file inputs after Electron 32 removed File.path ([718676c](https://github.com/antares-sql/antares/commit/718676c9505c3a5ac2e9c453f187c9723a91f9fa))
* **core:** split and clean query scripts without altering literals, fixes [#580](https://github.com/antares-sql/antares/issues/580) [#1025](https://github.com/antares-sql/antares/issues/1025) ([13ef918](https://github.com/antares-sql/antares/commit/13ef918a31e5b5c2f1cccbb8f207d8ef77fdfbcc))
* **core:** update and delete rows with binary primary keys, fixes [#1017](https://github.com/antares-sql/antares/issues/1017) ([61dde87](https://github.com/antares-sql/antares/commit/61dde870f863f6452e3f954e0928df2fa54e4cc2))
* disable charset option in sassOptions to prevent BOM issues in production output ([785dfcd](https://github.com/antares-sql/antares/commit/785dfcdbebc27ad0c6a363327084efe95a6c1903))
* **docs:** update README for clarity and completeness, enhancing feature descriptions ([36f74f9](https://github.com/antares-sql/antares/commit/36f74f9306b032cd403624df3c76e7910c2667cc))
* **Firebird SQL:** tables missing from the explorer on old database formats, fixes [#856](https://github.com/antares-sql/antares/issues/856) ([d788908](https://github.com/antares-sql/antares/commit/d788908418e5fcba06989dfb714a5293c9481ffb))
* **MySQL:** keep column CHECK constraints when altering columns, fixes [#757](https://github.com/antares-sql/antares/issues/757) ([3bc0461](https://github.com/antares-sql/antares/commit/3bc04619176a90670db59293ab548abf5497c7cd))
* **MySQL:** keep the scale of decimal routine parameters and return types, fixes [#955](https://github.com/antares-sql/antares/issues/955) ([2d1a9ff](https://github.com/antares-sql/antares/commit/2d1a9ff3413eed4fc96425e65e5553915f62ecaa))
* **MySQL:** show every result set returned by stored procedures, fixes [#1040](https://github.com/antares-sql/antares/issues/1040) ([89ecd9f](https://github.com/antares-sql/antares/commit/89ecd9f92d29a7a8bec195f8cd10f85e93ffb322))
* **PostgreSQL:** alter tables with columns of custom types, fixes [#979](https://github.com/antares-sql/antares/issues/979) ([36da461](https://github.com/antares-sql/antares/commit/36da4619a3639dbfd36844dad4bd981212648fca))
* **PostgreSQL:** highlight dollar-quoted routine bodies as SQL ([ea9a334](https://github.com/antares-sql/antares/commit/ea9a334586b580557a081b0c7cb6253230a989cf))
* **PostgreSQL:** show the parameters of stored procedures, fixes [#984](https://github.com/antares-sql/antares/issues/984) ([c478846](https://github.com/antares-sql/antares/commit/c478846f6e60218e5116c72c94585c7cb0adc87e))
* **PostgreSQL:** update pg driver to stop crashes on unexpected server messages, fixes [#861](https://github.com/antares-sql/antares/issues/861) ([7938745](https://github.com/antares-sql/antares/commit/7938745f1adc48e1a08150a7c3822307a6431fd8))
* **SQLite:** keep AUTOINCREMENT columns and counter when altering tables, fixes [#821](https://github.com/antares-sql/antares/issues/821) ([7580baf](https://github.com/antares-sql/antares/commit/7580bafd31846b67021ff25730cf86273a6ed22c))
* **SQLite:** numeric dates shown and copied as bogus 1970 dates, fixes [#667](https://github.com/antares-sql/antares/issues/667) ([f6a5361](https://github.com/antares-sql/antares/commit/f6a536191063e90c6ace41cf93dbe2b3a53688d5))
* **SQLite:** quote column names in row inserts, updates, deletes and sorting, fixes [#892](https://github.com/antares-sql/antares/issues/892) ([a4d8937](https://github.com/antares-sql/antares/commit/a4d89378c309b502c65c1316a9a0b649f3ce7b0e))
* **UI:** connection folders out of sync with the saved order, fixes [#823](https://github.com/antares-sql/antares/issues/823) ([c813e1b](https://github.com/antares-sql/antares/commit/c813e1bb76fb9455e10e3a1123016ca9f9443d84))
* **UI:** create composite primary keys from the field context menu, fixes [#742](https://github.com/antares-sql/antares/issues/742) ([2212fb9](https://github.com/antares-sql/antares/commit/2212fb983bc5c19fd6e3a76ec406b9bedc5bf6bc))
* **UI:** database switch ignored on connections saved without a database, fixes [#781](https://github.com/antares-sql/antares/issues/781) ([5036a87](https://github.com/antares-sql/antares/commit/5036a872162a96eaca41278893f5c049894f2946))
* **UI:** edited cells not refreshed in results of queries with table aliases, fixes [#637](https://github.com/antares-sql/antares/issues/637) ([fc052d4](https://github.com/antares-sql/antares/commit/fc052d427af02d0d74d776378b9311343722633f))
* **UI:** element search filter kept after reconnecting with an empty input, fixes [#1042](https://github.com/antares-sql/antares/issues/1042) ([47c76e9](https://github.com/antares-sql/antares/commit/47c76e92eaf867113e3eec333d678aa12582d4e0))
* **UI:** query file saved message shown when the file was not written, fixes [#844](https://github.com/antares-sql/antares/issues/844) ([9b94bfb](https://github.com/antares-sql/antares/commit/9b94bfb0718c43c58647273e43d0cf6e7f6f956d))
* **UI:** underscores clipped in the query editor on Linux, fixes [#888](https://github.com/antares-sql/antares/issues/888) ([c043fcf](https://github.com/antares-sql/antares/commit/c043fcfe7a803583b5b697c7b91bbde5075a3e7b))
* update architecture targets to remove armv7l for deb and AppImage builds ([3c85f6b](https://github.com/antares-sql/antares/commit/3c85f6b28205df46bf5d49ec695c15bd2918b8a2))

### [0.7.36-beta.0](https://github.com/antares-sql/antares/compare/v0.7.35...v0.7.36-beta.0) (2026-11-18)


### Features

* add 'run query at cursor' shortcut and functionality ([d46319d](https://github.com/antares-sql/antares/commit/d46319d6dfd96ca0fc6aff6984fea3b6e2675e87))
* add per-connection option to show table size in MySQL/MariaDB ([f1ad164](https://github.com/antares-sql/antares/commit/f1ad1646cb8d12dfd86923d7c161c59f77f769e6))
* **appDriver:** add script to drive the Antares app for testing and manual checks ([ecfc1be](https://github.com/antares-sql/antares/commit/ecfc1be77419bdcc08394aebda776f200b1cabb6))
* **debug:** implement debug connections for test databases and add UI support ([82bc3a1](https://github.com/antares-sql/antares/commit/82bc3a1312fd4d560e4eb9b41d3a35da8a7ebf9f))
* **i18n:** add Polish (pl-PL) translation ([4a8cd5c](https://github.com/antares-sql/antares/commit/4a8cd5c3c93b017cbe2b41796641e9ab0325ee13))
* implement DDL generators for MySQL, PostgreSQL, and SQLite ([001277b](https://github.com/antares-sql/antares/commit/001277b86f13f8cf3bf5bfcb76f589b7c88245be))
* implement formatValue utility for SQL literals and enhance dialect handling ([6051374](https://github.com/antares-sql/antares/commit/60513748b53cbfae05cec195b6d3edc4697eb66b))
* navigate to foreign key reference ([323d696](https://github.com/antares-sql/antares/commit/323d6962bf7583d9394992163294d4815566d5ba))
* Refactor database connection management and introduce SSH tunneling support ([1e3e761](https://github.com/antares-sql/antares/commit/1e3e761c6a9b9fe6045bd99853097c0bb61597c9))
* **scratchpad:** name saved queries ([2756bff](https://github.com/antares-sql/antares/commit/2756bff561f1e7549a519ee939afbe5f0bba4642))
* **tests:** add fixtures and tests for query builder and SQL generation ([ec2a078](https://github.com/antares-sql/antares/commit/ec2a07881fad07237ee9728035a2be3663c238eb))
* **tests:** add offline client and raw query recorder for introspection fixtures ([2517067](https://github.com/antares-sql/antares/commit/251706727467185aa26db27e878f61fa8c3d5337))


### Bug Fixes

* **core:** back up unreadable connections store before clearing it ([53f347c](https://github.com/antares-sql/antares/commit/53f347cea5ea23fcf530aa0b3de14f68a4ef7e34))
* CR fixes ([8a450a6](https://github.com/antares-sql/antares/commit/8a450a6eee75618b4cd8023b857e1fd59efbe1b2))
* missing saved connection ([715c7e9](https://github.com/antares-sql/antares/commit/715c7e97b1155e10ba5ad2293ccf83d3761d165c))
* **MySQL:** alter table with a single statement and minimal reordering ([0276548](https://github.com/antares-sql/antares/commit/02765486367d7372713b0f9fe65acb87e3c8e66c)), closes [#991](https://github.com/antares-sql/antares/issues/991)
* **MySQL:** update getCollations to handle null values for charset and compiled/default fields ([19a8720](https://github.com/antares-sql/antares/commit/19a8720c13e64e7fd6e40a43b35316331af11f42))
* PostgreSQL dollar-tag detection inside quoted strings ([7e28b6c](https://github.com/antares-sql/antares/commit/7e28b6c111ab730ce2d567c45699fe704c19bebf))
* update dependencies and improve tsconfig formatting ([aaee00f](https://github.com/antares-sql/antares/commit/aaee00fe1c5969c14bd61298ba215b1cb1982ee5))
* update native module handling and remove cpu-features dependency ([fa20be9](https://github.com/antares-sql/antares/commit/fa20be93be93fdd495032c51859aec6e402d95a9))

### [0.7.35](https://github.com/antares-sql/antares/compare/v0.7.35-beta.1...v0.7.35) (2025-06-17)

### [0.7.35-beta.1](https://github.com/antares-sql/antares/compare/v0.7.35-beta.0...v0.7.35-beta.1) (2025-04-28)


### Bug Fixes

* handle id type correctly in update-table-cell where clause, fixes [#974](https://github.com/antares-sql/antares/issues/974) ([8f84892](https://github.com/antares-sql/antares/commit/8f84892f079e5eb56c69170eb4f7bbbebd1fda72))
* if webcontents with id 1 not found use first webcontents ([b3cf201](https://github.com/antares-sql/antares/commit/b3cf20101b938a4b47c454c7a94b32b3820bce8e))
* improve SQL parameter escaping in update-table-cell, ensuring correct handling of id types ([994aa69](https://github.com/antares-sql/antares/commit/994aa69fd00afc7e24e593b1a6c6667535e090c2))
* **MySQL:** handle absence of CHECK_CONSTRAINTS table, fixes [#981](https://github.com/antares-sql/antares/issues/981) ([86f5052](https://github.com/antares-sql/antares/commit/86f50521d05da0afdc9506d74e6ab007e2ae0a84))

### [0.7.35-beta.0](https://github.com/antares-sql/antares/compare/v0.7.34...v0.7.35-beta.0) (2025-04-04)


### Bug Fixes

* custom connection icon disappears during connection, fixes [#939](https://github.com/antares-sql/antares/issues/939) ([1d1be55](https://github.com/antares-sql/antares/commit/1d1be55d3d4ea621364c37e75de616046371feeb))
* escape SQL parameters in update and delete for where clauses, fixes [#964](https://github.com/antares-sql/antares/issues/964) ([ba63b04](https://github.com/antares-sql/antares/commit/ba63b049a3a059e77256141dc7b761efbbbf8c1e))
* improved handling of query comments, fixes [#963](https://github.com/antares-sql/antares/issues/963) and [#580](https://github.com/antares-sql/antares/issues/580) ([d912faa](https://github.com/antares-sql/antares/commit/d912faa85042219315c9c5658d7f20fda560af44))
* use custom elements wrapper for foreign column and description in query ([973b0fc](https://github.com/antares-sql/antares/commit/973b0fc4be1dac25757e430e4520d6fc2212f93b))


### Improvements

* **translation:** update Spanish translations, closes [#962](https://github.com/antares-sql/antares/issues/962) ([acea18e](https://github.com/antares-sql/antares/commit/acea18e6f061adab7e79d1249e0e68555a620db5))

### [0.7.34](https://github.com/antares-sql/antares/compare/v0.7.33...v0.7.34) (2025-02-14)


### Bug Fixes

* issue with some SSH connections, definitely ([eb706c3](https://github.com/antares-sql/antares/commit/eb706c3e51e9cb7577febd291a33594c0650a34a))

### [0.7.33](https://github.com/antares-sql/antares/compare/v0.7.32...v0.7.33) (2025-02-14)


### Bug Fixes

* issue with some SSH connections, fixes [#947](https://github.com/antares-sql/antares/issues/947) ([3129bf4](https://github.com/antares-sql/antares/commit/3129bf4baa5e72b1d79df986605fd5fad1dce291))

### [0.7.32](https://github.com/antares-sql/antares/compare/v0.7.31...v0.7.32) (2025-02-14)


### Bug Fixes

* black background with light theme, fixes [#945](https://github.com/antares-sql/antares/issues/945) ([1d7053c](https://github.com/antares-sql/antares/commit/1d7053ce032efec8377d9500f2e24618f6381ab4))
* enhance SVG support in connection customization, fixes [#939](https://github.com/antares-sql/antares/issues/939) ([49a3589](https://github.com/antares-sql/antares/commit/49a3589536d2e75a14125be7b874e29b60fb56c4))
* improve error handling in SSH connection ([704f708](https://github.com/antares-sql/antares/commit/704f70819b21a42194d8f68cf9b58ba337f1ada7))
* **PostgreSQL:** error with materialized view tabs ([41e797f](https://github.com/antares-sql/antares/commit/41e797f9e27db66370d3ae7750c057f708af76f9))

### [0.7.31](https://github.com/antares-sql/antares/compare/v0.7.31-beta.5...v0.7.31) (2025-02-11)

### [0.7.31-beta.5](https://github.com/antares-sql/antares/compare/v0.7.31-beta.4...v0.7.31-beta.5) (2025-02-09)


### Bug Fixes

* **devtoolsInstaller:** improve file path handling and increase chromium version ([7595e89](https://github.com/antares-sql/antares/commit/7595e892238d2a93c454e9c1f236915fb458eed1))
* improve BLOB primary fields management, fixes [#938](https://github.com/antares-sql/antares/issues/938) ([72f8d42](https://github.com/antares-sql/antares/commit/72f8d4249f7f587d3e92b46cf7709ddab42107d4))
* **Linux:** restored AppImage auto updates ([0479e53](https://github.com/antares-sql/antares/commit/0479e5307c9a9d5f791e1c61fa772d331f6f7f1f))
* replace 'this.addNotification' with 'addNotification' in useResultTables.ts ([580bef7](https://github.com/antares-sql/antares/commit/580bef76ba390fc85df0892265f31392b80301bd))
* unable to delete rows from context menu ([0f93d70](https://github.com/antares-sql/antares/commit/0f93d70417871f02f9f64f203f6654fa1bf2004b))


### Improvements

* improve button styles of notes ([48cfa67](https://github.com/antares-sql/antares/commit/48cfa67889bd83228c109b7966c4acea4e542fc6))
* **MySQL:** long loading in table settings when no checks present ([9cda38e](https://github.com/antares-sql/antares/commit/9cda38e9d10e3000473863560d8be8f426a5ed17))

### [0.7.31-beta.4](https://github.com/antares-sql/antares/compare/v0.7.31-beta.3...v0.7.31-beta.4) (2025-01-31)


### Bug Fixes

* **Linux:** missing window management icons ([d34e56a](https://github.com/antares-sql/antares/commit/d34e56a517784dea16a7a53bc2249072a3b96596))

### [0.7.31-beta.3](https://github.com/antares-sql/antares/compare/v0.7.31-beta.2...v0.7.31-beta.3) (2025-01-31)


### Features

* implement a better query splitter for SQL queries, fixes [#926](https://github.com/antares-sql/antares/issues/926) ([96ae09f](https://github.com/antares-sql/antares/commit/96ae09fecad0c1fc8926d5dcf64cc779abe5ed49))
* **Linux:** update title bar for better Linux experience ([8e54f7b](https://github.com/antares-sql/antares/commit/8e54f7b80135768a33934bc9336239dee38401a5))


### Bug Fixes

* **MySQL:** adjust utf8mb3 encoding to resolve compatibility issue, fixes [#646](https://github.com/antares-sql/antares/issues/646) ([27387f1](https://github.com/antares-sql/antares/commit/27387f18a107fc6c09afec5f85134496ce764355))

### [0.7.31-beta.2](https://github.com/antares-sql/antares/compare/v0.7.31-beta.1...v0.7.31-beta.2) (2025-01-30)


### Features

* add developer tools and refresh buttons to console in development mode ([592d7b3](https://github.com/antares-sql/antares/commit/592d7b35170f8437ebc15221c97985e889fccb40))


### Bug Fixes

* fail to fill cell to datetime column(Postgre) fixes [#924](https://github.com/antares-sql/antares/issues/924) ([d3d7ab3](https://github.com/antares-sql/antares/commit/d3d7ab38c029fc5ec23767c6c86c49a96e4e329c))
* reorder condition when format the update data ([e493db5](https://github.com/antares-sql/antares/commit/e493db5112478ff121e4e77f69c21747c5d2e032))

### [0.7.31-beta.1](https://github.com/antares-sql/antares/compare/v0.7.31-beta.0...v0.7.31-beta.1) (2025-01-22)


### Features

* zoom in/out and fullscreen shortcuts ([47ac729](https://github.com/antares-sql/antares/commit/47ac729d2f5cced2c503358f7d45a1795f232a20))


### Bug Fixes

* cannot update column value with composite primary key and JSON column, fixes [#916](https://github.com/antares-sql/antares/issues/916) ([0029967](https://github.com/antares-sql/antares/commit/002996761997444ff689bf2384dae64ccb9ef8f7))
* fail to duplicate JSON row ([507dc7d](https://github.com/antares-sql/antares/commit/507dc7d55b342240bf18fd58e6bc71709e8e33a0))
* saved connections lost opening a second window after first app run ([4a2b592](https://github.com/antares-sql/antares/commit/4a2b5926f4783d0b9b1e28485e9293a25ddd31f3))


### Improvements

* **translation:** update spanish translation ([d3ae45e](https://github.com/antares-sql/antares/commit/d3ae45ec94b3538e84ac3013b285034caea695cf))

### [0.7.31-beta.0](https://github.com/antares-sql/antares/compare/v0.7.30...v0.7.31-beta.0) (2025-01-06)


### Features

* **language:** add uzbek language support ([fb9c258](https://github.com/antares-sql/antares/commit/fb9c258cc10e4d85242ca533a66a95f4101d472c))


### Bug Fixes

* prevent delete confirmation modal from triggering on non-delete key presses, fixes [#906](https://github.com/antares-sql/antares/issues/906) ([8de99da](https://github.com/antares-sql/antares/commit/8de99dae7b6eb72bd6833c607d3c3a5db9508ebb))

### [0.7.30](https://github.com/antares-sql/antares/compare/v0.7.30-beta.1...v0.7.30) (2024-12-04)


### Bug Fixes

* issue saving queries as file ([a54b8d7](https://github.com/antares-sql/antares/commit/a54b8d719c6454500b885050c9ce6feaf7cfae1f))

### [0.7.30-beta.1](https://github.com/antares-sql/antares/compare/v0.7.30-beta.0...v0.7.30-beta.1) (2024-11-15)


### Bug Fixes

* missing support check for table check features ([2ee9cfc](https://github.com/antares-sql/antares/commit/2ee9cfcf0bbcf86e8a194d2eff78801300ce7cb3))


### Improvements

* **PostgreSQL:** improved support of connection strings, closes [#893](https://github.com/antares-sql/antares/issues/893) ([f0d312f](https://github.com/antares-sql/antares/commit/f0d312fb59fd98d6e4501bc407959b91eb0650f2))

### [0.7.30-beta.0](https://github.com/antares-sql/antares/compare/v0.7.29...v0.7.30-beta.0) (2024-10-25)


### Features

* **MySQL:** check constraints management support ([6365e07](https://github.com/antares-sql/antares/commit/6365e075349e00caa1454cce862e918f2069878f))


### Bug Fixes

* incorrect behavior in sorting tables with null/empty values, fixes [#883](https://github.com/antares-sql/antares/issues/883) ([b6c5dff](https://github.com/antares-sql/antares/commit/b6c5dff15c165261e9a11a389ed415e59c7b7628))
* incorrect behavior sorting tables with numeric values ([60e1e59](https://github.com/antares-sql/antares/commit/60e1e595057c3ba7f36e0f829dba11b470e1069b))
* **MySQL:** routines do not return results, fixes [#885](https://github.com/antares-sql/antares/issues/885) ([dba490f](https://github.com/antares-sql/antares/commit/dba490f22634f87d3af5a3a4c0866fc3095c9842))


### Improvements

* added more notifications in debug console ([dfa7cf9](https://github.com/antares-sql/antares/commit/dfa7cf9905a4d0a79eaed823a14477574b329dfa))

### [0.7.29](https://github.com/antares-sql/antares/compare/v0.7.29-beta.3...v0.7.29) (2024-10-14)

### [0.7.29-beta.3](https://github.com/antares-sql/antares/compare/v0.7.29-beta.2...v0.7.29-beta.3) (2024-10-08)


### Features

* **translation:** add hebrew translation, closes [#878](https://github.com/antares-sql/antares/issues/878) ([2f3f5de](https://github.com/antares-sql/antares/commit/2f3f5de8d6b02cfbf5217adfcb09a61e13d1e901))


### Improvements

* **MySQL:** made some common errors related to corrupted tables non-blocking, closes [#877](https://github.com/antares-sql/antares/issues/877) ([9a0ad80](https://github.com/antares-sql/antares/commit/9a0ad80bb55f84bd6c90cc1e9b63b33512d336a8))

### [0.7.29-beta.2](https://github.com/antares-sql/antares/compare/v0.7.29-beta.1...v0.7.29-beta.2) (2024-10-02)


### Features

* **UI:** new context menu and some minor improvements to query tabs, closes [#867](https://github.com/antares-sql/antares/issues/867) ([14aeebe](https://github.com/antares-sql/antares/commit/14aeebed9cd8e475548f5e0ade105f4b11954cb2))


### Bug Fixes

* **MySQL:** incorrect representation of the DATE if the year is prior to 1900, fixes [#860](https://github.com/antares-sql/antares/issues/860) ([7969294](https://github.com/antares-sql/antares/commit/7969294a93a51861c57d4396c7a0d89ecc7e8a84))
* **MySQL:** missing exported values for DEFAULT_GENERATED table fields, fixes [#854](https://github.com/antares-sql/antares/issues/854) ([2cda4a1](https://github.com/antares-sql/antares/commit/2cda4a1fa1c80f3567e160caf0b93bc19d76fbaa))
* **PostgreSQL:** error changing the comment for a specific table name ([eb749f0](https://github.com/antares-sql/antares/commit/eb749f0f66bf6547053e30b1503c8b2990ae5950))
* **PostgreSQL:** unable to change table comment to empty ([d78e59d](https://github.com/antares-sql/antares/commit/d78e59dd0910d3ea6ec5183a8748420b2db57050))

### [0.7.29-beta.1](https://github.com/antares-sql/antares/compare/v0.7.29-beta.0...v0.7.29-beta.1) (2024-09-28)


### Features

* **PostgreSQL:** table and field comments ([ebd1a75](https://github.com/antares-sql/antares/commit/ebd1a7544594eb4498560cc64de4b94146ee8439))
* **translation:** traditional chinese translation, closes [#869](https://github.com/antares-sql/antares/issues/869) ([b70ed12](https://github.com/antares-sql/antares/commit/b70ed124eb753091a6afe637d75e59ee9771c8eb))

### [0.7.29-beta.0](https://github.com/antares-sql/antares/compare/v0.7.28...v0.7.29-beta.0) (2024-09-23)


### Features

* cancel button when waiting to connect database, closes [#830](https://github.com/antares-sql/antares/issues/830) ([b6a7124](https://github.com/antares-sql/antares/commit/b6a7124f33397a2ae7da654b5867f6982ac5810e))
* update czech translation ([0506b65](https://github.com/antares-sql/antares/commit/0506b653d74d8cd5e848bc2ec4d29d4b0247c880))


### Bug Fixes

* mismatch between table field columns and results with duplicate fields, fixes [#848](https://github.com/antares-sql/antares/issues/848) ([da8cc39](https://github.com/antares-sql/antares/commit/da8cc39157a4b507d3d377ee1e888b8f8a52b7c5))


### Improvements

* **UI:** hide edit/delete functions in readonly mode ([37d44c9](https://github.com/antares-sql/antares/commit/37d44c95ee559f3ee1345e91fca5e2c1e86c5fbf))

### [0.7.28](https://github.com/antares-sql/antares/compare/v0.7.28-beta.0...v0.7.28) (2024-08-20)

### [0.7.28-beta.0](https://github.com/antares-sql/antares/compare/v0.7.27...v0.7.28-beta.0) (2024-08-06)


### Features

* add missing Dutch strings ([e794d20](https://github.com/antares-sql/antares/commit/e794d207ad75e0f5380f57df579912893e5edb6a))
* **translation:** Add more faker translations ([74e97e6](https://github.com/antares-sql/antares/commit/74e97e660df089ed8273565942118e112f6b3220))


### Bug Fixes

* disabled column sort during loadings ([72bacde](https://github.com/antares-sql/antares/commit/72bacdeabf833880482a839c4735505573d33bdc))
* html tags searching in history or saved queries, fixes [#847](https://github.com/antares-sql/antares/issues/847) ([6cb21ff](https://github.com/antares-sql/antares/commit/6cb21ff7926c74469b421c47b434612b3894b4c2))
* **PostgreSQL:** issue exporting tables with primary keys ([c434855](https://github.com/antares-sql/antares/commit/c434855879de16f83e17784e38e931decdd94873))
* **PostgreSQL:** wrong export formato of JSON fields ([8e7965a](https://github.com/antares-sql/antares/commit/8e7965a0f94a17ed73d5c8913f66e4e9cf0b11c7))
* **translation:** Spelling error ([f5d236b](https://github.com/antares-sql/antares/commit/f5d236b521a3534754de0b1031513f8eb83b3cc0))
* wrong password message importing app data ([ba0ffcc](https://github.com/antares-sql/antares/commit/ba0ffcc6f56c5506c1768c05d43bb07f7b090a68))

### [0.7.27](https://github.com/antares-sql/antares/compare/v0.7.26...v0.7.27) (2024-07-16)


### Bug Fixes

* issue with new console and languages different than english, fixes [#837](https://github.com/antares-sql/antares/issues/837) ([59f7d3c](https://github.com/antares-sql/antares/commit/59f7d3c67083ac7e32bd29c9b7e6e044f2060c2f))

### [0.7.26](https://github.com/antares-sql/antares/compare/v0.7.26-beta.1...v0.7.26) (2024-07-15)

### [0.7.26-beta.1](https://github.com/antares-sql/antares/compare/v0.7.26-beta.0...v0.7.26-beta.1) (2024-07-11)


### Features

* custom SVG icons for connections, closes [#663](https://github.com/antares-sql/antares/issues/663) ([171b6f9](https://github.com/antares-sql/antares/commit/171b6f924acc7d7696f4f850a704af0baf616b87))


### Bug Fixes

* table name in column list on export as SQL features, fixes [#822](https://github.com/antares-sql/antares/issues/822) ([f7419d8](https://github.com/antares-sql/antares/commit/f7419d8e9c4fe8ea80dbf9b2612ff44a66f50365))

### [0.7.26-beta.0](https://github.com/antares-sql/antares/compare/v0.7.25...v0.7.26-beta.0) (2024-07-01)


### Features

* in-app debug console, closes [#824](https://github.com/antares-sql/antares/issues/824) ([3e223b4](https://github.com/antares-sql/antares/commit/3e223b475ea57b24a6782feeabecad9c5596e271))


### Bug Fixes

* **PostgreSQL:** issue with ssl enabled and connection strings, fixes [#786](https://github.com/antares-sql/antares/issues/786) ([4a38656](https://github.com/antares-sql/antares/commit/4a38656b7e1094d3a9df28ce263c272f2014adb7))


### Improvements

* **UI:** improved all connections modal, closes [#761](https://github.com/antares-sql/antares/issues/761) ([25b7ae5](https://github.com/antares-sql/antares/commit/25b7ae57c6a4be9e825dddc7a52a49b67e03771b))

### [0.7.25](https://github.com/antares-sql/antares/compare/v0.7.25-beta.2...v0.7.25) (2024-06-19)

### [0.7.25-beta.2](https://github.com/antares-sql/antares/compare/v0.7.25-beta.1...v0.7.25-beta.2) (2024-06-16)


### Features

* **PostgreSQL:** support to materialized views, closes [#804](https://github.com/antares-sql/antares/issues/804) ([0b9898f](https://github.com/antares-sql/antares/commit/0b9898f3e714d2cb24d100f55dd3858a644de162))


### Improvements

* **UI:** views grouped in folders ([a973ec3](https://github.com/antares-sql/antares/commit/a973ec3c60398cb16685a4f991c43ec4ee74c986))

### [0.7.25-beta.1](https://github.com/antares-sql/antares/compare/v0.7.25-beta.0...v0.7.25-beta.1) (2024-06-08)


### Bug Fixes

* issue switching table after using a filter, fixes[#691](https://github.com/antares-sql/antares/issues/691) ([4a1697d](https://github.com/antares-sql/antares/commit/4a1697d63351b9990efff5804b95d92ac2fc9783))

### [0.7.25-beta.0](https://github.com/antares-sql/antares/compare/v0.7.24...v0.7.25-beta.0) (2024-05-26)


### Features

* update japanese translation ([bb3c87b](https://github.com/antares-sql/antares/commit/bb3c87b2cf6fa38e3cfb68317c02aa350aae7887))


### Bug Fixes

* missing resizebars on mouse over ([25123e3](https://github.com/antares-sql/antares/commit/25123e34ef860d8bf019c496097e68e0101c9ab9))
* **PostgreSQL:** unable to search for databases, fixes [#798](https://github.com/antares-sql/antares/issues/798) ([d1bb50b](https://github.com/antares-sql/antares/commit/d1bb50b2bb48d3445080990c28fdc656cf27a6d3))

### [0.7.24](https://github.com/antares-sql/antares/compare/v0.7.24-beta.1...v0.7.24) (2024-05-03)


### Bug Fixes

* missing accent color change ([09c274a](https://github.com/antares-sql/antares/commit/09c274a724b5020efc650aaf7eecb2404343a6fc))

### [0.7.24-beta.1](https://github.com/antares-sql/antares/compare/v0.7.24-beta.0...v0.7.24-beta.1) (2024-04-30)


### Features

* accent color based on folder color, closes [#762](https://github.com/antares-sql/antares/issues/762) ([058fc2f](https://github.com/antares-sql/antares/commit/058fc2fc0b34cde5aa19233a4a999ef3624dae71))


### Bug Fixes

* **PostgreSQL:** better handle connection errors, should fix [#794](https://github.com/antares-sql/antares/issues/794) ([33bbc0e](https://github.com/antares-sql/antares/commit/33bbc0e7e6be370c944e979a34ab2cb19562d1e3))
* **PostgreSQL:** issue with similar tabs on differend databases ([23c59b4](https://github.com/antares-sql/antares/commit/23c59b4d4e8f250acad75f54d157c7c162e1c4f8))


### Improvements

* **UI:** hide "insert row" button in read-only mode, closes [#695](https://github.com/antares-sql/antares/issues/695) ([6600197](https://github.com/antares-sql/antares/commit/6600197b8286ced4c79378883594d21e69a83d8c))
* **UI:** improvements on light theme ([ece2ee0](https://github.com/antares-sql/antares/commit/ece2ee05cc90a58c1926e882e3ccf4f057f02d68))

### [0.7.24-beta.0](https://github.com/antares-sql/antares/compare/v0.7.23...v0.7.24-beta.0) (2024-04-12)


### Features

* add shortcut open,save, and save as file ([6b56c60](https://github.com/antares-sql/antares/commit/6b56c60b68647bc7182548a137cccc3413e3fbd5))
* add translation for  open,save, and save as file ([f7204dc](https://github.com/antares-sql/antares/commit/f7204dc0ae721534eaefbde097d1c26c1d72ad41))
* open,save, and save as file in query tab ([c1e58eb](https://github.com/antares-sql/antares/commit/c1e58eb695de78fbf1d2b26c608692f0962373df))
* unsaved file reminder closing file tabs ([8d8650f](https://github.com/antares-sql/antares/commit/8d8650fbe76c79fd66be857d049b3baaa9ab1f9f))


### Bug Fixes

* **translation:** missing translation for "Open notes" shortcut ([0565ae1](https://github.com/antares-sql/antares/commit/0565ae12042901b9d67fe3e0ea269562ec444994))

### [0.7.23](https://github.com/antares-sql/antares/compare/v0.7.23-beta.1...v0.7.23) (2024-04-07)

### [0.7.23-beta.1](https://github.com/antares-sql/antares/compare/v0.7.23-beta.0...v0.7.23-beta.1) (2024-04-02)


### Features

* add the page reference in the export file name, closes [#772](https://github.com/antares-sql/antares/issues/772) ([2064294](https://github.com/antares-sql/antares/commit/2064294119ed9dfab2a9968dfb5b35d52e2ae03b))
* move connections out of folder from context menu, related to [#773](https://github.com/antares-sql/antares/issues/773) ([62e3115](https://github.com/antares-sql/antares/commit/62e311586073ae7ee4896305198c7168f637c1af))
* move connections to folders from context menu, related to [#773](https://github.com/antares-sql/antares/issues/773) ([9aef287](https://github.com/antares-sql/antares/commit/9aef287a983754158cdbdc9b2a72db9ab82f76c8))


### Bug Fixes

* bad format of timestamp fields on CSV export, fixes 776 ([65ec4c5](https://github.com/antares-sql/antares/commit/65ec4c5da6187a7ab2dfff59326cd12bfa788c3b))

### [0.7.23-beta.0](https://github.com/antares-sql/antares/compare/v0.7.22...v0.7.23-beta.0) (2024-03-21)


### Bug Fixes

* CSV export does not escape strings when needed, fixes [#770](https://github.com/antares-sql/antares/issues/770) ([dd5b417](https://github.com/antares-sql/antares/commit/dd5b41716a10cf9500f2c611b232f5b5b0756a68))
* query result sort not working with aliased tables, fixes [#765](https://github.com/antares-sql/antares/issues/765) ([de9dac3](https://github.com/antares-sql/antares/commit/de9dac3e8abf3b3261f8c54c88cf2386a5be2207))
* shortcut not working on mac os ([0bb5ced](https://github.com/antares-sql/antares/commit/0bb5cedda6a67ccbeea8c127b799f533395101a2))

### [0.7.22](https://github.com/antares-sql/antares/compare/v0.7.22-beta.2...v0.7.22) (2024-02-26)


### Bug Fixes

* delete record modal pressing del when editing a field, fixes [#767](https://github.com/antares-sql/antares/issues/767) ([586f901](https://github.com/antares-sql/antares/commit/586f901bae9a80c0e53ac1d804cbae3f05e26d8e))

### [0.7.22-beta.2](https://github.com/antares-sql/antares/compare/v0.7.22-beta.1...v0.7.22-beta.2) (2024-02-18)


### Features

* **MySQL:** option to enable single connection mode ([d3f71e6](https://github.com/antares-sql/antares/commit/d3f71e65cef88838f03f95a4b34e197fb61878f8))

### [0.7.22-beta.1](https://github.com/antares-sql/antares/compare/v0.7.22-beta.0...v0.7.22-beta.1) (2024-02-12)


### Features

* update dutch translation + fix spelling mistake ([30ada13](https://github.com/antares-sql/antares/commit/30ada13663e88f89beb3dd7291010837059585d5))


### Bug Fixes

* some issues related to previous commit ([259d051](https://github.com/antares-sql/antares/commit/259d051a21e334496d3a52b662f1855ba9a9046d))
* unable to edit tables containing SET fields, fixes [#755](https://github.com/antares-sql/antares/issues/755) ([d698f27](https://github.com/antares-sql/antares/commit/d698f2798a2423f86e6d786dd3ab80439b372a08))


### Improvements

* **MySQL:** improvements in connection handling ([876d5ea](https://github.com/antares-sql/antares/commit/876d5ea48185334e9e2fc981c4282a9c42d22b10))

### [0.7.22-beta.0](https://github.com/antares-sql/antares/compare/v0.7.21...v0.7.22-beta.0) (2024-02-04)


### Features

* **UI:** resizable textarea in new/edito note, closes [#747](https://github.com/antares-sql/antares/issues/747) ([1a0c5da](https://github.com/antares-sql/antares/commit/1a0c5da2f14b99d6f5581b2bf6e916d67d097245))


### Improvements

* **UI:** improved notes, fixes [#746](https://github.com/antares-sql/antares/issues/746) ([bb36e98](https://github.com/antares-sql/antares/commit/bb36e98bebc5e1e55735e98d272428df2ab682e8))

### [0.7.21](https://github.com/antares-sql/antares/compare/v0.7.21-beta.1...v0.7.21) (2024-01-13)


### Features

* **SQLite:** enable schema reloat button on sidebar ([20b2734](https://github.com/antares-sql/antares/commit/20b27343cd95998bd83403b7556ea35fcad9fa1b))


### Bug Fixes

* **SQLite:** unable to change integer fields length to 0, fixes [#732](https://github.com/antares-sql/antares/issues/732) ([3b9228a](https://github.com/antares-sql/antares/commit/3b9228a7230dcd9f47f5794a83b60d28207bdce1))

### [0.7.21-beta.1](https://github.com/antares-sql/antares/compare/v0.7.21-beta.0...v0.7.21-beta.1) (2024-01-06)


### Bug Fixes

* **PostgreSQL:** error adding MONEY fields to a table ([0f8d2cb](https://github.com/antares-sql/antares/commit/0f8d2cb4ef5c327f96f788179be0b309689b4ce8))
* **PostgreSQL:** exception deleting a table with one or less tabs open ([23946ff](https://github.com/antares-sql/antares/commit/23946ff2cef6d63e1529e2c8c4357d7fdedc3284))
* **PostgreSQL:** unhandled error on connection lost, fixes [#740](https://github.com/antares-sql/antares/issues/740) ([cdd2a11](https://github.com/antares-sql/antares/commit/cdd2a11f8e33d6607337989723774d60c7c1a030))

### [0.7.21-beta.0](https://github.com/antares-sql/antares/compare/v0.7.20...v0.7.21-beta.0) (2023-12-25)


### Features

* ability to edit notes ([08e5a13](https://github.com/antares-sql/antares/commit/08e5a13f723bc3ae95b0f529b79f0b558bc2a377))
* buttons to save and access to saved queryes from query tab ([a52fc3f](https://github.com/antares-sql/antares/commit/a52fc3fd923fec30cfdd3d804554e6fe4534c400))
* highlithg sql in notes, history and console ([bfa3924](https://github.com/antares-sql/antares/commit/bfa3924d57c2ea2cc2857006d6bd6279865dbc99))
* new notes system ([eaaf1b7](https://github.com/antares-sql/antares/commit/eaaf1b756a6b5ffb77f7f07f3e4c0971822d48c3))
* open saved queries in a tab ([9a732ea](https://github.com/antares-sql/antares/commit/9a732ea1971d223f3278ad02d3dd77837fecb377))


### Bug Fixes

* JavaScript error at first startup, fixes [#736](https://github.com/antares-sql/antares/issues/736) ([b734b24](https://github.com/antares-sql/antares/commit/b734b246795fb240f6728714be68c22cc221bbe9))

### [0.7.20](https://github.com/antares-sql/antares/compare/v0.7.20-beta.2...v0.7.20) (2023-12-08)


### Bug Fixes

* missing update indicator on setting icon ([b055350](https://github.com/antares-sql/antares/commit/b055350726774e05a4e04ea6d890c46f64f2112e))

### [0.7.20-beta.2](https://github.com/antares-sql/antares/compare/v0.7.20-beta.1...v0.7.20-beta.2) (2023-12-06)


### Bug Fixes

* communication with worker thread not working ([6a72f6b](https://github.com/antares-sql/antares/commit/6a72f6b4ae3f4c1d6c42ca7a817d2f2c135696a7))

### [0.7.20-beta.1](https://github.com/antares-sql/antares/compare/v0.7.20-beta.0...v0.7.20-beta.1) (2023-12-02)


### Features

* copy element names on sidebar from context menu, closes [#718](https://github.com/antares-sql/antares/issues/718) ([f13d4e6](https://github.com/antares-sql/antares/commit/f13d4e6dceb70b0c7cb8d56ddfb5f00e938571cc))
* logging errors on log file ([315d9d8](https://github.com/antares-sql/antares/commit/315d9d84c2caa29852d68bd189750b2a4028d953))


### Bug Fixes

* **Flatpak:** import/export schema not working ([e26809f](https://github.com/antares-sql/antares/commit/e26809f260099ba194bf5d00671cae14d438197b))

### [0.7.20-beta.0](https://github.com/antares-sql/antares/compare/v0.7.19...v0.7.20-beta.0) (2023-11-15)


### Features

* ability to open multiple app sessions ([075f542](https://github.com/antares-sql/antares/commit/075f542dc8f4a48bef07b86b78c40d03fcdccc56))
* nl string updates ([8628711](https://github.com/antares-sql/antares/commit/8628711374269c29c4b1e6722fe66b0d8179477e))
* **translation:** add Ukrainian language, thanks to [#707](https://github.com/antares-sql/antares/issues/707) ([e14302b](https://github.com/antares-sql/antares/commit/e14302bdc0038b84a1a06089753205149cd1a92b))


### Bug Fixes

* error with multiple sessions in non-dev environment ([169f610](https://github.com/antares-sql/antares/commit/169f610b2ee4857661ec3da7f04b628fec21f1f0))
* **Firebird SQL:** error "Cannot read properties of null" connecting to some databases, fixes [#708](https://github.com/antares-sql/antares/issues/708) ([186fc18](https://github.com/antares-sql/antares/commit/186fc18363b6f14678465a8e38d85b1319e47b50))
* missing open folder icon for trigger, function and other database elements on sidebar ([1bc95b0](https://github.com/antares-sql/antares/commit/1bc95b0c2cd91bbf0410a23266e23bbbf2a71995))

### [0.7.19](https://github.com/antares-sql/antares/compare/v0.7.19-beta.2...v0.7.19) (2023-11-01)


### Bug Fixes

* table field changes not saved on text fields if pressing enter on textarea modal ([f6fb266](https://github.com/antares-sql/antares/commit/f6fb266771f2d798c8ae42b997c1e33520cf21c3))

### [0.7.19-beta.2](https://github.com/antares-sql/antares/compare/v0.7.19-beta.1...v0.7.19-beta.2) (2023-10-29)


### Bug Fixes

* ssh tunnel keep-alive not working properly ([debc1da](https://github.com/antares-sql/antares/commit/debc1da289d5e35d59adf69d094b329cf93af536))

### [0.7.19-beta.1](https://github.com/antares-sql/antares/compare/v0.7.19-beta.0...v0.7.19-beta.1) (2023-10-25)


### Features

* **MySQL:** RLIKE and NOT RLIKE regular expression filters, closes [#688](https://github.com/antares-sql/antares/issues/688) ([e4eb27d](https://github.com/antares-sql/antares/commit/e4eb27d503e8f912178359c01c62a9b523d17848))

### [0.7.19-beta.0](https://github.com/antares-sql/antares/compare/v0.7.18...v0.7.19-beta.0) (2023-10-14)


### Features

* "now" and "random" options added in datetime related data in insert rows tool, closes [#402](https://github.com/antares-sql/antares/issues/402) ([9f9c63b](https://github.com/antares-sql/antares/commit/9f9c63bfcc3423bfeef143cd835f48c62900a799))


### Bug Fixes

* IN and NOT IN filters not working properly, fixes [#687](https://github.com/antares-sql/antares/issues/687) ([c0dcf30](https://github.com/antares-sql/antares/commit/c0dcf30e73a69b25b01ba31d21b27c1983ed2db6))
* timeout issue on long time sql import ([ddd290c](https://github.com/antares-sql/antares/commit/ddd290c90344241eaa70cb528552e942fd7edec0))

### [0.7.18](https://github.com/antares-sql/antares/compare/v0.7.17...v0.7.18) (2023-10-03)


### Bug Fixes

* hotfix for Microsoft Store unauthorized process ([b3b698b](https://github.com/antares-sql/antares/commit/b3b698b3a23a3c848921ab40fc0fec5d8178ef0e))

### [0.7.17](https://github.com/antares-sql/antares/compare/v0.7.17-beta.2...v0.7.17) (2023-09-30)

### [0.7.17-beta.2](https://github.com/antares-sql/antares/compare/v0.7.17-beta.1...v0.7.17-beta.2) (2023-09-28)


### Features

* add NOT LIKE to table filters, closes [#672](https://github.com/antares-sql/antares/issues/672) ([9c66fd5](https://github.com/antares-sql/antares/commit/9c66fd51cbbe6f21a1fa6a34cc962496d3db7a98))


### Bug Fixes

* nsis updater not working ([198ff01](https://github.com/antares-sql/antares/commit/198ff0103bfa95e3491296d352c944165f31b87e))
* **UI:** small icons in foreign key modal ([b37781d](https://github.com/antares-sql/antares/commit/b37781df84cf7ee99a69ecaa54480d662d79c4aa))

### [0.7.17-beta.1](https://github.com/antares-sql/antares/compare/v0.7.17-beta.0...v0.7.17-beta.1) (2023-09-23)


### Bug Fixes

* flip not working on BaseIcon component ([922f56f](https://github.com/antares-sql/antares/commit/922f56f69b168302a9d1ff86565d3f09400d6a7c))
* **SQLite:** field length lost when editing a table, fixes [#664](https://github.com/antares-sql/antares/issues/664) ([b321e64](https://github.com/antares-sql/antares/commit/b321e64b835e0b39da116c4a77bac50247f240f3))
* **SQLite:** table content not refresh after an update, fixes [#665](https://github.com/antares-sql/antares/issues/665) ([6dceaf0](https://github.com/antares-sql/antares/commit/6dceaf09be7bd46f1915721abd03253ffc517256))
* table filter not working when search string on integer field, [#671](https://github.com/antares-sql/antares/issues/671) ([7e36260](https://github.com/antares-sql/antares/commit/7e36260cdb0438197152b5c6ac61db8ae8a9791a))
* **UI:** small icons in sidebar elements with long name ([354928e](https://github.com/antares-sql/antares/commit/354928e302437d608903d1434d99d68eb79aa6e9))

### [0.7.17-beta.0](https://github.com/antares-sql/antares/compare/v0.7.16...v0.7.17-beta.0) (2023-09-17)


### Features

* customize keep-alive-interval for ssh-tunnel ([b4731d6](https://github.com/antares-sql/antares/commit/b4731d67a5b819bf87c437eb626f30a7489477f9))
* keep alive interval in seconds ([8d605ee](https://github.com/antares-sql/antares/commit/8d605ee2872c20495f0ac4de84bf17d61c6455ae))
* **translation:** Update Dutch ([b43c400](https://github.com/antares-sql/antares/commit/b43c4000d5905838348c391f25b3228dc6a6b2ac))


### Bug Fixes

* empty workspace deleting connections in some conditions ([0de5ef8](https://github.com/antares-sql/antares/commit/0de5ef8a985cc8d9f1fa4479eeaf7dbb20f5fd7c))
* **SQLite:** disconnecting a sqlite connection does not truly close it, fixes [#661](https://github.com/antares-sql/antares/issues/661) ([757a2b3](https://github.com/antares-sql/antares/commit/757a2b3cbf0d7f4df37eb5d90faa2f9821794e5f))
* **UI:** update notification indicator moves settings icon ([e6f45d7](https://github.com/antares-sql/antares/commit/e6f45d71c75206187a7ae87e5f90a22d288a53ef))


### Improvements

* **core:** improved app security, fixes [#666](https://github.com/antares-sql/antares/issues/666) ([1359242](https://github.com/antares-sql/antares/commit/13592425afc643fe7188463fe4a2d02b6e27f87c))
* improved ipc validation on Linux ([9de5f67](https://github.com/antares-sql/antares/commit/9de5f67d189c9b56fff41b29e6df69a3909bfa26))
* migration from font icons to svg icons ([e7bec0a](https://github.com/antares-sql/antares/commit/e7bec0aaaf019fe0c3040d2d9443233e46a60188))

### [0.7.16](https://github.com/antares-sql/antares/compare/v0.7.16-beta.1...v0.7.16) (2023-08-26)

### [0.7.16-beta.1](https://github.com/antares-sql/antares/compare/v0.7.16-beta.0...v0.7.16-beta.1) (2023-08-18)


### Features

* ability to export connections ([f5b86e5](https://github.com/antares-sql/antares/commit/f5b86e59e7e41bbbe1555ec8a85ec1f849e8271d))
* ability to import connections ([6df2145](https://github.com/antares-sql/antares/commit/6df214558f8186dd5fbf101505465f4c07c8ad5f))
* Add catalan language ([9c6f1a9](https://github.com/antares-sql/antares/commit/9c6f1a9ea52b4791082bdbae91b764c486684c3b))


### Bug Fixes

* add some missing titles of buttons ([52e42fa](https://github.com/antares-sql/antares/commit/52e42fa1b529512154c0680124c5e425964a5b1a))
* **SQLite:** improved view body parsing ([832aa75](https://github.com/antares-sql/antares/commit/832aa75ebe46776b9c365dde2dd13db3746adcd5))

### [0.7.16-beta.0](https://github.com/antares-sql/antares/compare/v0.7.15...v0.7.16-beta.0) (2023-08-11)


### Features

* ability to change sql dump file name ([2e39d81](https://github.com/antares-sql/antares/commit/2e39d810b519401d0410cbb76520c07c595329fc))
* ability to export a table dump from table context menu ([84b2255](https://github.com/antares-sql/antares/commit/84b2255bf405431070511890b2bca770fc4cc2bc))
* support to links in changelog ([ad7e459](https://github.com/antares-sql/antares/commit/ad7e459c689d70ca664b9a3091d3dcab3f26ce4d))


### Bug Fixes

* **MySQL:** missing error details on mysql importer with some exceptione ([7b1cb4f](https://github.com/antares-sql/antares/commit/7b1cb4ff86dddb5fb4b4d960b47ea17f38a24aa6))

### [0.7.15](https://github.com/antares-sql/antares/compare/v0.7.14...v0.7.15) (2023-07-31)


### Features

* export file name with hour, minutes and seconds, closes [#610](https://github.com/antares-sql/antares/issues/610) ([2f5fa0f](https://github.com/antares-sql/antares/commit/2f5fa0f2e416e88753c9dc2bf32edefba8c4e072))


### Bug Fixes

* display content of BLOB fields if not binary, fixes [#628](https://github.com/antares-sql/antares/issues/628) ([f831fcd](https://github.com/antares-sql/antares/commit/f831fcd442f16a03f0ea83ff5bf77a4a79906eb6))
* **MySQL:** error insertinf new fields with some MySQL configurations, fixes [#360](https://github.com/antares-sql/antares/issues/360) ([51b1419](https://github.com/antares-sql/antares/commit/51b14195a8a6c7e7f1b12bd4b86b7164a56b2aa5))
* **MySQL:** unable to set more than one value in SET fields ([7c820b1](https://github.com/antares-sql/antares/commit/7c820b18276e4ed5e381d91110acd032862a5be9))

### [0.7.14](https://github.com/antares-sql/antares/compare/v0.7.13...v0.7.14) (2023-07-07)


### Features

* button to open view settings tab ([32bbc45](https://github.com/antares-sql/antares/commit/32bbc453294736970ddbcadd3cc45597277f5bda))


### Bug Fixes

* unable to insert new rows ([1c73503](https://github.com/antares-sql/antares/commit/1c735031380c48aa8b08ed5ce3df80008dc72af8))


### Improvements

* **PostgreSQL:** minor improvement to schema selection ([9d8e9a5](https://github.com/antares-sql/antares/commit/9d8e9a5e1fda190ee7b3d4fd59e6178dd5ec1651))

### [0.7.13](https://github.com/antares-sql/antares/compare/v0.7.12...v0.7.13) (2023-07-06)


### Features

* button to open table settings tab, closes [#608](https://github.com/antares-sql/antares/issues/608) ([38bfea2](https://github.com/antares-sql/antares/commit/38bfea279ce93366dfd2021d0e91622a5a88878e))
* update connection ([462ede8](https://github.com/antares-sql/antares/commit/462ede8dc701aaf9c6089b3ec41eea0f31babdf9))


### Bug Fixes

* **PostgreSQL:** unable to connect to database, fixes [#614](https://github.com/antares-sql/antares/issues/614) ([e808b86](https://github.com/antares-sql/antares/commit/e808b86c52b8488e0c079a9f0ddce225338af4c0))
* unable to copy as sql inserts with BIT fileds, fixes [#613](https://github.com/antares-sql/antares/issues/613) ([6e01f0f](https://github.com/antares-sql/antares/commit/6e01f0f2e7194284341f89a44839d16398358f9b))

### [0.7.12](https://github.com/antares-sql/antares/compare/v0.7.11...v0.7.12) (2023-07-03)


### Features

* add Dutch language support ([4ff1d10](https://github.com/antares-sql/antares/commit/4ff1d107b8837887ceb3ffecaed46b9bdb908127))
* format options of csv export, closes [#196](https://github.com/antares-sql/antares/issues/196) ([3ad1e51](https://github.com/antares-sql/antares/commit/3ad1e51f42f3cc37ad66bdab64e9a8a0eadea74b))
* more translations ([575c8ea](https://github.com/antares-sql/antares/commit/575c8ea8cabc1fb315bad1693df6cd4ccd869838))
* **PostgreSQL:** ability to switch the database, closes [#432](https://github.com/antares-sql/antares/issues/432) ([89815bf](https://github.com/antares-sql/antares/commit/89815bf5e7c4062950b7418b31b45552ae0e1276))
* Sort available languages alphabetically ([3ff8d25](https://github.com/antares-sql/antares/commit/3ff8d2571be306a8a72e5ad2b9f963b285e8db26))


### Bug Fixes

* **PostgreSQL:** unable to export as sql inserts ([e07e7b7](https://github.com/antares-sql/antares/commit/e07e7b736ef29368262ec4b17d9e1f54ef3ec390))
* rename components and variables in SettingBarContext ([8a4a099](https://github.com/antares-sql/antares/commit/8a4a099e37c9bbc1365f322f6276f32153e24379))
* spelling corrections ([93e16fd](https://github.com/antares-sql/antares/commit/93e16fdda29601f3e898b1a9470bd8546ea95df6))
* update source string to fix spelling ([001983c](https://github.com/antares-sql/antares/commit/001983c5a2ebe17c943a9be3a58cc587f5cd09e3))

### [0.7.11](https://github.com/antares-sql/antares/compare/v0.7.10...v0.7.11) (2023-06-04)


### Features

* context menu to close tabs, closes [#392](https://github.com/antares-sql/antares/issues/392) ([787014c](https://github.com/antares-sql/antares/commit/787014c38df743315c04962871a3801805a93c55))


### Bug Fixes

* disable filter during table content loading, fixes [#588](https://github.com/antares-sql/antares/issues/588) ([e60726c](https://github.com/antares-sql/antares/commit/e60726c741276b7da0d54c0986d2a45ed9979bc9))
* **MySQL:** unable to get users list with some db settings ([9046707](https://github.com/antares-sql/antares/commit/904670781d47b1ac0dcfd982215ba1786f8c8145))
* unique keys not recognized in table settings on some MariaDB versions ([4461998](https://github.com/antares-sql/antares/commit/446199827be4b07382453739f42d46fa0201d04c))
* weird behavior in some text editors ([22bdaac](https://github.com/antares-sql/antares/commit/22bdaac18b1c46a57802cbbd3ad339ee075ec70b))

### [0.7.10](https://github.com/antares-sql/antares/compare/v0.7.9...v0.7.10) (2023-05-28)


### Features

* copy rows as PHP array ([03638c0](https://github.com/antares-sql/antares/commit/03638c05534e9ce2e594ce5945485587ed99e609))
* DDL query in table settings for MySQL and PostgreSQL, closes [#581](https://github.com/antares-sql/antares/issues/581) ([f454b4b](https://github.com/antares-sql/antares/commit/f454b4bb1ca79eec285b3b4039a2ef66802ff82a))
* export table content or query results as PHP array, closes [#575](https://github.com/antares-sql/antares/issues/575) ([8968179](https://github.com/antares-sql/antares/commit/8968179c11f4fe3e624873aac4685a5a33521024))
* keepalive on mysql/postgre connections, should fix [#577](https://github.com/antares-sql/antares/issues/577) ([17eeb6d](https://github.com/antares-sql/antares/commit/17eeb6d38e45b553e35e004b748569971743ca18))


### Bug Fixes

* disable shorctut to show Ace editor settings, fixes [#585](https://github.com/antares-sql/antares/issues/585) ([2c0b4ff](https://github.com/antares-sql/antares/commit/2c0b4ffe1f2e418f5e9120a40787788d8e7fd27e))

### [0.7.9](https://github.com/antares-sql/antares/compare/v0.7.8...v0.7.9) (2023-05-01)


### Features

* no table results message ([19859f4](https://github.com/antares-sql/antares/commit/19859f45f4457292b6ecfe79bdcfbdcc7722be06))
* option to choose the target table of an SQL INSERT exportation, closes [#556](https://github.com/antares-sql/antares/issues/556) ([c48266c](https://github.com/antares-sql/antares/commit/c48266c336d7c61abe2b56b5702e5bca83bb57b3))
* **translation:** ko-KR translation, closes [#561](https://github.com/antares-sql/antares/issues/561) ([baef4ea](https://github.com/antares-sql/antares/commit/baef4ea4d1747233a86b90fe5b60a0d6cfba1f1c))


### Bug Fixes

* sidebar height out of visible area ([af91d96](https://github.com/antares-sql/antares/commit/af91d96db6e79222e5dbc9b880a904a40332c09b))
* unable to delete rows with null values and no primary key ([74c136f](https://github.com/antares-sql/antares/commit/74c136f8334b6972ae55dd8ee0ade09ef8ae3282))
* vertical scrollbar does not reset after performing a search, fixes [#567](https://github.com/antares-sql/antares/issues/567) ([0cd55fb](https://github.com/antares-sql/antares/commit/0cd55fbfe9ff09589ae5993f16b0dd56a2ea1a5a))


### Improvements

* **translation:** update italian translation ([96e1ceb](https://github.com/antares-sql/antares/commit/96e1ceb1d2488390216553cd3fce2eec261f04eb))

### [0.7.8](https://github.com/antares-sql/antares/compare/v0.7.7...v0.7.8) (2023-04-12)


### Features

* filter schemas in sidebar, closes [#555](https://github.com/antares-sql/antares/issues/555) ([8be9f93](https://github.com/antares-sql/antares/commit/8be9f932e7a44b2067d8b57950d8faafc577123f))
* **MySQL:** option to export from results SQL INSERTS in chunks, closes [#501](https://github.com/antares-sql/antares/issues/501) ([0f24c80](https://github.com/antares-sql/antares/commit/0f24c80e5a2dc45875df6b67d3c097cf1cca458e))


### Bug Fixes

* **MySQL:** missing scale for FLOAT type ([52108d7](https://github.com/antares-sql/antares/commit/52108d76133d5fdffb56faa995d7ab7ee3e7c4bc))
* triggers not exported if related table not included ([d802b32](https://github.com/antares-sql/antares/commit/d802b32597e42ee90a2d691fe74245b3bc2517ee))
* unable to export BLOB values from table content o query result ([afa61a9](https://github.com/antares-sql/antares/commit/afa61a9bc2d698894096a6b5413c49f05b2fd5aa))

### [0.7.7](https://github.com/antares-sql/antares/compare/v0.7.6...v0.7.7) (2023-03-10)


### Bug Fixes

* hide table size tooltip if disabled ([2c46269](https://github.com/antares-sql/antares/commit/2c46269cf262248d3f5644b7c5b89d5d317a89a4))
* **Linux:** remove app menu shown pressing ALT key ([63fece2](https://github.com/antares-sql/antares/commit/63fece2a1b6b09f61ae416f7c3a7b51ee0a53d0e))
* **Linux:** remove app menu shown pressing ALT key ([b925ff9](https://github.com/antares-sql/antares/commit/b925ff9c01afcc727e5d70bafb079d468ed1eede))
* **MySQL:** missing table information in table setting tab ([59846e6](https://github.com/antares-sql/antares/commit/59846e6ff47591ec8dc22403c3be0e70e0f3ccfd))
* unable to set string fields default values starting with 0 ([3546c57](https://github.com/antares-sql/antares/commit/3546c57e398be7b2e226bb8e93e8fc0fb8bab40a))

### [0.7.6](https://github.com/antares-sql/antares/compare/v0.7.5...v0.7.6) (2023-02-27)


### Bug Fixes

* error with import/export tools, fixes [#541](https://github.com/antares-sql/antares/issues/541) ([d1297a0](https://github.com/antares-sql/antares/commit/d1297a0085fd54967817816efaeed5770a887bbf))

### [0.7.5](https://github.com/antares-sql/antares/compare/v0.7.4...v0.7.5) (2023-02-26)


### Features

* **MySQL:** option, disabled by default, to enable table size indicators on sidebar ([313e740](https://github.com/antares-sql/antares/commit/313e7407eb1afe5d19ac49ee4b308950b48cafa8))


### Bug Fixes

* **MariaDB:** exception with event_scheduler DISABLED with MariaDB 10, fixes [#535](https://github.com/antares-sql/antares/issues/535) ([4458177](https://github.com/antares-sql/antares/commit/445817768863616ea7340c8bf62472197b73bd6e))
* single quotes not properly escaped for random generated content ([629ce63](https://github.com/antares-sql/antares/commit/629ce633294c862266db9e27ffa5c154e8fc416c))
* unable to import after a failed import, fixes [#515](https://github.com/antares-sql/antares/issues/515) ([b1fbc43](https://github.com/antares-sql/antares/commit/b1fbc43ab2f39827cb85ac7d21ac889ffc2f4c64))

### [0.7.4](https://github.com/antares-sql/antares/compare/v0.7.3...v0.7.4) (2023-02-10)


### Bug Fixes

* tables sort in sidebar ([ddb7ead](https://github.com/antares-sql/antares/commit/ddb7ead0832708713ba4bb2717661b8b93a47e3f))

### [0.7.3](https://github.com/antares-sql/antares/compare/v0.7.2...v0.7.3) (2023-02-09)


### Features

* **SQLite:** added support to INTEGER UNSIGNED ([e7e4913](https://github.com/antares-sql/antares/commit/e7e491340a037b64d6d8e538376415779d54332e))


### Bug Fixes

* longtext edit modal opens when it shouldn't, fixes [#524](https://github.com/antares-sql/antares/issues/524) ([6decba3](https://github.com/antares-sql/antares/commit/6decba316ca46106520cb4dba44409ceb4a4af75))
* select of table type stuck when editing an unknown type ([e8447e5](https://github.com/antares-sql/antares/commit/e8447e56551871a200517bdaa747ae215ad83cf4))
* **SQLite:** error with integer timestamp fields ([2b5e1e7](https://github.com/antares-sql/antares/commit/2b5e1e7b39c25f536b6139a4d01b9f7f17069ea8))
* **SQLite:** triggers disappear after editing related table, fixes [#523](https://github.com/antares-sql/antares/issues/523) ([d934ae1](https://github.com/antares-sql/antares/commit/d934ae1e6c0747698b4973d9cad217379076a6cf))

### [0.7.2](https://github.com/antares-sql/antares/compare/v0.7.1...v0.7.2) (2023-01-22)


### Features

* add copy shortcut and default copy type setting ([9aca894](https://github.com/antares-sql/antares/commit/9aca89477f1fd7b7f55f1e5c290d495c46f61d8e))
* connection info icons in footer ([ff4bc6c](https://github.com/antares-sql/antares/commit/ff4bc6c39b05a827cebde84466814cf246908208))


### Bug Fixes

* allow comments in queies, fixes [#519](https://github.com/antares-sql/antares/issues/519) ([c7ab3b7](https://github.com/antares-sql/antares/commit/c7ab3b77a22e85cee6fb93064eaad5a8e8ad9fd2))
* **SQLite:** exception saving tables without INT fields length ([0e80e82](https://github.com/antares-sql/antares/commit/0e80e823d059dfe24995b5848d88cc84235e6275))
* ssh connection closed after idle time, fixes [#425](https://github.com/antares-sql/antares/issues/425) ([6fa430a](https://github.com/antares-sql/antares/commit/6fa430adf68013a9d0a093031f56dd741bdc0299))

### [0.7.1](https://github.com/antares-sql/antares/compare/v0.7.0...v0.7.1) (2022-12-23)


### Features

* Copy rows as html table, so we can paste it to spreadsheet ([c32f463](https://github.com/antares-sql/antares/commit/c32f463ea5ac3f54cba32929f77442f1e0ba934a))
* option to disable selected query execution, closes [#477](https://github.com/antares-sql/antares/issues/477) ([1bd26ce](https://github.com/antares-sql/antares/commit/1bd26ceaa68fe66f26c76b3b60fa6eeccea91729))


### Bug Fixes

*  bahasa indonesia typos ([897795d](https://github.com/antares-sql/antares/commit/897795ddbb4ade2652b0471f18288b8b3aaf0eb9))
* connection default icon not change after client change ([a6bdf69](https://github.com/antares-sql/antares/commit/a6bdf69a281c8614c41274b6dc2f3563aa89c57e))
* context submenu outside view when near the edge, fixes [#506](https://github.com/antares-sql/antares/issues/506) ([c08946e](https://github.com/antares-sql/antares/commit/c08946e932884e5f0253df2545f98315ab7e5219))
* **i18n:** add missing keys for french translation ([fd129a2](https://github.com/antares-sql/antares/commit/fd129a2ad1c3401372c9172b38f4406254d134df))
* **MySQL:** not every connection gets read-only option ([843c15e](https://github.com/antares-sql/antares/commit/843c15e428c4a0412f19a93ab05d2fcbb60da09b))
* **UI:** white background dragging connections inside folder on Linux ([dd971d7](https://github.com/antares-sql/antares/commit/dd971d70e04faf0d5b239586b12e4a9a42407433))
* white background dragging connections or tabs on Linux, fixes [#486](https://github.com/antares-sql/antares/issues/486) ([669d7e8](https://github.com/antares-sql/antares/commit/669d7e8d4d062ed5bdafe1d5cde8ec51a2f68b26))

## [0.7.0](https://github.com/antares-sql/antares/compare/v0.6.0...v0.7.0) (2022-11-30)


### Features

* **UI:** connections customization ([212b2bd](https://github.com/antares-sql/antares/commit/212b2bdba933db1af22967a057d64f41c96b9930))
* **UI:** folders customization ([72accb7](https://github.com/antares-sql/antares/commit/72accb7b0e62977dde2c82312aee5b9d025e5182))
* **UI:** folders implementation ([ece6c64](https://github.com/antares-sql/antares/commit/ece6c6401def4a9b42280f23efaa038b9ad98de8))
* **UI:** footer color based on folder color ([4fe9dfc](https://github.com/antares-sql/antares/commit/4fe9dfc4d7ca19a798b8a8a74d979ab88aebeaac))
* **UI:** new settimgbar tooltips ([6728964](https://github.com/antares-sql/antares/commit/672896414e901635c83ca037663e355a31ce013b))


### Bug Fixes

* deletion of connections inside folder ([b06bafe](https://github.com/antares-sql/antares/commit/b06bafe06c060233ebe901979b9fc4455a25cb89))
* missing sidebar data after update ([0a1f50a](https://github.com/antares-sql/antares/commit/0a1f50a9b92c9705784b93f14be40a01a78cb0da))
* **UI:** folder to folder drag glitches ([0fca70e](https://github.com/antares-sql/antares/commit/0fca70ebec1af3d594db4e1ce159e52e12224850))
* **UI:** wrong copnnection icons color with light theme ([d010d5a](https://github.com/antares-sql/antares/commit/d010d5aa8f07a5def1183567ee767fd144696ed3))
* wrong position moving elements outside folder ([7af178a](https://github.com/antares-sql/antares/commit/7af178a1e400876e6c45dbe31a198a12d29227a8))

## [0.6.0](https://github.com/antares-sql/antares/compare/v0.5.19...v0.6.0) (2022-11-18)


### Features

* **Firebird SQL:** connections pool ([76df631](https://github.com/antares-sql/antares/commit/76df6319c242ea42f93d4e5d811d96ec2c282aa8))
* **Firebird SQL:** display table content and query results ([95bb41e](https://github.com/antares-sql/antares/commit/95bb41e9db255a780aae1ae32ce4a53ee3bab20e))
* **Firebird SQL:** manual commit mode ([27566c1](https://github.com/antares-sql/antares/commit/27566c1dfae55f72d3f870c50410e5ecda256037))
* **Firebird SQL:** procedure add/edit/delete support ([ae312ef](https://github.com/antares-sql/antares/commit/ae312efbbc3a9941380477b9849bdd8edc5b9fbf))
* **Firebird SQL:** support to blob fields ([0827a04](https://github.com/antares-sql/antares/commit/0827a04d61af75b4366394e5f0289df461d02c98))
* **Firebird SQL:** support to indexes and foreign keys ([2c8509f](https://github.com/antares-sql/antares/commit/2c8509ff4173fbebeff92ab472a37edd3d80a2ac))
* **Firebird SQL:** table add/edit/delete support ([1b5cc31](https://github.com/antares-sql/antares/commit/1b5cc315dddca6b753fb6fe6e196e29441ffed79))
* **Firebird SQL:** trigger add/edit/delete support ([8e422e3](https://github.com/antares-sql/antares/commit/8e422e3f07323f388523621a05f0403a87f19e47))
* **Firebird SQL:** view add/edit/delete support ([7d1967a](https://github.com/antares-sql/antares/commit/7d1967a60977b2ce1095a37b7135f429a83f163d))
* support to text blob fields ([e6f6a02](https://github.com/antares-sql/antares/commit/e6f6a022d1a5bbc3f5303f635a2115813601c61a))


### Bug Fixes

* **Firebird SQL:** connection pool issue ([7ff8e21](https://github.com/antares-sql/antares/commit/7ff8e2149ef911a235b4a1dcc329775af1d2a72b))
* incomplete list of collations, fixes [#478](https://github.com/antares-sql/antares/issues/478) ([1c1403f](https://github.com/antares-sql/antares/commit/1c1403f58641f7b5f8a7c29fc430673ffa88f969))
* loss of precision updating BIGINT values, fixes [#467](https://github.com/antares-sql/antares/issues/467) ([d190a2d](https://github.com/antares-sql/antares/commit/d190a2dd61040d1748dfb97403f9d56015d938fe))

### [0.5.19](https://github.com/antares-sql/antares/compare/v0.5.18...v0.5.19) (2022-10-22)


### Features

* context menu option to fill cell with random values ([0a2124f](https://github.com/antares-sql/antares/commit/0a2124f2c2bdadc7c753db11d1e29f8acb9ddcac))
* uuid fill for string cells ([24edc82](https://github.com/antares-sql/antares/commit/24edc82b1be7299a09df18611b2a0ba361a6b46f))


### Bug Fixes

* app stuck inserting a random value if field length high ([440f74d](https://github.com/antares-sql/antares/commit/440f74dfc1f4942ba585b9bdae7517fe6ab04a81))
* error joining tables with different schema ([88408da](https://github.com/antares-sql/antares/commit/88408da745e45c70de977bc4270e5f61825be65f))
* **SQLite:** save boolean as integer to improve compativility, fixes [#463](https://github.com/antares-sql/antares/issues/463) ([d52b7af](https://github.com/antares-sql/antares/commit/d52b7af2978bc8beafd2d22078c72abb62e9e532))
* unable to edit text fields if value is NULL, fixes [#466](https://github.com/antares-sql/antares/issues/466) ([8621ca5](https://github.com/antares-sql/antares/commit/8621ca5333b5c51dc7a2ea1fcc0c5ec7f752a00a))

### [0.5.18](https://github.com/antares-sql/antares/compare/v0.5.17...v0.5.18) (2022-10-14)


### Features

* **PostgreSQL:** UUID random generation option on UUID fields, closes [#424](https://github.com/antares-sql/antares/issues/424) ([a521274](https://github.com/antares-sql/antares/commit/a521274d01031c1411bbbb136369802d43368089))


### Bug Fixes

* auto-scroll on sidebar not working, fixes [#447](https://github.com/antares-sql/antares/issues/447) ([dd9c089](https://github.com/antares-sql/antares/commit/dd9c089d27c61ab76d49887c7de2849cbb6e88a6))
* trackpad horizontal scroll on tabs not working properly ([ba5a1b6](https://github.com/antares-sql/antares/commit/ba5a1b68ab2d56777a5c94eede26e9bded5819e6))

### [0.5.17](https://github.com/antares-sql/antares/compare/v0.5.16...v0.5.17) (2022-09-22)


### Features

* added more editor font sizes, closes [#440](https://github.com/antares-sql/antares/issues/440) ([d114f8a](https://github.com/antares-sql/antares/commit/d114f8a65164f702b23175095e6fc2b021e0e038))


### Bug Fixes

* "run or reload" shortcut triggers on all connections open ([01f607c](https://github.com/antares-sql/antares/commit/01f607cd40c18ab0f9761b2a05705a966aaae43a))
* cant run procedures with parameters from leftbar ([efe134a](https://github.com/antares-sql/antares/commit/efe134a059700ca87333dc6e66166d6ec8d289e8))
* editor font size doesn't change on new tabs, fixes [#442](https://github.com/antares-sql/antares/issues/442) ([84168d1](https://github.com/antares-sql/antares/commit/84168d1d75460acc2c844bfece7d85f0c977e74c))
* empty definer when editing a view, fixes [#437](https://github.com/antares-sql/antares/issues/437) ([498a9b4](https://github.com/antares-sql/antares/commit/498a9b48e25ee061960f5f649c953cdaf6ff1a58))
* **MacOS:** empty options on macos menubar ([a142d3c](https://github.com/antares-sql/antares/commit/a142d3c4d77e31375dfbea148eec54ce1f635192))

### [0.5.16](https://github.com/antares-sql/antares/compare/v0.5.15...v0.5.16) (2022-08-26)


### Bug Fixes

* CTRL+Right/Left not working on text editor, closes [#427](https://github.com/antares-sql/antares/issues/427) ([ffc645b](https://github.com/antares-sql/antares/commit/ffc645ba5efb1c52670096e4f8c7f992b7335dae))
* issue updating datetime cells with null value, closes [#423](https://github.com/antares-sql/antares/issues/423) ([ebc325a](https://github.com/antares-sql/antares/commit/ebc325ae0c656dca2eb8f7544ab271beaee9b47e))
* ts exceptions ([df68114](https://github.com/antares-sql/antares/commit/df681147aaf0bfca69f3ffdc474cc1846541b1d8))
* **UI:** editor themes group not visible in select element ([9dc700e](https://github.com/antares-sql/antares/commit/9dc700e13ea65bb8c6feac4ff4ffeadd32053614))
* **UI:** wrong position of fields resizable area ([c90ab0e](https://github.com/antares-sql/antares/commit/c90ab0e8807ff30a9ab58e9aa3515cf427dd6e86))
* unable to set null or delete rows without primary key ([39326eb](https://github.com/antares-sql/antares/commit/39326eb52e038728b5419d4a8de8024c7ead3002))

### [0.5.15](https://github.com/antares-sql/antares/compare/v0.5.14...v0.5.15) (2022-08-17)


### Features

* ability to add new shortcuts ([d044a02](https://github.com/antares-sql/antares/commit/d044a02cb79a9d06aadc34cdbf6e81da84360559))
* ability to edit shortcuts ([8eb127e](https://github.com/antares-sql/antares/commit/8eb127e45838bc01ba12f0740fec077fcd975532))
* added more events in shortcuts setting ([5043faf](https://github.com/antares-sql/antares/commit/5043fafa934844ebc2f59cabcec830c6a4d5ca8e))
* delete shortcuts and restore defaults ([c22413f](https://github.com/antares-sql/antares/commit/c22413fde9dfe5501a5f220070cfe552a318c70b))
* dynamic shortcut suggestions on empty query tabs ([4df14c3](https://github.com/antares-sql/antares/commit/4df14c3693955bd7801b4b99103fca85f00f3e8c))
* list of available shortcuts in settings window ([44bb75b](https://github.com/antares-sql/antares/commit/44bb75bc60d7d31bbd99a9ba57f30fd354f7581c))
* **UI:** connection name on left bar, closes [#382](https://github.com/antares-sql/antares/issues/382) [#414](https://github.com/antares-sql/antares/issues/414) ([4887753](https://github.com/antares-sql/antares/commit/48877534d1a41d351b267c0dab925046ca984179))
* **UI:** shortcuts setting UI improved ([49b63bc](https://github.com/antares-sql/antares/commit/49b63bc6f28fc6031e6a892d0a48cd35ae2f26cd))


### Bug Fixes

* startup exception ([c50d17e](https://github.com/antares-sql/antares/commit/c50d17e82b7fd337d4037ddf646cd1a8fc765bae))


### Improvements

* improved keypress detector ([0f219cf](https://github.com/antares-sql/antares/commit/0f219cf9b796b4369c609fb0e8e3b84346a30b07))
* **translation:** updated italian translation ([c05be83](https://github.com/antares-sql/antares/commit/c05be8304f3cf299cf338f67c00184305e022919))

### [0.5.14](https://github.com/antares-sql/antares/compare/v0.5.13...v0.5.14) (2022-08-09)


### Bug Fixes

* unable to open settingbar context menu ([44eb507](https://github.com/antares-sql/antares/commit/44eb507a12bad028a4fa8a8bb0f6442a3e8dde91))

### [0.5.13](https://github.com/antares-sql/antares/compare/v0.5.12...v0.5.13) (2022-08-09)


### Features

* copy row as CSV, closes [#394](https://github.com/antares-sql/antares/issues/394) ([1c3d7aa](https://github.com/antares-sql/antares/commit/1c3d7aa30bb9c2bd900a764ee6b97960729e9263))
* new macos icon ([0bfa14e](https://github.com/antares-sql/antares/commit/0bfa14e1c90320578597df030941530b670a4131))


### Bug Fixes

* **MySQL:** error with ANSI sql_mode ([f64a12a](https://github.com/antares-sql/antares/commit/f64a12a8e9c5f764c3a692f1a032736e008058b5))
* set legacy: false ([104b7c9](https://github.com/antares-sql/antares/commit/104b7c928b9c2abfc056880f16c606a0b1fa7c67))

### [0.5.12](https://github.com/antares-sql/antares/compare/v0.5.11...v0.5.12) (2022-07-26)


### Features

* ability to copy multiple selected rows ([9551afb](https://github.com/antares-sql/antares/commit/9551afbd2d7e525c81f28e98e788b92609ce9de4))
* context menu option to duplicate a table row ([985e5d3](https://github.com/antares-sql/antares/commit/985e5d352793d1b3e1981d004b6f494bfbb049bf))
* copy row as SQL INSERT ([d3da15a](https://github.com/antares-sql/antares/commit/d3da15aa1377dcba73927047563f1d0c2d1284ca))
* execute selected query ([7890263](https://github.com/antares-sql/antares/commit/78902639ebb29a8c53f8aa0d2045c74e0646febc))
* export table content as SQL INSERT ([f3b5de3](https://github.com/antares-sql/antares/commit/f3b5de38c4abfd2c1d738e179fc22e6c8b6f9080))


### Bug Fixes

* disable ctrl+alt+(left/right) shortcut on linux ([8ecaedb](https://github.com/antares-sql/antares/commit/8ecaedbf6c2fc0dc56ff2177a87dd6ede74bdd22))
* error on schema export ([1d151e9](https://github.com/antares-sql/antares/commit/1d151e9349fd97576ccd8ef7f88ca789a1f28b65))
* issue with logger on import/export ([cb038b3](https://github.com/antares-sql/antares/commit/cb038b374a4fe85ad569e42eee7af123c925e775))
* missing defaults on insert row window ([1ead76c](https://github.com/antares-sql/antares/commit/1ead76c02889f48bd91cae702820b082ca2ff54b))
* missing table on insert new records on session restored tabs ([8c83b3f](https://github.com/antares-sql/antares/commit/8c83b3f1447354ec63b2a308db05ad4d54659aa7))
* **MySQL:** missing quoted identifier for column names in table filter, closes [#380](https://github.com/antares-sql/antares/issues/380) ([eb60899](https://github.com/antares-sql/antares/commit/eb60899e6e17879c79a7ee7108061e9aca8596f7))
* prevent ctrl+a in console ([a00c19d](https://github.com/antares-sql/antares/commit/a00c19d3003cd43d3ee6e3132728122bb2b24c97))

### [0.5.11](https://github.com/antares-sql/antares/compare/v0.5.10...v0.5.11) (2022-07-19)


### Bug Fixes

* console events disabled in production ([0b1aa3d](https://github.com/antares-sql/antares/commit/0b1aa3dd299db641df3d4c56c7ee56a187fc3ab3))
* filter persists switching temporary table tabs ([bf768c3](https://github.com/antares-sql/antares/commit/bf768c380087b65604b5b571a9858a7f07bd681d))
* unable to edit table fields content on tables with datetime fields ([91e0630](https://github.com/antares-sql/antares/commit/91e06305133c97ea02dcfdc4e739a4b0a7e7049d))

### [0.5.10](https://github.com/antares-sql/antares/compare/v0.5.9...v0.5.10) (2022-07-18)


### Features

* context menu to copy queries from console ([c21bd60](https://github.com/antares-sql/antares/commit/c21bd6075c1203607c05e45b76233d57e3008190))
* Ctrl+PgUp & Ctrl+PgDn to navigate between tabs ([abf8298](https://github.com/antares-sql/antares/commit/abf829867e567354e534cff3e02a6d43f4c7a262))
* field names suggestion for tables in the query ([b71f04e](https://github.com/antares-sql/antares/commit/b71f04e5aa3c37eaa160dfbc76d1b84789e3543e))
* initial console implementation ([6a6f43a](https://github.com/antares-sql/antares/commit/6a6f43a718561e0abd2cb89048b7fe45d08736ae))
* ipc event channel to send logs to renderer ([f12a04b](https://github.com/antares-sql/antares/commit/f12a04b0524f1172334c89afeb27675c19ff68d2))
* open/close console on single connection ([44647f5](https://github.com/antares-sql/antares/commit/44647f5b5508965bf5a7264add89e175c725e877))


### Bug Fixes

* exception on QueryEditor with null modelValue ([9bc9adb](https://github.com/antares-sql/antares/commit/9bc9adb7cff19b86a99491d968485a4cd7b47b99))
* fields content language detection not working properly ([a91fa8f](https://github.com/antares-sql/antares/commit/a91fa8ff54bbf1f8475666efd3a268a3a4f07f0c))
* **Linux:** ctrl+space shortcut not working ([ed3d35f](https://github.com/antares-sql/antares/commit/ed3d35f1319a1e2edcb8104f2045a71b9e9754a2))
* unable to delete by select all in left bar search, closes [#368](https://github.com/antares-sql/antares/issues/368) ([7725faf](https://github.com/antares-sql/antares/commit/7725fafe852479720fa619ced0970f2fa0099191))
* unable to update data on tables missing primary or unique key ([e0946f0](https://github.com/antares-sql/antares/commit/e0946f04f792d25c187ea56d4714bdacc016ada3))


### Improvements

* improved resize of text editor resizing console height ([3f9e6d8](https://github.com/antares-sql/antares/commit/3f9e6d85ca445eea1028effa32418eee4980f87d))
* **UI:** improved visibility of explore bar tooltips ([f312cf5](https://github.com/antares-sql/antares/commit/f312cf5f855deddd562c26d1835f78d16499b93b))

### [0.5.9](https://github.com/antares-sql/antares/compare/v0.5.8...v0.5.9) (2022-07-06)


### Features

* ability to pin/unpin and delete connections from the "all connections" modal ([8e70570](https://github.com/antares-sql/antares/commit/8e705706aecc5c9790329e63e61a1c02fa5d0342))
* connections sorted by last usage by default and option to pin them ([36e98e0](https://github.com/antares-sql/antares/commit/36e98e0742657e25df7768aa5b3b7cb350df5509))
* ctrl/cmd+space to open all connections modal ([a9a4344](https://github.com/antares-sql/antares/commit/a9a4344a71cc0f8f156b839733f6ddc200a26268))
* modal with all connections ([a703dcc](https://github.com/antares-sql/antares/commit/a703dcc53eb920117bc346a3c21f0c729c0ad96d))
* option to disable scratchpad ([56b0a48](https://github.com/antares-sql/antares/commit/56b0a4815c6f54eef164d849f6ca25af1e142b16))
* search form in all connections modal ([ec5ab73](https://github.com/antares-sql/antares/commit/ec5ab73b19d99e9971ae87e5f0a8d1bd1c34ef00))


### Bug Fixes

* error on export schema ([cf9c7c6](https://github.com/antares-sql/antares/commit/cf9c7c600aa915cef1ec3777866badb7ab1312ee))
* missing option for untrusted ssl connection on connections edit panel ([71a5b5c](https://github.com/antares-sql/antares/commit/71a5b5c8285fb777c43e7f6516006bfe9f52591c))


### Improvements

* **UI:** improved focus visibility for buttons ([d2eb31a](https://github.com/antares-sql/antares/commit/d2eb31a63d612323f8738eded1e1ce7b23554001))

### [0.5.8](https://github.com/antares-sql/antares/compare/v0.5.7...v0.5.8) (2022-07-02)


### Features

* add max visible options prop ([067a6f3](https://github.com/antares-sql/antares/commit/067a6f350757c1e6b4df51f801ae832b47bd3484))
* context shortcut to disconnect from left bar ([e97da37](https://github.com/antares-sql/antares/commit/e97da3710385690b85391938e40145a1591bc2e8))
* **MySQL:** option to disable foreign key checks when empty a table ([902c29f](https://github.com/antares-sql/antares/commit/902c29ffa551bc3489fa1d9136ee926d135ea14f))


### Bug Fixes

* connection string field doesn't appear switching to postgre when editing a connection ([6573fe6](https://github.com/antares-sql/antares/commit/6573fe69aca2b99c7a700879fb0d0930e864cbe6))
* ctrl+a on results doesn't work properly ([5f57a9f](https://github.com/antares-sql/antares/commit/5f57a9f60d281e24e5bee4330c081fa5d8651b36))
* double context menu on table settings rows ([91d0735](https://github.com/antares-sql/antares/commit/91d0735a5f4861bc6ad13b9285ea7a9bd7be9538))
* editor gutter pin not working ([cfd82c8](https://github.com/antares-sql/antares/commit/cfd82c8f419952879b386187eb146847098263fe))
* error on modals missing focusable elements ([7702ca0](https://github.com/antares-sql/antares/commit/7702ca025fcae6209ae3851d0ccd25579f93e243))
* exception on new scheduler tab ([a45d76e](https://github.com/antares-sql/antares/commit/a45d76e8b4ecdecf53438fe174f61ea32f4e10ac))
* focus goes outside modals with tab key navigation ([e42c424](https://github.com/antares-sql/antares/commit/e42c424a13a6901414a1a1c4e2f68cb4ddef7d59))
* reactivity problem on BaseVirtualScroll component ([45b2eb2](https://github.com/antares-sql/antares/commit/45b2eb2934b9f7a08f379ad4d7a44b1c89585449))
* result table cells/rows not loses focus clicking outside ([0a3a482](https://github.com/antares-sql/antares/commit/0a3a4827dd75539666fa2c827415af3bfa224543))
* **UI:** wrong tables scrollable height after switching tabs ([8f01740](https://github.com/antares-sql/antares/commit/8f01740475ea6d5d9b5eefabdbf27099df76f2cf))
* **Windows:** white window buttons with dark theme ([a80d227](https://github.com/antares-sql/antares/commit/a80d22740045a61fd14fd5da401c0d123d54f4de))
* **Windows:** Windows 7 style window frame at startup ([93ce619](https://github.com/antares-sql/antares/commit/93ce619782d58cfb8fb1ecce2ca2137a61ec6181))

### [0.5.7](https://github.com/antares-sql/antares/compare/v0.5.4...v0.5.7) (2022-06-19)


### Features

* added dropdown animation ([5398964](https://github.com/antares-sql/antares/commit/539896419064db9127f6a72acdbb11af2c4aa60a))
* dynamic app window title ([0024269](https://github.com/antares-sql/antares/commit/00242697a102f82dd0c731a3529c984fbdf83b3e))
* hotkeys to navigate forward or backward between tabs ([d3b9e08](https://github.com/antares-sql/antares/commit/d3b9e08446708654b3c6fad565b734d93effe683))
* hotkeys to navigate inside a table resultset ([49abd1e](https://github.com/antares-sql/antares/commit/49abd1ea7f5ec368e9a9201f8fd5b6520c4bd0a8))
* **translation:** russian translation, closes [#266](https://github.com/antares-sql/antares/issues/266) ([9082960](https://github.com/antares-sql/antares/commit/9082960310573a6e4d14bfbe82ed2eb1489f308d))
* **UI:** BaseSelect disabled state ([2b436d8](https://github.com/antares-sql/antares/commit/2b436d8613a1e3dff55d73adbddf5d2cd2452f27))
* **UI:** BaseSelect in table filters ([a037d0c](https://github.com/antares-sql/antares/commit/a037d0cc0148444e8e6c5b87c79f6ba9c2a6f0fe))
* **UI:** BaseSelect option list scrolls automatically using up/down keys ([0043d07](https://github.com/antares-sql/antares/commit/0043d077081fc49724722a5d5a74986d990c539d))
* **UI:** BaseSelect small variant ([5582a12](https://github.com/antares-sql/antares/commit/5582a12bbfade75dbcc7f9d71ada7190ed08d3c2))
* **UI:** BaseSelect supports disabled options ([f7e04d6](https://github.com/antares-sql/antares/commit/f7e04d633340a53420ce1c434e906c9434620e6e))
* **UI:** BaseSelect supports option groups ([1869e6a](https://github.com/antares-sql/antares/commit/1869e6a1482daf9381d9ac2244bf0aeffa758edc))
* **UI:** ForeignKeySelect implements BaseSelect component ([302c664](https://github.com/antares-sql/antares/commit/302c66457deeb50facf4735291640fcf48b78f66))
* **UI:** initial BaseSelect integration ([22622df](https://github.com/antares-sql/antares/commit/22622df2cfcb71054c6f6110b7ad9d4f635553dc))
* **UI:** new BaseSelect component ([745d551](https://github.com/antares-sql/antares/commit/745d551cc9253eae4e39e5d3406ceee051a7d6c1))
* **UI:** select tab replace with BaseSelect component ([42bc919](https://github.com/antares-sql/antares/commit/42bc9196ffc2f64b77f9cb42136255fc74815034))


### Bug Fixes

* empty query tab schema select if no schema selected ([31b7999](https://github.com/antares-sql/antares/commit/31b7999bba5d115913d42087614b9888bc761068))
* exception on app start setting window title ([5b33419](https://github.com/antares-sql/antares/commit/5b33419b6421d7d198a978e79e22d0a76306cdb4))
* fields sorting in table setting tabs ([77d9cac](https://github.com/antares-sql/antares/commit/77d9cac092fbb806810c3463ca066395fcab5307))
* inline field update not working with tables missing primary key ([caf776b](https://github.com/antares-sql/antares/commit/caf776bd55606c793c9763c204aa9f05d1feb27f))
* **Linux:** setting bar tooltip position ([6bad032](https://github.com/antares-sql/antares/commit/6bad032f0d1094736f651b6c06a60d2a0df36c98))
* main process not closed after window close on some conditions ([23acf00](https://github.com/antares-sql/antares/commit/23acf00def77b5662e48b84591a31760737774a7))
* **PostgreSQL:** idle timeout disabled ([a082514](https://github.com/antares-sql/antares/commit/a082514f88040c7e0ffdf4e8357bab45370a4c39))
* query tab content disappears reordering or closing other tabs, closes [#261](https://github.com/antares-sql/antares/issues/261) ([c5baf2b](https://github.com/antares-sql/antares/commit/c5baf2b0d379fdd28ee8cb907628bbfca940e2f6))
* reload tab content on tab sort ([d214c1f](https://github.com/antares-sql/antares/commit/d214c1f35ba231a8a01dbe8c0faad07d4b337752))
* selected foreign key value not visible in the insert row modal ([cba2ce2](https://github.com/antares-sql/antares/commit/cba2ce2e37cedbf0b242cc474b37bf052009ae62))
* **SQLite:** unable to insert rows with TEXT fields ([a7d5e19](https://github.com/antares-sql/antares/commit/a7d5e1973cd59d7d0ef1e74bdcf44d87fba43559))
* SSH tunnel connection error with private key, closes [#260](https://github.com/antares-sql/antares/issues/260) ([c826888](https://github.com/antares-sql/antares/commit/c826888b0dd0908958a4f727ddfa642e846269cf))
* **UI:** BaseSelect keyboard navigation ([7c45203](https://github.com/antares-sql/antares/commit/7c452036368fa0db6b9cde7c35e60a8e57bfece7))
* **UI:** BaseSelect style ([71b0736](https://github.com/antares-sql/antares/commit/71b0736d0ddbd599ab41cde0a6b0823e2bb7da2f))
* **UI:** select closes clicking on scrollbar ([8870304](https://github.com/antares-sql/antares/commit/8870304c15346257a90193807b9ae07c1393e3e2))
* unable to add new table fields ([ee623b0](https://github.com/antares-sql/antares/commit/ee623b0a0f121df0ac53d49d8be437c76ddb8539))


### Improvements

* improved precision of MariaDB or MySQL auto detection ([26aad51](https://github.com/antares-sql/antares/commit/26aad519df6ea1bbc7dffbf540193a7b2ed9ae2a))
* **Linux:** title bar improvements ([85cec05](https://github.com/antares-sql/antares/commit/85cec05f7037a1339ee223554cf127693a527aa1))
* **UI:** max height for query text area increased ([5d5f1da](https://github.com/antares-sql/antares/commit/5d5f1da97b9adfa743197d8fa0bbb6addd565a7a))
* **Windows:** title bar improvements ([5fa8bf3](https://github.com/antares-sql/antares/commit/5fa8bf38e433ef2fb31bcb893cd9e75549bd6a49))

### [0.5.6](https://github.com/antares-sql/antares/compare/v0.5.4...v0.5.6) (2022-06-02)

### Bug Fixes

* empty query tab schema select if no schema selected ([31b7999](https://github.com/antares-sql/antares/commit/31b7999bba5d115913d42087614b9888bc761068))
* inline field update not working with tables missing primary key ([caf776b](https://github.com/antares-sql/antares/commit/caf776bd55606c793c9763c204aa9f05d1feb27f))
* **SQLite:** unable to insert rows with TEXT fields ([a7d5e19](https://github.com/antares-sql/antares/commit/a7d5e1973cd59d7d0ef1e74bdcf44d87fba43559))
* **UI:** select closes clicking on scrollbar ([8870304](https://github.com/antares-sql/antares/commit/8870304c15346257a90193807b9ae07c1393e3e2))


### Improvements

* improved precision of MariaDB or MySQL auto detection ([26aad51](https://github.com/antares-sql/antares/commit/26aad519df6ea1bbc7dffbf540193a7b2ed9ae2a))

### [0.5.5](https://github.com/antares-sql/antares/compare/v0.5.4...v0.5.5) (2022-05-24)


### Features

* added dropdown animation ([5398964](https://github.com/antares-sql/antares/commit/539896419064db9127f6a72acdbb11af2c4aa60a))
* **translation:** russian translation, closes [#266](https://github.com/antares-sql/antares/issues/266) ([9082960](https://github.com/antares-sql/antares/commit/9082960310573a6e4d14bfbe82ed2eb1489f308d))
* **UI:** BaseSelect disabled state ([2b436d8](https://github.com/antares-sql/antares/commit/2b436d8613a1e3dff55d73adbddf5d2cd2452f27))
* **UI:** BaseSelect in table filters ([a037d0c](https://github.com/antares-sql/antares/commit/a037d0cc0148444e8e6c5b87c79f6ba9c2a6f0fe))
* **UI:** BaseSelect option list scrolls automatically using up/down keys ([0043d07](https://github.com/antares-sql/antares/commit/0043d077081fc49724722a5d5a74986d990c539d))
* **UI:** BaseSelect small variant ([5582a12](https://github.com/antares-sql/antares/commit/5582a12bbfade75dbcc7f9d71ada7190ed08d3c2))
* **UI:** BaseSelect supports disabled options ([f7e04d6](https://github.com/antares-sql/antares/commit/f7e04d633340a53420ce1c434e906c9434620e6e))
* **UI:** BaseSelect supports option groups ([1869e6a](https://github.com/antares-sql/antares/commit/1869e6a1482daf9381d9ac2244bf0aeffa758edc))
* **UI:** ForeignKeySelect implements BaseSelect component ([302c664](https://github.com/antares-sql/antares/commit/302c66457deeb50facf4735291640fcf48b78f66))
* **UI:** initial BaseSelect integration ([22622df](https://github.com/antares-sql/antares/commit/22622df2cfcb71054c6f6110b7ad9d4f635553dc))
* **UI:** new BaseSelect component ([745d551](https://github.com/antares-sql/antares/commit/745d551cc9253eae4e39e5d3406ceee051a7d6c1))
* **UI:** select tab replace with BaseSelect component ([42bc919](https://github.com/antares-sql/antares/commit/42bc9196ffc2f64b77f9cb42136255fc74815034))


### Bug Fixes

* **PostgreSQL:** idle timeout disabled ([a082514](https://github.com/antares-sql/antares/commit/a082514f88040c7e0ffdf4e8357bab45370a4c39))
* query tab content disappears reordering or closing other tabs, closes [#261](https://github.com/antares-sql/antares/issues/261) ([c5baf2b](https://github.com/antares-sql/antares/commit/c5baf2b0d379fdd28ee8cb907628bbfca940e2f6))
* SSH tunnel connection error with private key, closes [#260](https://github.com/antares-sql/antares/issues/260) ([c826888](https://github.com/antares-sql/antares/commit/c826888b0dd0908958a4f727ddfa642e846269cf))
* **UI:** BaseSelect keyboard navigation ([7c45203](https://github.com/antares-sql/antares/commit/7c452036368fa0db6b9cde7c35e60a8e57bfece7))
* **UI:** BaseSelect style ([71b0736](https://github.com/antares-sql/antares/commit/71b0736d0ddbd599ab41cde0a6b0823e2bb7da2f))


### Improvements

* **UI:** max height for query text area increased ([5d5f1da](https://github.com/antares-sql/antares/commit/5d5f1da97b9adfa743197d8fa0bbb6addd565a7a))

### [0.5.4](https://github.com/antares-sql/antares/compare/v0.5.3...v0.5.4) (2022-05-10)


### Bug Fixes

* app blocked by BIT fields with no default, closes [#256](https://github.com/antares-sql/antares/issues/256) ([e62f280](https://github.com/antares-sql/antares/commit/e62f280528edb0ff4550ee75038ea216e81e4f10))
* file upload input not working ([58611bf](https://github.com/antares-sql/antares/commit/58611bf07f343e6899a7446bfcd1247b0c75fc7f))
* SSH tunnel not working ([6d61518](https://github.com/antares-sql/antares/commit/6d6151814e5006935d493b9b83dbda1aa5b35391))
* unable to insert auto-generated datetime fields ([ff27244](https://github.com/antares-sql/antares/commit/ff272440bdc2a7fe699e04f8809bd5af8f9529c0))


### Improvements

* **UI:** left alignment for numbers in result tables, closes [#249](https://github.com/antares-sql/antares/issues/249) ([e02565c](https://github.com/antares-sql/antares/commit/e02565c0d9bb63efa76a79f38e3ed3586a30ad1c))

### [0.5.3](https://github.com/antares-sql/antares/compare/v0.5.2...v0.5.3) (2022-05-08)


### Features

* default open schema if only one present ([0fa22fb](https://github.com/antares-sql/antares/commit/0fa22fbe72fd4e3b2cfff6fc1847347f69fafda6))


### Bug Fixes

* can not use vue teleport with props as root element ([88eb9f7](https://github.com/antares-sql/antares/commit/88eb9f7ab80c407ec6517206c27cce715c41eb24))
* importer webpack config ([f82db96](https://github.com/antares-sql/antares/commit/f82db96f34579c5f5f0c025ba82aff13047eb045))
* importer webpack config ([b4d9821](https://github.com/antares-sql/antares/commit/b4d9821300991bf000846ae38ed18d79564db67b))
* LIKE operator in table filter not properly working, closes [#242](https://github.com/antares-sql/antares/issues/242) ([eb1afed](https://github.com/antares-sql/antares/commit/eb1afed108d97e2acb7ea5279aabd582014c3c58))
* locale change ([6af0c33](https://github.com/antares-sql/antares/commit/6af0c33461dfab868bca757e55ae62e6c6094c6c))
* missing storeToRefs imports ([ff8bb45](https://github.com/antares-sql/antares/commit/ff8bb45d6d19303b2e7701639d22e52e4ae2976c))
* missing tabs uid ([18b66b5](https://github.com/antares-sql/antares/commit/18b66b50323e69ed9d0090a4cbbe0ada9e10838d))
* **MySQL:** creating temporary tables on export to overcome view dependency errors ([e4c5d9b](https://github.com/antares-sql/antares/commit/e4c5d9b404c2b20cf113607a80ee928b810e6f05))
* **MySQL:** support to ANSI_QUOTES mode not working, closes [#243](https://github.com/antares-sql/antares/issues/243) ([9fcc7d1](https://github.com/antares-sql/antares/commit/9fcc7d1cefc3c035a63e843616c3138c772037f1))
* prevents query tabs targets previous schema if not in explorebar, closes [#236](https://github.com/antares-sql/antares/issues/236) ([5e4abd3](https://github.com/antares-sql/antares/commit/5e4abd3e81d70bcb9b3a897d38d6f8ec3ff0706b))
* query editor table fields suggestion ([e9dedfa](https://github.com/antares-sql/antares/commit/e9dedfaf3203f5621e54fd707003a47e6e5a5c4d))
* **SQLite:** tables with sqlite in name not visible, closes [#239](https://github.com/antares-sql/antares/issues/239) ([690cdcb](https://github.com/antares-sql/antares/commit/690cdcb2eb1c7bf514271000c31211d1c0b33e54))
* unable to add parameters to new routines/functions ([350d536](https://github.com/antares-sql/antares/commit/350d53642e2491fd2dedbbf999579ba9c9bc59a0))
* unable to disconnect from database ([47e1f27](https://github.com/antares-sql/antares/commit/47e1f27bb83b99288157185ad8b62d190a9e7881))
* unable to set an empty string as field default ([bfdb463](https://github.com/antares-sql/antares/commit/bfdb463390453a55963af29ef0e7cd3aea26f4cf))
* undefined uid variable in the setting bar ([3cca3ed](https://github.com/antares-sql/antares/commit/3cca3ed2b31c5763794c52cce34ccba1e848efe2))
* various warnings and exceptions ([c50cbc5](https://github.com/antares-sql/antares/commit/c50cbc577f667c17ba676960cf2c840d24366c80))
* verbose devtool loggin with missing sourcemap ([1174bab](https://github.com/antares-sql/antares/commit/1174bab0cc895c4e294804d810b0789166602725))
* wrong path module importation ([472fa6f](https://github.com/antares-sql/antares/commit/472fa6f4300b7e3fbf8c8079a548ca34d941f5fb))
* wrong path module importation ([9a0f982](https://github.com/antares-sql/antares/commit/9a0f98272342d201e9bc979d5bc5768cfd20f3fb))

### [0.5.2](https://github.com/antares-sql/antares/compare/v0.5.1...v0.5.2) (2022-04-10)


### Features

* **core:** option to allow untrusted SSL connections ([6cc098c](https://github.com/antares-sql/antares/commit/6cc098c6f02fb52cc71c0141431ab75f12744a1c))
* french translation updated, closes [#222](https://github.com/antares-sql/antares/issues/222) ([796f61b](https://github.com/antares-sql/antares/commit/796f61bf2feab0da515901e2137dc7bf04371d7d))
* **PostgreSQL:** export functions and procedures ([a8ca8f2](https://github.com/antares-sql/antares/commit/a8ca8f2f76ab36c4afe84d602709386315f4b7d1))
* **PostgreSQL:** export tables ([a67071e](https://github.com/antares-sql/antares/commit/a67071e28470bcbd0ec26780bb86f3c65750ded8))
* **PostgreSQL:** export triggers ([42376b4](https://github.com/antares-sql/antares/commit/42376b4bc6dd8b630402d09b026d9fbc0b8646bb))
* **PostgreSQL:** export user-defined types before tables ([bb02479](https://github.com/antares-sql/antares/commit/bb02479b71bf75a6e69e28af57c5fe213d3f30bc))
* **PostgreSQL:** export views ([86f011f](https://github.com/antares-sql/antares/commit/86f011f34fec9d6829bce324493fea888a863ffc))
* **PostgreSQL:** sql dump importer ([6086ca4](https://github.com/antares-sql/antares/commit/6086ca4a80b9ad6a07086446253d781f052d3abc))


### Bug Fixes

* **PostgreSQL:** wrong values exporting table content ([0f9c991](https://github.com/antares-sql/antares/commit/0f9c991f539560913fa0e9361a16e6448a066a27))
* ssh tunnel not properly working, closes [#220](https://github.com/antares-sql/antares/issues/220) ([026d74c](https://github.com/antares-sql/antares/commit/026d74c8c88c605a3c8c963c211078f5b3dcfda1))


### Improvements

* **PostgreSQL:** improved dump file ([408dded](https://github.com/antares-sql/antares/commit/408ddeda5634ab6bf41eff760271669170b60eb6))
* **PostgreSQL:** improved views exportation ([638a88a](https://github.com/antares-sql/antares/commit/638a88a1fb35c048ff4c6d120aaaef831c846f58))

### [0.5.1](https://github.com/Fabio286/antares/compare/v0.5.0...v0.5.1) (2022-03-25)


### Features

* export database as zip sql file ([8f3efab](https://github.com/Fabio286/antares/commit/8f3efabb6962c55c23a43c8da1433185dbc3fb41))
* **UI:** option to disable blur effects, closes [#209](https://github.com/Fabio286/antares/issues/209) ([e9079ad](https://github.com/Fabio286/antares/commit/e9079adb25ec28e9546acd54bc2565b8d6e28120))


### Bug Fixes

* numeric scale displayed on non decimal fields ([db628f7](https://github.com/Fabio286/antares/commit/db628f77226b161c3df31b7450b92a6e58754ab7))
* **UI:** connection buttons out of screen on small displays, closes [#213](https://github.com/Fabio286/antares/issues/213) ([f12e6a9](https://github.com/Fabio286/antares/commit/f12e6a96dd66140b06c55eda775af48a666627dd))

## [0.5.0](https://github.com/Fabio286/antares/compare/v0.4.4...v0.5.0) (2022-03-12)


### Features

* delete dump file when the export is canceled ([d25c62b](https://github.com/Fabio286/antares/commit/d25c62b4da9480e040d0bfac8b76732a4c69a5f1))
* initial db export implementation ([0de2321](https://github.com/Fabio286/antares/commit/0de232192076d1de827424c593ac9dff63903531))
* initial mysql import support ([4e9f8d1](https://github.com/Fabio286/antares/commit/4e9f8d16ee3c204d5f0c2bed081206f8b38207a6))
* mysql export for trigger, views, schedulers, functions and routines ([b2a5b40](https://github.com/Fabio286/antares/commit/b2a5b40c03d56bced5a7968c3454f36060e56dd0))
* **MySQL:** enhance export characters escaping ([3be826d](https://github.com/Fabio286/antares/commit/3be826df4b02ff0df0aa922d96755b31b7155784))
* **MySQL:** support to multi spatial fields export ([4be55f3](https://github.com/Fabio286/antares/commit/4be55f3fe9bb48324b780734762f2ff6da2ccb61))
* **PostgreSQL:** :sparkles: Postgress connection string feature for local and server connection string ([6305752](https://github.com/Fabio286/antares/commit/6305752ad117cc29c04bce3ce3df321f743cdc44))
* **PostgreSQL:** :sparkles: Postgress connection string feature for local and server connection string ([f4a63ea](https://github.com/Fabio286/antares/commit/f4a63eae2aca2a84647a5027137614950aef1eac))
* **UI:** auto-refresh schema at the end of the import process ([abf2b92](https://github.com/Fabio286/antares/commit/abf2b92e6e66b6668e698c5addf4e3c00ae5157b))
* **UI:** better real-time import stats ([a6f5645](https://github.com/Fabio286/antares/commit/a6f5645a226454cc2c415311ac321ba3d4db4454))
* **UI:** toggle tables checkbox by column on export modal ([1c4d5b0](https://github.com/Fabio286/antares/commit/1c4d5b05b3f94b3e7bef930aa7f89bdaa596c0b9))


### Bug Fixes

* **MySQL:** exception exporting empty procedures/functions ([ee415da](https://github.com/Fabio286/antares/commit/ee415da127d6d0de95aac901a2a01af863736344))
* **MySQL:** export crash with large databases ([8cf738b](https://github.com/Fabio286/antares/commit/8cf738bac85698fddd0504eef7844279e8c11f44))
* **MySQL:** missing functions and procedures definer escapes on exporter ([f0351e5](https://github.com/Fabio286/antares/commit/f0351e5b94830f9f52256096c2601b0ca9cd811d))
* **MySQL:** missing initial delimiter for exported procedures ([1a9fc37](https://github.com/Fabio286/antares/commit/1a9fc3728580f789727256d7893ca4bb90c16a50))
* **MySQL:** procedures exportation ([4276586](https://github.com/Fabio286/antares/commit/4276586e1141500401ff1ab570b29e485f459987))
* sql parser hangs during import ([7a6bd8b](https://github.com/Fabio286/antares/commit/7a6bd8bdbd69e3b5fe265d0bb0be844699dd77c2))
* wrong schema and table size on explore bar ([4479a96](https://github.com/Fabio286/antares/commit/4479a9600b5e59ef1bcf9135d661b4d7900a4bde))
* wrong soft sort algorithm for numeric fields, closes [#199](https://github.com/Fabio286/antares/issues/199) ([763be85](https://github.com/Fabio286/antares/commit/763be8532d2b61d0b4d45e72343f6a2e5fee1db9))


### Improvements

* avoid to load schema elements if already loaded in export modal ([d9d3bf2](https://github.com/Fabio286/antares/commit/d9d3bf2bc9d39ce8eec5dffbecbf767fbcf47782))
* **MySQL:** import performance improvement ([f444746](https://github.com/Fabio286/antares/commit/f444746f465ed0e8bd2e4c007faf17e167814278))
* **MySQL:** import tasks managed with async queue ([bbe13f2](https://github.com/Fabio286/antares/commit/bbe13f27dc29f997898f8c13f36b5d582770b21d))
* **MySQL:** improved several field types support on exporter ([1990d9a](https://github.com/Fabio286/antares/commit/1990d9a3d441f0e2075ac7e893d5b166275c48c0))
* **MySQL:** prevent memory leak on large dump import ([f3759b6](https://github.com/Fabio286/antares/commit/f3759b65411a40d92b98208176cdf8e6dd8230ce))
* **PostgreSQL:** :zap: Postgres connection update, better error handling and connection string accommodation. ([330a80f](https://github.com/Fabio286/antares/commit/330a80fe70b81f466f5e883029f42087b4b5c411))
* split the export select query to avoid running out of memory ([409ed54](https://github.com/Fabio286/antares/commit/409ed54608ad402b63fcc26a6e724bc447ba89d2))
* use fork() for the export process ([748d449](https://github.com/Fabio286/antares/commit/748d44977e76c6c8d6344df52e8e3ccfab84f670))
* use fork() for the import process ([573ac6d](https://github.com/Fabio286/antares/commit/573ac6d42ef833f250d102e5b30ae6cf5877f330))

### [0.4.4](https://github.com/Fabio286/antares/compare/v0.4.3...v0.4.4) (2022-02-27)


### Features

* execution notification for ROLLBACK and COMMIT ([76743e8](https://github.com/Fabio286/antares/commit/76743e8f7c02b824cb21540bfbcbe66ba43de8fa))
* **MySQL:** manual commit mode ([4ed2f9a](https://github.com/Fabio286/antares/commit/4ed2f9a93937b4293436a64318b7d6ae3a0d93c2))
* **PostgreSQL:** manual commit mode ([d81e091](https://github.com/Fabio286/antares/commit/d81e0911ab82fb75745ab11e67e867a00d8ac273))
* reminder for uncommitted changes closing a tab ([5bfff64](https://github.com/Fabio286/antares/commit/5bfff649e92f6fe5aba4b16aa4c8d5a5a70b31b2))
* **SQLite:** manual commit mode ([7dcd444](https://github.com/Fabio286/antares/commit/7dcd4441c49fafc0f47e12c2129708fe1092e1a4))


### Bug Fixes

* bigint support, closes [#197](https://github.com/Fabio286/antares/issues/197) ([b703955](https://github.com/Fabio286/antares/commit/b7039553ccaac4fd59e521530c4a053922854130))
* **MySQL:** default value not displayed for DECIMAL fields ([fa3f3e1](https://github.com/Fabio286/antares/commit/fa3f3e1fd8101f19f18df71e90d60fd37cdddaee))
* zero-padded bit fields beyond length ([265f28b](https://github.com/Fabio286/antares/commit/265f28b4d94cde4608a1d6d3d306824134808ec2))

### [0.4.3](https://github.com/Fabio286/antares/compare/v0.4.2...v0.4.3) (2022-01-30)


### Features

* add Simplified Chinese translation ([6ef565c](https://github.com/Fabio286/antares/commit/6ef565cf078cb3f5b7bcdc226894cddeb6239db9))
* **MySQL:** spatial fields support ([#165](https://github.com/Fabio286/antares/issues/165)) ([48ebf23](https://github.com/Fabio286/antares/commit/48ebf23bd1574408f429f2e1200ce878352007f6))


### Bug Fixes

* cell copy returns "undefined" in some conditions, closes [#170](https://github.com/Fabio286/antares/issues/170) ([8fb1f08](https://github.com/Fabio286/antares/commit/8fb1f0803efd9df0b66521e73bb6e1a229cf9691))
* indexes and foreign keys not cleared after deletion of related field, closes [#182](https://github.com/Fabio286/antares/issues/182) ([9f033fb](https://github.com/Fabio286/antares/commit/9f033fb994916b4fb165e81e55e86127ca817791))
* **PostgreSQL:** schema different than public not automatically selected, closes [#172](https://github.com/Fabio286/antares/issues/172) ([46b45c8](https://github.com/Fabio286/antares/commit/46b45c8ab64fb6837a532c4f8342167e4fd794bb))
* scale on numeric fields that doesn't support it ([0cfd793](https://github.com/Fabio286/antares/commit/0cfd7938ee7d607dbad66ae452d0200223a6bab2))
* **Windows:** temporary fix to Windows 7 style frame on app startup, closes [#169](https://github.com/Fabio286/antares/issues/169) ([1356011](https://github.com/Fabio286/antares/commit/1356011ba3b7dd72e12cb252a8787ce48a364fd4))


### Improvements

* support of scale in field's length setting ([eef7c1d](https://github.com/Fabio286/antares/commit/eef7c1dcecc6593ab0e69ed678187a57fe0a4fb6))

### [0.4.2](https://github.com/Fabio286/antares/compare/v0.4.1...v0.4.2) (2022-01-10)


### Features

* **MySQL:** ability to cancel queries ([a59f77f](https://github.com/Fabio286/antares/commit/a59f77f618aea6156fc80fb832d3efcb9848411f))
* **PostgreSQL:** ability to cancel queries ([0c00291](https://github.com/Fabio286/antares/commit/0c002918eb0226f6b3f21ed62117495f86396fb1))
* save window state ([8f9385d](https://github.com/Fabio286/antares/commit/8f9385d50815635d091758ecd5d00884e3297ca0))
* **UI:** textarea autofocus selecting a query tab, closes [#166](https://github.com/Fabio286/antares/issues/166) ([b4545b1](https://github.com/Fabio286/antares/commit/b4545b178f795712c781a3f4fc35eec31b5ad902))


### Bug Fixes

* **SQLite:** exception with some fields ([e7a1858](https://github.com/Fabio286/antares/commit/e7a18580915e7739bfa97948c6a0c4fc90a7e78a))


### Improvements

* hash for foreign key default names ([48c3e6a](https://github.com/Fabio286/antares/commit/48c3e6afc43c51f70a16703f1a71194f43da7a3e))
* **MySQL:** support to ANSI_QUOTES sql_mode, closes [#158](https://github.com/Fabio286/antares/issues/158) ([d9a3eab](https://github.com/Fabio286/antares/commit/d9a3eab015302e9f23112f659658073ab3242191))

### [0.4.1](https://github.com/Fabio286/antares/compare/v0.4.0...v0.4.1) (2021-12-11)


### Features

* language format detection for text fields ([a5fdcc1](https://github.com/Fabio286/antares/commit/a5fdcc1a85aa188ff1b9a15b1a768aced026f360))


### Bug Fixes

* cell disappear on edit in one column tables ([aaa5549](https://github.com/Fabio286/antares/commit/aaa5549609664665bd4513632d621cb249b379c1))
* false positive with Windows Defender ([992a033](https://github.com/Fabio286/antares/commit/992a033cb2bede3d1eb52e19482d810f6692de1e))
* **MySQL:** wrong datetime fields default in table filler in some cases ([8da0224](https://github.com/Fabio286/antares/commit/8da022487650039b7f34a9c86a7bd9045eba65e2))
* **MySQL:** wrong value for fields "on update" in some conditions ([359e14a](https://github.com/Fabio286/antares/commit/359e14a9ebd48f86069ba7762fe00a7056f52d47))
* select all rows with ctrl+a when editing a cell ([35cb7e1](https://github.com/Fabio286/antares/commit/35cb7e1dc48d3a74e9d106cb1a37f454c1b4a4d1))
* **SQLite:** update rows with a text primary key ([d7f1aa9](https://github.com/Fabio286/antares/commit/d7f1aa97af32a4c51fc7022498bd47e15fa08430))


### Improvements

* **UI:** avoid columns size change when editing cells or scrolling results ([813aa32](https://github.com/Fabio286/antares/commit/813aa320d9ab799efea38a7110b7c0bdf7549123))
* **UI:** disable save button in table creation when no fields are added ([e8af2d2](https://github.com/Fabio286/antares/commit/e8af2d24a869f7667c069936648808952d2062ab))

## [0.4.0](https://github.com/Fabio286/antares/compare/v0.3.9...v0.4.0) (2021-11-24)


### Features

* **MySQL:** read-only mode ([4437d44](https://github.com/Fabio286/antares/commit/4437d44486c4f20b0bec4bf89d56016b08e36e79))
* **PostgreSQL:** read-only mode ([5d48fe0](https://github.com/Fabio286/antares/commit/5d48fe08c77755ed18b3f7a9ea834268e317e7ef))
* **SQLite:** cell update in data tabs ([604b371](https://github.com/Fabio286/antares/commit/604b3719204f7473ce4846624f08f8be9eec8b8f))
* **SQLite:** connection add/edit masks ([c54438d](https://github.com/Fabio286/antares/commit/c54438d6d3bad38bc76dfcd61f58929fe30279cb))
* **SQLite:** keys support ([fd321be](https://github.com/Fabio286/antares/commit/fd321beece075d3ad23fdd8541f9beb5727045a5))
* **SQLite:** readonly mode ([3fc227d](https://github.com/Fabio286/antares/commit/3fc227d2de53aae115226ad3c965bfb6e9f3eca6))
* **SQLite:** table data visualization ([f2fcc98](https://github.com/Fabio286/antares/commit/f2fcc9883972402eab4d51ef2a9796638dde2d3d))
* **SQLite:** tables management ([3efeb45](https://github.com/Fabio286/antares/commit/3efeb45c460f178b794de72367f8d542fd8ddd56))
* **SQLite:** triggers management ([f40e9c5](https://github.com/Fabio286/antares/commit/f40e9c592eeffd204aba21a0a0767a0c523fca49))
* **SQLite:** views management ([7671c58](https://github.com/Fabio286/antares/commit/7671c585f5f8049bd863db190d4fc60d8f0c6c66))


### Bug Fixes

* **SQLite:** hide schema creation ([98165ca](https://github.com/Fabio286/antares/commit/98165cacaa158c85ead0490d3caf579e2a17319f))
* **UI:** hide tools menu if no tools available ([da1947e](https://github.com/Fabio286/antares/commit/da1947e4efa7f0a26d6a231fadf750be055fbdd5))
* **UI:** notifications timeout anomalies ([cc99491](https://github.com/Fabio286/antares/commit/cc99491fe4a15812368f6c928b8c7801d7b255aa))


### Improvements

* **SQLite:** improvements in data visualization ([94c899e](https://github.com/Fabio286/antares/commit/94c899eb8288b41a5962ac3d24365227e1f9f485))
* **SQLite:** improvements in field length detection ([93b4a70](https://github.com/Fabio286/antares/commit/93b4a7063beeb5a7001cb06a74f05b23105212f5))
* update italian traslation ([9fe3680](https://github.com/Fabio286/antares/commit/9fe3680bbb17c192cffa85348e68794ab49beb81))

### [0.3.9](https://github.com/Fabio286/antares/compare/v0.3.8...v0.3.9) (2021-11-14)


### Features

* added macos basic shortcusts and menu ([430490a](https://github.com/Fabio286/antares/commit/430490ad93f3148962ced1f13a5330c79cd86b3b))
* **MySQL:** enable/disable schedulers from contextual menu ([5ca3a22](https://github.com/Fabio286/antares/commit/5ca3a22dc538b27a4bf6402f1288c4b9f5bc5a90))
* **MySQL:** scheduler status indicator in explore bar ([5c66824](https://github.com/Fabio286/antares/commit/5c668249cf102cd9d601f9f7b4943c7155775217))
* **PostgreSQL:** enable/disable triggers from contextual menu ([534659f](https://github.com/Fabio286/antares/commit/534659f9aee12eb5ac477f91bfe5d764387dc17e))
* schema size in explore bar ([fd25f88](https://github.com/Fabio286/antares/commit/fd25f881f95779709156cbad93a41d6b391f1a45))
* **UI:** double click on the title bar will toggle window fullscreen size ([a35566f](https://github.com/Fabio286/antares/commit/a35566f273322602abe434b8bd30817ba8885900))
* **UI:** improved topbar look&feel on MacOS ([7657d05](https://github.com/Fabio286/antares/commit/7657d05edfbeaed6a14eb337fc562da5126e6ba0))


### Bug Fixes

* copy&paste and basic usability on macOS ([1ddf8f0](https://github.com/Fabio286/antares/commit/1ddf8f0dbe22f94d6bffddf70636706d2d142ecf))
* **PostgreSQL:** bigint fetched as string instead of number, closes [#134](https://github.com/Fabio286/antares/issues/134) ([39b9a59](https://github.com/Fabio286/antares/commit/39b9a59143b457a96f0711a3b8588c92dd80e28d))
* row selection problems after a deletion fail, closes [#128](https://github.com/Fabio286/antares/issues/128) ([89fdd21](https://github.com/Fabio286/antares/commit/89fdd210ca48fc9ae399b195ea796c8523619627))
* temporary solution on MacOS for unsigned app updates ([c00fd13](https://github.com/Fabio286/antares/commit/c00fd1381f451ba7aace7047b28b904ddcaf18f0))


### Improvements

* **UI:** improved function and routine parameters modals ([d19f475](https://github.com/Fabio286/antares/commit/d19f475fc28c0367ada569cb634769fa618b48b4))

### [0.3.8](https://github.com/Fabio286/antares/compare/v0.3.7...v0.3.8) (2021-10-23)


### Features

* **UI:** CTRL+A to select all result rows ([4069ade](https://github.com/Fabio286/antares/commit/4069ade36df43e58f198dd1305778b5811824315))
* **UI:** ctrl|cmd+t, ctrl|cmd+w shortcut to open/close workspace tabs ([9046b85](https://github.com/Fabio286/antares/commit/9046b858b1e4608af4c01bc4d69e1a49d4009c07))
* **UI:** hide filter bar if there are no more rows in it ([9178805](https://github.com/Fabio286/antares/commit/91788054e6302e83cb4a7501ad6c3f72809cb3bb))
* **UI:** multi column table filters ([0e15c39](https://github.com/Fabio286/antares/commit/0e15c39797fe34f7a649f85ee62204682d45c98a))


### Bug Fixes

* **PostgreSQL:** issue with uppercase characters in table field names ([aef17be](https://github.com/Fabio286/antares/commit/aef17be36cfcf3a6325a954e80f973623e250405))
* query failure when a filter with a numeric value is used ([69cd083](https://github.com/Fabio286/antares/commit/69cd083054cae50d64475b9f1f5d7ebd39093e39))
* regression during resize results table on filters change ([7dc33c7](https://github.com/Fabio286/antares/commit/7dc33c78aa4152264cc6833437be9af9b8621867))


### Improvements

* **UI:** resize results table on filters change ([f9ee7d0](https://github.com/Fabio286/antares/commit/f9ee7d0450a1386800223d7b96849e06ae02aece))

### [0.3.7](https://github.com/Fabio286/antares/compare/v0.3.6...v0.3.7) (2021-10-08)


### Features

* support to SSH private keys with passphrase, closes [#118](https://github.com/Fabio286/antares/issues/118) ([9407a29](https://github.com/Fabio286/antares/commit/9407a29922812ab6aa3cf67569ba2f509433657c))
* **UI:** auto detect system theme as default app theme ([7a63608](https://github.com/Fabio286/antares/commit/7a63608f54e387d45e655855666041f5602b54b1))


### Bug Fixes

* closing ask credential modal during a connection doesn't stops loading, closes [#114](https://github.com/Fabio286/antares/issues/114) ([26446fb](https://github.com/Fabio286/antares/commit/26446fb7ed04216283736072d442786350252dbb))
* **PostgreSQL:** issue with uppercase characters in table and field names, closes [#116](https://github.com/Fabio286/antares/issues/116) ([2fcd080](https://github.com/Fabio286/antares/commit/2fcd080bd47367a21590ea5a754410a975959bdd))
* **UI:** window reload pressing enter in schema creation modal, closes [#113](https://github.com/Fabio286/antares/issues/113) ([db1641b](https://github.com/Fabio286/antares/commit/db1641b74fcd218f1f1d24163cba70b024cc6bd7))

### [0.3.6](https://github.com/Fabio286/antares/compare/v0.3.5...v0.3.6) (2021-09-26)


### Features

* copy cell/row or kill connections on context menu from processes list ([85f625d](https://github.com/Fabio286/antares/commit/85f625daf7026815dac6223a29c5a6479830edbb))
* processes list exportation ([13aa47c](https://github.com/Fabio286/antares/commit/13aa47cd4441aa47c93038dbd91d6a0e54f6a60c))
* workspace query history ([3959333](https://github.com/Fabio286/antares/commit/39593336626e6d9f3d3b65d2a4081388900e37d6))


### Bug Fixes

* adding a connection default values not change when switching clients, closes [#101](https://github.com/Fabio286/antares/issues/101) ([d4888ad](https://github.com/Fabio286/antares/commit/d4888ad8fba3c8e8ec2d6b6d9a78bb212d83eeed))


### Improvements

* **core:** better communication of internal exceptions ([abd46aa](https://github.com/Fabio286/antares/commit/abd46aa32256f822e52eaac2fc698da378b8163f))

### [0.3.5](https://github.com/Fabio286/antares/compare/v0.3.4...v0.3.5) (2021-09-13)


### Bug Fixes

* **MySQL:** connections stuck at startup if 5 or more tabs are restored ([95b60df](https://github.com/Fabio286/antares/commit/95b60df8fc634b96a4c2c5c48dc6b10848888978))

### [0.3.4](https://github.com/Fabio286/antares/compare/v0.3.3...v0.3.4) (2021-09-12)


### Features

* new create function tabs ([0203f69](https://github.com/Fabio286/antares/commit/0203f69e95093d25a7ef3e66df1c70f76edcedf2))
* new create routine tabs ([3fd26a0](https://github.com/Fabio286/antares/commit/3fd26a05238368ae375197c79d42162a5910bb07))
* new create scheduler tabs ([3c5a69a](https://github.com/Fabio286/antares/commit/3c5a69adc9cecdc4b8f46097676005f2a60f06cf))
* new create trigger function tabs ([09c07ac](https://github.com/Fabio286/antares/commit/09c07acd5c2a6ed2b75640dbb83e782ed432bc30))
* new create trigger tabs ([e217d51](https://github.com/Fabio286/antares/commit/e217d5181b37ec6304151120b4a2aba9455c6a84))
* start search when typing with focus on the left bar ([265ed66](https://github.com/Fabio286/antares/commit/265ed66d25d35be99ed0a6b1668dab9f246ed71e))


### Bug Fixes

* **UI:** context menu of tables cut if close to bottom edge ([21e3e79](https://github.com/Fabio286/antares/commit/21e3e79ddf9e292bcfc5881b8fa76a1dc58b207c))

### [0.3.3](https://github.com/Fabio286/antares/compare/v0.3.2...v0.3.3) (2021-08-22)


### Features

* new create table tabs ([c9fa941](https://github.com/Fabio286/antares/commit/c9fa9415787c3953043db5876a99b3664c69c071))
* new create view tabs ([8b93c49](https://github.com/Fabio286/antares/commit/8b93c497784ea431f9747c5afb53f6ef075ea9d6))
* new table empty state ([0842e00](https://github.com/Fabio286/antares/commit/0842e00098ba420412937aa52276ee33bda53693))


### Bug Fixes

* **MySQL:** editing a view causes error for missing database in some conditions ([4048df3](https://github.com/Fabio286/antares/commit/4048df3c7bc2d42a60f7a57c9a4b8b5b445fcd43))
* table options not loaded on restored setting tabs at startup ([622b519](https://github.com/Fabio286/antares/commit/622b519cbb5fbe4e38a4baffb8eab169b21eed21))
* **UI:** multiple temp tabs opened switching to tables from other elements ([b35fc5b](https://github.com/Fabio286/antares/commit/b35fc5b78bdbeff1422ef088441b17c8b0df663c))
* **UI:** no round borders on left of file upload inputs ([d5b2bde](https://github.com/Fabio286/antares/commit/d5b2bde2eaf8ff3e14f49cc26acdcb201b4cb15c))


### Improvements

* **UI:** element options in setting tabs accessible directly ([71e2c91](https://github.com/Fabio286/antares/commit/71e2c911ae23e86543b2af1fa885981ff271777d))
* **UI:** improved view setting tab ([1983686](https://github.com/Fabio286/antares/commit/198368605b084bd58fd6f7ca0b19895ba23a45e6))
* **UI:** primary app color on selected text backgrouns ([756d49b](https://github.com/Fabio286/antares/commit/756d49b2596dea58376c6afa8e0bad0cd62b146c))
* **UI:** visual improvements of tables ([bc82289](https://github.com/Fabio286/antares/commit/bc82289d54550a93300fe66d7a660aa70db2fd23))

### [0.3.2](https://github.com/Fabio286/antares/compare/v0.3.1...v0.3.2) (2021-08-06)


### Features

* contextual menu option to duplicate table fields ([3abff36](https://github.com/Fabio286/antares/commit/3abff3613618ddc86e1d6c898f83bcb360e8e5d9))
* **UI:** automatic scroll on selected tab ([e834fe3](https://github.com/Fabio286/antares/commit/e834fe31ac8b73f249e3ad8654e97da834b28cfe))
* **UI:** automatic scroll to selected tab element in left bar ([04fc1bb](https://github.com/Fabio286/antares/commit/04fc1bbee0cdc3b02288ff5d3b2c402633cae1f1))
* **UI:** button to clear sidebar search input ([1573de5](https://github.com/Fabio286/antares/commit/1573de5b1f545328523aaaaac541f5a8046617be))
* **UI:** query tab name based on content ([065de3a](https://github.com/Fabio286/antares/commit/065de3a0a28a9e6667df4e41ac1c5fa5561d2171))
* **UI:** shortcuts info on empty query tab ([70354aa](https://github.com/Fabio286/antares/commit/70354aa828121004f70e91d65cb9f0a4811dce57))


### Bug Fixes

* tab selected when clicking closing cross ([07ee1ae](https://github.com/Fabio286/antares/commit/07ee1ae828bb5f9971a263f2e39e73c760fed50a))


### Improvements

* approximate table total updated on table refresh ([dea3780](https://github.com/Fabio286/antares/commit/dea378014dd45bf90f51a599b4a801e0bc22059f))
* **UI:** loading animation on tables and table context menu improvements ([372049a](https://github.com/Fabio286/antares/commit/372049ae64232e8e61a974edc8be5b319c5c0811))
* update italian translation ([cbe0e29](https://github.com/Fabio286/antares/commit/cbe0e2980a9d4562941aec37a57cc936a46f41d8))

### [0.3.1](https://github.com/Fabio286/antares/compare/v0.3.0...v0.3.1) (2021-07-27)


### Bug Fixes

* **UI:** tabs or explorebar elements selected with mouse wheel or right button ([a8a47ed](https://github.com/Fabio286/antares/commit/a8a47ed5f7d5d8cbbdd6c33ef8307d9dce5b193b))

## [0.3.0](https://github.com/Fabio286/antares/compare/v0.2.1...v0.3.0) (2021-07-23)


### Features

* close tabs if element deleted ([320aa8b](https://github.com/Fabio286/antares/commit/320aa8ba04d464f628b938b812165cd1ec786492))
* new data tabs ([ab382df](https://github.com/Fabio286/antares/commit/ab382dfbcd89f8ab38a8cbdb4d87e1705618fd0d))
* new function, procedure and scheduler tabs ([0a9983d](https://github.com/Fabio286/antares/commit/0a9983d30d6aeb9aee1c68b31a31f8c605deea45))
* new trigger function tabs ([58b91eb](https://github.com/Fabio286/antares/commit/58b91ebfe0ab200d76d4cfd442b9f2970ae97384))
* new trigger setting tabs ([f6faad9](https://github.com/Fabio286/antares/commit/f6faad98f88222500dfb7265b74c1be914b894cd))
* new unsaved change reminder ([f7a74df](https://github.com/Fabio286/antares/commit/f7a74df0097867a82a2a2d8b3c278a81897d7898))
* new view setting tabs ([003c02b](https://github.com/Fabio286/antares/commit/003c02b1fbe5aba7f53f3faa5610b0c2f7706793))
* option to restore session on startup ([adc5477](https://github.com/Fabio286/antares/commit/adc5477673603cd63fabf77a53db5397e3774e0e))
* option to select schema in query tabs ([a73a2f4](https://github.com/Fabio286/antares/commit/a73a2f483ef6927def4ba635e306277c34ae4b53))
* **UI:** empty workspace view ([e1855a2](https://github.com/Fabio286/antares/commit/e1855a262dc24363fc143a38a70154938308bd71))
* rename tabs if element is renamed ([ef21ea7](https://github.com/Fabio286/antares/commit/ef21ea74481839ba67ca79d40d5f47e1c12aebc0))
* **MySQL:** improved schema detection for queries ([5bb4e49](https://github.com/Fabio286/antares/commit/5bb4e496f289f3ae8a46f24d1a2fbb896d9da86e))
* **UI:** close temp data tabs ([88c4cdc](https://github.com/Fabio286/antares/commit/88c4cdc8e2a60ffbe26b0f831184c3a6dd9a1637))
* **UI:** display schema in data tabs ([0105733](https://github.com/Fabio286/antares/commit/01057332b090997c107bf395bb1fc3b9195e8218))
* **UI:** new table settings tabs ([7845e3e](https://github.com/Fabio286/antares/commit/7845e3e501bb7f890d07b42d4f3eb5f9f4bc8586))
* **UI:** sortable tabs ([d38097d](https://github.com/Fabio286/antares/commit/d38097d0567020b5265b5a0b347f5e1f38e0b1d4))
* **UI:** temporary table data tabs ([a87079c](https://github.com/Fabio286/antares/commit/a87079cd179033cebb6fd228ad7f1b991f3b6c46))


### Bug Fixes

* clear empty indexes and foreign keys on confirm respective modals ([04fa320](https://github.com/Fabio286/antares/commit/04fa320820df1f70a4ef05e4a6e4cbcd4081d047))
* enabled copy context on non editable rows ([525c964](https://github.com/Fabio286/antares/commit/525c964c623e7574f6abe732a2b315b8805d5eee))
* issues with trigger temp tabs ([6b725b1](https://github.com/Fabio286/antares/commit/6b725b1d40753ad89bfad6f1df57c6fb737e5262))
* manual page input not disabled when only one page is available ([62f7e57](https://github.com/Fabio286/antares/commit/62f7e57d0ccf6041b5469bec6a1864aa5b045609))
* new field default value unknown instead 'noval' ([77c5d28](https://github.com/Fabio286/antares/commit/77c5d280325792e20befc845f3a6834837131e39))
* reload twice after element rename ([1e543aa](https://github.com/Fabio286/antares/commit/1e543aa6b0b63e9134bf544682a26bd98573b794))
* solved a vulnerability in table names ([5c855a5](https://github.com/Fabio286/antares/commit/5c855a520a6bc66cc00b0b8afc6d2c03c75c0fab))
* sort order of tables is lost switching pages ([14577d1](https://github.com/Fabio286/antares/commit/14577d14bb337898a1fd0fdee1c3760812b9d21f))
* wrong editor height with some conditions ([d7fdf53](https://github.com/Fabio286/antares/commit/d7fdf53932a4d0609a88641c40d451c71b12c242))
* **UI:** multiple trigger tabs open on single click on explore bar ([e78ca24](https://github.com/Fabio286/antares/commit/e78ca2417e8f996fa0507c5a5586a75393dfe8ee))
* **UI:** not disabled buttons during save table setting tabs ([a0105cf](https://github.com/Fabio286/antares/commit/a0105cf1c37144ea27b212029d39275918f4f95e))
* tab won't open after table or view creation ([f7c3aa8](https://github.com/Fabio286/antares/commit/f7c3aa883dfcad0a28222c53cf22ab49d381559c))
* wrong loaded schema change ([c41e059](https://github.com/Fabio286/antares/commit/c41e059b0ba6d8c6d545c3b86a21a9a2abb6f537))
* **UI:** table icon in view data tabs ([f0fa7c8](https://github.com/Fabio286/antares/commit/f0fa7c81b7aa2a05833ce0b243afed39db98d66b))


### Improvements

* **UI:** improvements in setting bar connections sort ([0c29e0d](https://github.com/Fabio286/antares/commit/0c29e0d566c792ffd1b2b7045124e170b9c51985))

### [0.2.1](https://github.com/Fabio286/antares/compare/v0.2.0...v0.2.1) (2021-07-09)


### Features

* **UI:** contextual menu shortcuts to create new elements on folders ([0252a06](https://github.com/Fabio286/antares/commit/0252a064d99df09b01c020c7d10c76dd43d4ede8))
* context menu option to duplicate connections ([439356a](https://github.com/Fabio286/antares/commit/439356a01993a6a248f5a7d7df305ac5e0e63775))
* **MySQL:** possibility to set a default schema in connection parameters ([c6897af](https://github.com/Fabio286/antares/commit/c6897af22d04ed930289a55124b3e8d080fbae3a))
* **UI:** new connection add panel ([8cd76e7](https://github.com/Fabio286/antares/commit/8cd76e711c9328254d498b4f9afa221311f5a487))
* **UI:** new connection edit panel ([9af71a6](https://github.com/Fabio286/antares/commit/9af71a6e343deda1bf79d8410511cf861af3c304))
* SSH Tunnel functionality ([#81](https://github.com/Fabio286/antares/issues/81)) ([1801bef](https://github.com/Fabio286/antares/commit/1801bef019cee77a99df7e3822145ad952465abb))


### Bug Fixes

* clear corrupted configurations to avoid exceptions ([56fcc26](https://github.com/Fabio286/antares/commit/56fcc2650b93ece398118f39f027dc9520dd8a6a))
* **UI:** connection tab indicator when scrolling ([a0ab63b](https://github.com/Fabio286/antares/commit/a0ab63bdb533aac9b2bdc2ee07a3b1f2b70ea227))
* avoid to trigger schema loading multiple times ([7570b0a](https://github.com/Fabio286/antares/commit/7570b0add8cb9130f15cf8cb807a96dbfd2837d0))

## [0.2.0](https://github.com/Fabio286/antares/compare/v0.1.13...v0.2.0) (2021-07-03)


### Features

* contextual option to duplicate tables ([08d5b1b](https://github.com/Fabio286/antares/commit/08d5b1b3299adc5c53419f50892aee3b58e6fe72))
* **PostgreSQL:** trigger functions support ([75bbd5f](https://github.com/Fabio286/antares/commit/75bbd5f66e38a971482acff9dde636cf89858c8e))
* **PostgreSQL:** triggers creation ([7df0cf8](https://github.com/Fabio286/antares/commit/7df0cf83895ba784e30efa7814433cf329175364))
* **UI:** active tab animation ([978a7c5](https://github.com/Fabio286/antares/commit/978a7c5f5b314f2ba4067c86471755fdcc341b3f))
* **UI:** context option to copy cell or row value ([d868c77](https://github.com/Fabio286/antares/commit/d868c772b9e7c70e173d1f80ad8de51aa40991ef))
* **UI:** resizer border mouse hover animation ([a69bdeb](https://github.com/Fabio286/antares/commit/a69bdeb20db7d67613dace554ae37a0c5e112ec2))


### Bug Fixes

* **PostgreSQL:** error opening setting tab for some stored routines ([d96907c](https://github.com/Fabio286/antares/commit/d96907ca2de344114e3edae52843f6258468934b))
* **UI:** contextual sub-menu alignment when close to the lower edge of the window ([61a42d5](https://github.com/Fabio286/antares/commit/61a42d51f55ec3010c4ee67bad2f699ff14c9f7c))
* fields default not correctly set in table filler ([faa07a0](https://github.com/Fabio286/antares/commit/faa07a077c899af5c71124e0c20869876e57fd9a))
* rows loses internal id after export ([2d278aa](https://github.com/Fabio286/antares/commit/2d278aa14e0e5080725196538b7265ec00a7aebb))
* **UI:** editor blinking on first connection with a dark theme ([0110756](https://github.com/Fabio286/antares/commit/0110756204b79388535a74017b303e1ba41e8fd8))
* unhandled exception in connection test ([a975df3](https://github.com/Fabio286/antares/commit/a975df38dd471ab0ac8645a1021470a4600e6598))
* vulnerability in server error toast messages ([3aef7e9](https://github.com/Fabio286/antares/commit/3aef7e953ea82a9105d470cc62c68aacfc97f9d9))


### Improvements

* improved contextual menu appearance ([f74bca7](https://github.com/Fabio286/antares/commit/f74bca7bb4fc6802143446a44663fbf12319bf29))
* **UI:** increased application border-radius ([a0a025e](https://github.com/Fabio286/antares/commit/a0a025e4502141e95394ca9717b1ec65df2728c1))

### [0.1.13](https://github.com/Fabio286/antares/compare/v0.1.12...v0.1.13) (2021-06-19)


### Features

* **PostgreSQL:** alter trigger support ([5c8ee66](https://github.com/Fabio286/antares/commit/5c8ee66f432585db7bd72103fa814558bf406bcc))
* **UI:** ability to manually insert page number in DATA tabs, closes [#65](https://github.com/Fabio286/antares/issues/65) ([e2ebb04](https://github.com/Fabio286/antares/commit/e2ebb04a9047d25187889644aa625fe675de808b))
* **UI:** option to change query editors font size, closes [#77](https://github.com/Fabio286/antares/issues/77) ([e579f37](https://github.com/Fabio286/antares/commit/e579f374381b329422b646b8f7ab5acf298db981))


### Bug Fixes

* **MySQL:** pool connections not released after MySQL errors, causing endless load animation ([4133fc4](https://github.com/Fabio286/antares/commit/4133fc452fc2e961eb587590e010f4968675db7e))
* **UI:** various fixes in displaying content with small window size ([8a20bef](https://github.com/Fabio286/antares/commit/8a20befd0941cb2e6d5e29552606454bd871b092))


### Improvements

* remove comments from queries before execution ([690a454](https://github.com/Fabio286/antares/commit/690a4541f96eaf831dea07b777a421729173b654))

### [0.1.12](https://github.com/Fabio286/antares/compare/v0.1.11...v0.1.12) (2021-06-09)


### Features

* **PostgreSQL:** trigger rename and delete ([cce5adb](https://github.com/Fabio286/antares/commit/cce5adbac75170186956211b54f4db5be25aba07))


### Bug Fixes

* internal exceptions ([8742fa1](https://github.com/Fabio286/antares/commit/8742fa10f08c92a98325df50be9a7df8e36b0f2c))
* page offset not reset when selected table changes ([5562e73](https://github.com/Fabio286/antares/commit/5562e73e75c659051a49d61041d1eee9d66ff6e2))
* **MySQL:** view's data tab doesn't work with some views, closes [#71](https://github.com/Fabio286/antares/issues/71) ([9ca059d](https://github.com/Fabio286/antares/commit/9ca059d979161c0132f64db372b4ed7ecc844b2d))
* **UI:** unable to browse view's result pages ([8a7cc2a](https://github.com/Fabio286/antares/commit/8a7cc2a14fa289c2f3d9e9eb1a5435ffbbaab006))

### [0.1.11](https://github.com/Fabio286/antares/compare/v0.1.10...v0.1.11) (2021-06-02)


### Bug Fixes

* **UI:** prevent canc key to trigger delete modal when editing a row ([5e9c88a](https://github.com/Fabio286/antares/commit/5e9c88a7fd656dd69b92ba4384ca81f4e8cdd422))
* table row loses internal id after cell update ([6622756](https://github.com/Fabio286/antares/commit/66227569f4c032298e20d44c253d30109ffde0b2))
* **MySQL:** missing schema altering tables in some conditions ([faa799c](https://github.com/Fabio286/antares/commit/faa799c8ea2329e7ca1b54c9414a060bc8a2a840))
* empty offset in cell update queries ([acc1eeb](https://github.com/Fabio286/antares/commit/acc1eeb0948db35f2c9a4d85d70fb654b41b15e5))

### [0.1.10](https://github.com/Fabio286/antares/compare/v0.1.9...v0.1.10) (2021-05-29)


### Features

* key shortcuts to change DATA tab page ([f61d7ee](https://github.com/Fabio286/antares/commit/f61d7eeaf42406eb88b3285ac4606794f56e88d3))
* option to set DATA tab page size ([e71c756](https://github.com/Fabio286/antares/commit/e71c7568c09bf8ad184753d3d0f14046f1e386d0))
* prev/next buttons to browse the results pages of data tab ([79f033e](https://github.com/Fabio286/antares/commit/79f033e5245e0e744c35540d25a30b1eadc4d603))


### Bug Fixes

* **MySQL:** wrong schema in view data tab select, closes [#71](https://github.com/Fabio286/antares/issues/71) ([310cfaa](https://github.com/Fabio286/antares/commit/310cfaa3c2324b1159a46be566b6af2555dc9732))
* wrong detection of field default expressions in some cases ([04bdd08](https://github.com/Fabio286/antares/commit/04bdd085a56240273133586d23196e52341d5f27))

### [0.1.9](https://github.com/Fabio286/antares/compare/v0.1.8...v0.1.9) (2021-05-23)


### Bug Fixes

* **MySQL:** can't access tables having UNIQUE KEY, closes [#69](https://github.com/Fabio286/antares/issues/69) ([f1636f1](https://github.com/Fabio286/antares/commit/f1636f1528b5765423535f84027fdc853c58ce80))

### [0.1.8](https://github.com/Fabio286/antares/compare/v0.1.7...v0.1.8) (2021-05-22)


### Bug Fixes

* internal id not removed before row update ([0f10c9e](https://github.com/Fabio286/antares/commit/0f10c9e824b679cfebd8a31085236da3d38a7953))
* unable to add new ENUM fields ([1e37f2a](https://github.com/Fabio286/antares/commit/1e37f2a96f660a36f2739fea57ca298059e9c31a))
* unable to delete table rows ([0d61371](https://github.com/Fabio286/antares/commit/0d6137195da9e0e9afe68f6d3ebcd50e913a888e))


### Improvements

* improved the way how field default value are handled ([7a766f0](https://github.com/Fabio286/antares/commit/7a766f04e668868e8844aac1d7d445bc2da21558))

### [0.1.7](https://github.com/Fabio286/antares/compare/v0.1.6...v0.1.7) (2021-05-16)


### Bug Fixes

* row loses internal id after cell update ([854472c](https://github.com/Fabio286/antares/commit/854472c7a3d8442b1eede12f978cad5aa684094e))
* **MySQL:** connection loses schema in some conditions ([6b0b8b1](https://github.com/Fabio286/antares/commit/6b0b8b19d7176ef8647d6f401a33315f8732fdf3))
* issue with ENUM and SET fields on table filler modal ([475397c](https://github.com/Fabio286/antares/commit/475397ca34c5b7d8925e2d97d32216d5b80d8211))
* issue with ENUM and SET length when creating a new field ([7a62131](https://github.com/Fabio286/antares/commit/7a62131cc707aa1c98bb12513de76229472b7c38))
* multiple row select on sorted tables not work properly ([c7663be](https://github.com/Fabio286/antares/commit/c7663be338ccb5ff31e241e824593531ad95bd32))


### Improvements

* **core:** increased connection pool size to improve performance ([ae103e5](https://github.com/Fabio286/antares/commit/ae103e5477ad190c541d0f29e277c41de6947063))
* **MySQL:** improved connections pool handling ([434711a](https://github.com/Fabio286/antares/commit/434711a360bd7539d2ec3adec92e7ccc96fa828e))

### [0.1.6](https://github.com/Fabio286/antares/compare/v0.1.5...v0.1.6) (2021-05-08)


### Features

* **MySQL:** ENUM and SET fields support, closes [#61](https://github.com/Fabio286/antares/issues/61) ([bebba64](https://github.com/Fabio286/antares/commit/bebba64d06532990405763284e27cb768dc050f7))


### Bug Fixes

* better detection and handling of field default type ([3baf6fa](https://github.com/Fabio286/antares/commit/3baf6fa1736a405c95fb02d17c11514861ca9e04))
* no quotes around strings in field default custom value ([29e2d92](https://github.com/Fabio286/antares/commit/29e2d92b5bf66ff9e80bb1fee1274967c4418601))
* **UI:** data type figure twice on type select ([9dfe7cc](https://github.com/Fabio286/antares/commit/9dfe7cca2234ce6de512bb4c21205c2217e7f765))
* support to mDNS/zeroconf in snap build, closes [#58](https://github.com/Fabio286/antares/issues/58) ([35ef070](https://github.com/Fabio286/antares/commit/35ef070725f5779923bf3ad428b44accddf22dbe))


### Improvements

* italian translation updated ([5dc0b0b](https://github.com/Fabio286/antares/commit/5dc0b0bea40f9d5a5944af2f1c5dc6ff3e60c396))

### [0.1.5](https://github.com/Fabio286/antares/compare/v0.1.4...v0.1.5) (2021-04-30)


### Bug Fixes

* **MySQL:** multiple queries non properly split in some cases ([5208ec1](https://github.com/Fabio286/antares/commit/5208ec171b44da0e6bfa93f15bfedd03ef2aa868))
* % character not properly escaped, closes [#60](https://github.com/Fabio286/antares/issues/60) ([ecfb732](https://github.com/Fabio286/antares/commit/ecfb732c265a5485e131e75f3d20ff07d9409753))
* semicolon inside strings breaks queries, closes [#59](https://github.com/Fabio286/antares/issues/59) ([1b09909](https://github.com/Fabio286/antares/commit/1b0990912627a3a4a4e8d62b4593f8a7aa3a7fe5))


### Improvements

* **UI:** new application icon ([5822b3d](https://github.com/Fabio286/antares/commit/5822b3df432e0a2b305d0ff37a20dc466c3a3992))

### [0.1.4](https://github.com/Fabio286/antares/compare/v0.1.3...v0.1.4) (2021-04-22)


### Features

* query results export ([1d363f7](https://github.com/Fabio286/antares/commit/1d363f755e025d0fc6fec61cbd47ff87a8f25728))
* **UI:** canc press to delete selected rows ([20cba6e](https://github.com/Fabio286/antares/commit/20cba6ee9bc1daa902b04d6e2ddcb31d04fbf805))
* **UI:** ctrl+s shortcut to save changes ([16e17b3](https://github.com/Fabio286/antares/commit/16e17b39b6c8b561cc018d02afee2276190ce304))
* **UI:** format and clear queries ([9ffd443](https://github.com/Fabio286/antares/commit/9ffd443a66303f88fc4529896f6d1d7917454f7a))


### Bug Fixes

* launch from shortcut of procedures or functions with parameters without name dont works ([f82dbd2](https://github.com/Fabio286/antares/commit/f82dbd24dcef7b4d8d127a604e256b3f79a6c617))
* wrong changelog in some cases ([a41cf1a](https://github.com/Fabio286/antares/commit/a41cf1ab5662f5f5fdedff4a9e1c626c23071377))
* **UI:** data type not listed in selection if not present in global types ([6eb2977](https://github.com/Fabio286/antares/commit/6eb2977568987b9440b62ae7dbd7183338bfcc9b))


### Improvements

* **UI:** improved connection status indicator ([5ceddb8](https://github.com/Fabio286/antares/commit/5ceddb8e00f3bc1984b8e47de270dc39b367903f))

### [0.1.3](https://github.com/Fabio286/antares/compare/v0.1.2...v0.1.3) (2021-04-17)


### Features

* **PostgreSQL:** functions management ([cd31413](https://github.com/Fabio286/antares/commit/cd3141325681ea572c06b8998dd7bd334ceb3236))
* **PostgreSQL:** procedure language select ([b33199e](https://github.com/Fabio286/antares/commit/b33199ea59c60b467601f333857494aa40adf4e8))


### Bug Fixes

* **MySQL:** invalid JavaScript datetime values not shown ([dcccb54](https://github.com/Fabio286/antares/commit/dcccb544f9ec24ad693c9e81fb4bcfbdbb7cc4e1))
* approximate row count shown for results less than 1000 ([a6b75ad](https://github.com/Fabio286/antares/commit/a6b75ad0dc0d884332464c277e8542b2698630b9))
* field apparently loses index or foreign key on rename in table editor ([7d2ace9](https://github.com/Fabio286/antares/commit/7d2ace94562f8da307b15b83c89d919727d800c8))


### Improvements

* **MySQL:** improved the way to get routine and functions parameters ([90fd9db](https://github.com/Fabio286/antares/commit/90fd9db917c40262f2bc2501ab86f5feba3d8db4))
* **UI:** improved table fields suggestion in query editor ([c22187c](https://github.com/Fabio286/antares/commit/c22187c3053aef368a351cc35e2f1d407ecde209))

### [0.1.2](https://github.com/Fabio286/antares/compare/v0.1.1...v0.1.2) (2021-04-11)


### Features

* in-app last release changelog ([1e938ad](https://github.com/Fabio286/antares/commit/1e938adc5d8eb5ad16ab16342375eecd88f68d20))
* **PostgreSQL:** edit timezone in cell editor ([8735a0c](https://github.com/Fabio286/antares/commit/8735a0c5f9e5b6b3bcaadf37ce158aa7beae2c48))
* **PostgreSQL:** procedures management ([3dde1c1](https://github.com/Fabio286/antares/commit/3dde1c109e23342d94362626ef7350dc123ea859))
* **PostgreSQL:** support of arrays in table settings ([d0b3e1b](https://github.com/Fabio286/antares/commit/d0b3e1b1b8be9d2c038d70e16d4478671315de8f))


### Bug Fixes

* cell edit doesn't properly use primary or unique index to update if both present, closes [#51](https://github.com/Fabio286/antares/issues/51) ([55932fe](https://github.com/Fabio286/antares/commit/55932fe11583bd5ff48f82b8408965adba4f5071))
* deletion of rows from query results ([c20bff7](https://github.com/Fabio286/antares/commit/c20bff7bcbe340ac99ebcacaba3359edd61c068a))
* no foreign key select when cell value is NULL, closes [#50](https://github.com/Fabio286/antares/issues/50) ([9f5ec02](https://github.com/Fabio286/antares/commit/9f5ec0276c92904975fdaea34b4c845c92bfe8d4))
* wrong datetime conversion when updating a row without an unique key ([d374372](https://github.com/Fabio286/antares/commit/d374372e208318d7e50b258a8041145bdf7992c5))
* **PostgreSQL:** issue with selected schema different than public ([49a4e1c](https://github.com/Fabio286/antares/commit/49a4e1cb7b24642641265d5830d3fee370cceeb4))
* **UI:** white readonly inputs with dark theme ([bb5f446](https://github.com/Fabio286/antares/commit/bb5f44681f87aacf2cd2f60a6d958c5732289790))


### Improvements

* **UI:** improved setting modal rendering ([be816e8](https://github.com/Fabio286/antares/commit/be816e85888b4f3d26cbb9caac0adbc4dde0ea94))

### [0.1.1](https://github.com/Fabio286/antares/compare/v0.1.0...v0.1.1) (2021-04-03)


### Features

* scratchpad to save persistent notes ([e349dd5](https://github.com/Fabio286/antares/commit/e349dd5eaba608591257f2799b830805e4936c27))
* **PostgreSQL:** foreign keys management ([fe4c8e1](https://github.com/Fabio286/antares/commit/fe4c8e12b39dd3cdfc233f07e3fe2ff0676252b0))
* **PostgreSQL:** indexes management ([9ca03f4](https://github.com/Fabio286/antares/commit/9ca03f462560b634970a19d3d97b878d60509acc))
* **PostgreSQL:** table fields edit ([e3f259c](https://github.com/Fabio286/antares/commit/e3f259c6e8327d71bd7dd0a9c33d957dc6ca1fb8))
* **PostgreSQL:** tables addition ([feef5e3](https://github.com/Fabio286/antares/commit/feef5e30eec915cbb219223cc428bd4e98d2e9c5))
* **PostgreSQL:** unique keys management ([614e0d3](https://github.com/Fabio286/antares/commit/614e0d32758c13b59139d349d4682a5bafc3ca88))
* **PostgreSQL:** views management ([99f7511](https://github.com/Fabio286/antares/commit/99f7511c4d5fab4030b30d5134cd03248167faea))
* **UI:** light theme ([2806976](https://github.com/Fabio286/antares/commit/280697698ea5fae6d54326970c823878888c196c))


### Bug Fixes

* **UI:** editor theme preview not properly loaded in some cases ([c981244](https://github.com/Fabio286/antares/commit/c981244d7aa93ca18ca2de44bf8df06f253b9d20))
* fields of ref. table not automatically loaded in foreign keys modal ([e7401cc](https://github.com/Fabio286/antares/commit/e7401cc96e76e00100a88eea9f40541fd8027adb))
* hide update tab for Windows Store distributions ([dcb135d](https://github.com/Fabio286/antares/commit/dcb135dd015b8f8c6cfb44021211bb8cf3089192))

## [0.1.0](https://github.com/Fabio286/antares/compare/v0.0.20...v0.1.0) (2021-03-21)


### Features

* **PostgreSQL:** database in connection parameters ([9645702](https://github.com/Fabio286/antares/commit/964570247ff5b7b8317419730eec5bed4f0f0580))
* **PostgreSQL:** edit array and text search fields ([fc65114](https://github.com/Fabio286/antares/commit/fc651149b95399c52d2d63e946731e9c1b0303a9))
* **PostgreSQL:** insert and edit blob fields ([1f80a64](https://github.com/Fabio286/antares/commit/1f80a64fe1400baacca26f1a762c5aeb4ef6350d))
* **PostgreSQL:** partial postgre implementation ([d892fa6](https://github.com/Fabio286/antares/commit/d892fa6fb3e86fbb96887d8eb67319ae855260a1))
* **PostgreSQL:** support to microseconds ([d465e18](https://github.com/Fabio286/antares/commit/d465e18dba8ea3aa00726e33f9b1f70ca4c0683c))
* **UI:** support to boolean fields ([ffb1712](https://github.com/Fabio286/antares/commit/ffb1712a593d1421793011e48a17369b884ea3c0))


### Bug Fixes

* update or delete rows with more than one primary key ([22a8c25](https://github.com/Fabio286/antares/commit/22a8c25717a4d4b285855426098a3a2846ce7448))
* **MySQL:** handle NEWDECIMAL data type ([a1c6be3](https://github.com/Fabio286/antares/commit/a1c6be372b570cf13e89ef7ecf9b7a7c033a9293))
* **PostgreSQL:** issue getting foreign keys informations ([db47b40](https://github.com/Fabio286/antares/commit/db47b4040a5282a6ac0711b1926c4c2ac867999e))
* remove last char from datetime and time if is a dot ([e89911b](https://github.com/Fabio286/antares/commit/e89911b1851c19813d4acf2c79adfbc2ac7c1112))
* **PostgreSQL:** single quote escape ([9f6a183](https://github.com/Fabio286/antares/commit/9f6a183d9b293dfe9ad9f3759f2375f05f37db8e))
* **PostgreSQL:** various issues in query results ([fccfe92](https://github.com/Fabio286/antares/commit/fccfe92453325cd54c0331cc5670af0a56822c5b))
* schema content not loaded if selected with right click ([8a6c59f](https://github.com/Fabio286/antares/commit/8a6c59f7ce7d051315b04cea38a96e4739b5b9d3))

### [0.0.20](https://github.com/Fabio286/antares/compare/v0.0.19...v0.0.20) (2021-03-13)


### Features

* **UI:** loader layers on query and data tabs ([b232a3b](https://github.com/Fabio286/antares/commit/b232a3bb5ff7e38c83aa33e8b96ec7202bc4881e))
* **UI:** row markers in sql editors ([ddfb713](https://github.com/Fabio286/antares/commit/ddfb7131248a47fa2055ccfb72e223986a17f986))


### Bug Fixes

* **UI:** avoid unnecessary updates when cell content not change ([e9a26c1](https://github.com/Fabio286/antares/commit/e9a26c1bc0641b7087d8143cc948405850d7552f))
* **UI:** row mark not applied on first click ([25d72e3](https://github.com/Fabio286/antares/commit/25d72e39529884c09cf1286ff64ba00c8a5c7b24))
* **UI:** table rows lose internal id after an update ([76c5c0c](https://github.com/Fabio286/antares/commit/76c5c0c680521b4a20de1f12bab25314ac084d5c))

### [0.0.19](https://github.com/Fabio286/antares/compare/v0.0.18...v0.0.19) (2021-03-05)


### Features

* **UI:** modal that shows process query ([07f60c3](https://github.com/Fabio286/antares/commit/07f60c39173e9db452909d74573c3aecf4b6466b))
* processes list tool ([049143d](https://github.com/Fabio286/antares/commit/049143d143d8187bfcb6377f2bf374c471c28046))
* **MySQL:** support to new mysql8 authentication, closes [#45](https://github.com/Fabio286/antares/issues/45) ([db44306](https://github.com/Fabio286/antares/commit/db4430609e22816f4a3a8ecdbf61e9b51cde2579))
* context menu shortcut to set NULL a table cell ([71b4310](https://github.com/Fabio286/antares/commit/71b43101172c27d810d533c936534bcf089dbca2))
* **UI:** esc key to cancel cell edit ([45351fa](https://github.com/Fabio286/antares/commit/45351faeaea6ad4af8280da6c0ec1b4ded0f86fe))
* setting to enable beta updates (future use) ([b1ea32b](https://github.com/Fabio286/antares/commit/b1ea32b68024593481120e2ef67642e127554888))
* **UI:** query duration calc ([777b73f](https://github.com/Fabio286/antares/commit/777b73fa6f9d6f7806e0d3d07589dfaee0c40786))


### Bug Fixes

* **MySQL:** wrong TIMESTAMP fields length ([201fad9](https://github.com/Fabio286/antares/commit/201fad9265e01e19ae4c8dc16bff84ee9dc9c894))
* **UI:** modal processes list does not regain size on window resize ([5d7efa7](https://github.com/Fabio286/antares/commit/5d7efa75b76f59b85654603b4df8035a36af0576))
* **UI:** wrong height in scrolling tables in some cases ([4862d51](https://github.com/Fabio286/antares/commit/4862d51fba863e055ca6735586b0abe4894037eb))


### Improvements

* **UI:** big performance improvement in tables rendering ([39ca197](https://github.com/Fabio286/antares/commit/39ca1974bcea84c9047779893ed3f458300474e3))
* **UI:** improvements of date time inputs ([b4ead69](https://github.com/Fabio286/antares/commit/b4ead6992c8ddc172380a97e7aa125e0dd078f1e))

### [0.0.18](https://github.com/Fabio286/antares/compare/v0.0.17...v0.0.18) (2021-02-25)


### Features

* **UI:** context menu for input and textarea tags ([b54fefb](https://github.com/Fabio286/antares/commit/b54fefbf255c91f3cdd0c52b917b239ea40dae16))
* **UI:** html, xml, json, svg and yaml editor modes in long text fields edit ([9a1bf32](https://github.com/Fabio286/antares/commit/9a1bf3212850d3783ac6382f8a980eb25c4f4226))
* **UI:** run procedures/functions from sidebar context menu ([219da0a](https://github.com/Fabio286/antares/commit/219da0aba46839295807a01056199d42584e0af9))
* **UI:** run routines/functions from settings tab ([7e81671](https://github.com/Fabio286/antares/commit/7e8167154ffd64e46d78a50cd13cf90cee61370c))
* **UI:** search filter in explore bar ([2f58007](https://github.com/Fabio286/antares/commit/2f58007af4f32207fe4be9fc15bb43916e8e0abc))
* **UI:** sticky schema names in explore bar ([110b0b4](https://github.com/Fabio286/antares/commit/110b0b414cef25395ae28493032c2048307e4783))


### Bug Fixes

* **MySQL:** issue obtaining routine/function parameters ([3aa2159](https://github.com/Fabio286/antares/commit/3aa2159a1ae3b6785646fc7ac1e866cb0277d087))
* issue managing function/routine parameters ([76d92cd](https://github.com/Fabio286/antares/commit/76d92cd106b0409e8752c43d7d587d09dd3e1e32))
* **UI:** data tab opened when non-table element is selected ([dbab06f](https://github.com/Fabio286/antares/commit/dbab06fcb80ccdae85215ceae9ba24af3e7ff263))
* **UI:** elements from previous selected schemas in query suggestions ([c8545a2](https://github.com/Fabio286/antares/commit/c8545a250bc696c339e418a69a2942d5bac10cbf))
* disabled sort for fields without a name property ([3b37b74](https://github.com/Fabio286/antares/commit/3b37b7432e969e6315ebd6ed74905ec3980a049c))
* prevents F5 shortcut to run in non-selected workspaces ([7c4ca99](https://github.com/Fabio286/antares/commit/7c4ca999ce64af8077d29e419f430d5beaaead93))
* support of bit fields in table filler ([94c4952](https://github.com/Fabio286/antares/commit/94c49523197284510361ebbb6984816a3bb1b243))

### [0.0.17](https://github.com/Fabio286/antares/compare/v0.0.16...v0.0.17) (2021-02-17)


### Features

* Added french language ([18a93ef](https://github.com/Fabio286/antares/commit/18a93ef1aae530e69c9062bbeb08a3beec206eda))
* fake table data generator ([a176174](https://github.com/Fabio286/antares/commit/a176174b8d7dc232920f4cd7c5e3f8e4c58d51a0))
* min and max option for random floats and numbers ([6c62052](https://github.com/Fabio286/antares/commit/6c62052b4764731c774fef90784342447b36deb7))
* support to fake data locales ([970de49](https://github.com/Fabio286/antares/commit/970de4962b3bffec271bfa6d4747e6fb9d408ba6))


### Bug Fixes

* **UI:** file uploader in table filler ([b5a8283](https://github.com/Fabio286/antares/commit/b5a828309f067636eae2120032f07e01233706e2))
* **UI:** no foreign key select editing query results ([5b21d17](https://github.com/Fabio286/antares/commit/5b21d17f3a8f2482c3aafe85f26c34cd3c0a1fcf))
* cut faker text based on field length ([288ff4c](https://github.com/Fabio286/antares/commit/288ff4c1a1c77f4b8b86b24649d805836366fdd3))
* wrong date or time detection in field default ([9d5ebef](https://github.com/Fabio286/antares/commit/9d5ebefdced999af595f3d8dc2fac2b18fa8258b))
* **UI:** better text on ssl file selectors ([9a19085](https://github.com/Fabio286/antares/commit/9a190854fe3c73ed4e7f89545ff259e15ee9f947))
* **UI:** wrong length for char fields on table header ([0f69d1d](https://github.com/Fabio286/antares/commit/0f69d1dbb7958e45059b6b738c845abea1ad3225))


### Improvements

* **core:** bulk inserts support ([b0576ac](https://github.com/Fabio286/antares/commit/b0576acdf65d41c1c8e0b0bca6cf6522dcb372be))

### [0.0.16](https://github.com/Fabio286/antares/compare/v0.0.15...v0.0.16) (2021-02-06)


### Features

* MySQL and MariaDB auto detection ([02c03e3](https://github.com/Fabio286/antares/commit/02c03e3d266052872ac8edeb159ec8182f41c6a5))
* **UI:** enanched file upload input ([a0d8552](https://github.com/Fabio286/antares/commit/a0d85520fb0669d5eec4475f5e255adb1e2a0159))
* support to ssl connections ([4e72bb1](https://github.com/Fabio286/antares/commit/4e72bb15874324214aa0f5b89057cdd565744468))
* **UI:** database version in app footer ([15417e8](https://github.com/Fabio286/antares/commit/15417e8a776c6aa9f90762d198d70b26163bb2df))
* **UI:** resize query editor area ([88ab7c5](https://github.com/Fabio286/antares/commit/88ab7c5a62654c6a6026b63464224226d33b1950))
* delete rows from tables without a primary key ([574d493](https://github.com/Fabio286/antares/commit/574d4939083577ffcb8e7c65f572c364eb8415fb))
* edit rows from tables without a primary key ([5940b0b](https://github.com/Fabio286/antares/commit/5940b0b84207093da141b5c617c41e0a18fcb1d7))


### Bug Fixes

* compatibility with electron-store 7 ([bacf458](https://github.com/Fabio286/antares/commit/bacf45893676cb0744907703f6534ffd472bd1dd))
* edit bit fields ([ede6fe8](https://github.com/Fabio286/antares/commit/ede6fe81cefc91cdce2bbb0cd7cd6f85bbca99b8))

### [0.0.15](https://github.com/Fabio286/antares/compare/v0.0.14...v0.0.15) (2021-01-23)


### Features

* functions and schedulers in query suggestions ([8ff6e70](https://github.com/Fabio286/antares/commit/8ff6e70145ed2a207ae8b23a2c688258382a5d74))
* loading animation in properties tabs ([1cf6485](https://github.com/Fabio286/antares/commit/1cf64858964f4894913db42f7c268013bb06e40b))


### Bug Fixes

* error retriving dato of some schedulers ([b9ed8dd](https://github.com/Fabio286/antares/commit/b9ed8dd610e3be1489e01cf53f7d632cb1bd6ac5))
* unable to call stored routines from query tabs ([4923128](https://github.com/Fabio286/antares/commit/4923128236131482ca948ae8052c294bd9269ed0))


### Improvements

* better fields type detection ([4bc9bbf](https://github.com/Fabio286/antares/commit/4bc9bbfb34ebdc51061f718cdf9cbca8507fa0f4))
* big performance improvement in database structure loading ([a11bac5](https://github.com/Fabio286/antares/commit/a11bac504cd4ee865ea6c614a15ee809dc38202e))

### [0.0.14](https://github.com/Fabio286/antares/compare/v0.0.13...v0.0.14) (2021-01-16)


### Features

* export data tables to json or csv file ([0cbea9d](https://github.com/Fabio286/antares/commit/0cbea9d1007304a5b9cf893d165b4b4104266651))
* functions creation ([49d7172](https://github.com/Fabio286/antares/commit/49d71722e26172232f7b54c6568e1e588ce0d049))
* functions delete ([59a50bc](https://github.com/Fabio286/antares/commit/59a50bc014facc9643f9153cff61dc9d5a8605a9))
* functions edit ([41d75b1](https://github.com/Fabio286/antares/commit/41d75b127cbcf1481fd259a14e6e7688638e18a4))
* scheduler edit ([ceab4ef](https://github.com/Fabio286/antares/commit/ceab4ef243881ba64517fb95320844a21fce4849))
* schedulers creation ([dbe7b9d](https://github.com/Fabio286/antares/commit/dbe7b9dd239248e806377ae6236b477456f175a3))
* schedulers delete ([1e7d4ca](https://github.com/Fabio286/antares/commit/1e7d4ca347f4b9337ff266ec78bb4bbc6dd20d4d))
* triggers and stored routines in sql suggestions ([e351c90](https://github.com/Fabio286/antares/commit/e351c903a8a8d7e908d6a7d54c0491438ac6f024))


### Bug Fixes

* error with empty functions/procedures ([f150508](https://github.com/Fabio286/antares/commit/f1505085477a760a768a7d245c9517a858c1379c))
* removed internal row _id from exported files ([c0a32c0](https://github.com/Fabio286/antares/commit/c0a32c040e653729ef80d580d6dd1796d1b2adcd))

### [0.0.13](https://github.com/Fabio286/antares/compare/v0.0.12...v0.0.13) (2021-01-06)


### Features

* option to toggle line wrap mode ([d94b49f](https://github.com/Fabio286/antares/commit/d94b49febf54b0200127859f2a8ed7ef591e56ab))
* select definer in view creation/edit ([ab307f8](https://github.com/Fabio286/antares/commit/ab307f82b1d78c5f9571233090b6678a964bd674))
* stored routines creation ([3bcd02f](https://github.com/Fabio286/antares/commit/3bcd02fc4ea9a4b780305212f906d6d78c7a8dae))
* stored routines delete ([aa33850](https://github.com/Fabio286/antares/commit/aa3385028685417860b3ce985cc7a74f9da377ad))
* stored routines edit ([82fdc0b](https://github.com/Fabio286/antares/commit/82fdc0bcd7514b321c1c9852a773adacf81baf87))
* triggers creation ([d695c9f](https://github.com/Fabio286/antares/commit/d695c9f8d2418a6a4523a7a242fa1a8cba80e035))
* triggers delete ([b32132a](https://github.com/Fabio286/antares/commit/b32132ad84d5798555b80eec3c624b681c37c339))
* triggers edit ([3126625](https://github.com/Fabio286/antares/commit/3126625461f4b6d68d641b6b0eda8fcd390bb636))
* views creation ([8c4aaec](https://github.com/Fabio286/antares/commit/8c4aaec167f58333a343b52927205b68137ad408))
* views deletion ([dcf469e](https://github.com/Fabio286/antares/commit/dcf469ebed6252b4a496800206e0c34cd83b1f5e))
* views edit ([56f2a27](https://github.com/Fabio286/antares/commit/56f2a27f0059cc10316204210db078a97408973c))


### Bug Fixes

* breadcrumb not change after table rename ([b6b7be0](https://github.com/Fabio286/antares/commit/b6b7be098ad5ab4d55bfe05a7f862f045c1f54da))
* unable to rename views ([b7053bd](https://github.com/Fabio286/antares/commit/b7053bdf8036d027e1685d6b5080d6b927a80e08))
* wrong new stored routine modal icon ([0ec2710](https://github.com/Fabio286/antares/commit/0ec2710872c692b3feac076a3250d3b760af4009))
* wrong or duplicate fields in some queries ([0df2b83](https://github.com/Fabio286/antares/commit/0df2b836b15436a2397d6a2202bd049b5cd53de4))

### [0.0.12](https://github.com/Fabio286/antares/compare/v0.0.11...v0.0.12) (2020-12-24)


### Features

* better security connections credentials storage ([fc35f27](https://github.com/Fabio286/antares/commit/fc35f271d7fe384cd786ce33547c0ef17135ddd8))
* option to change editor theme ([a95b8d1](https://github.com/Fabio286/antares/commit/a95b8d188cfcc8f563ad73b4f0b676d068775d36))
* option to toggle editor auto completion ([155154b](https://github.com/Fabio286/antares/commit/155154b43d0cd02ae875ded3ce865a37a999da5c))
* query editor auto-completer for tables and columns ([cb1fce6](https://github.com/Fabio286/antares/commit/cb1fce6f998ea7332886820910e245ab19416a9d))

### [0.0.11](https://github.com/Fabio286/antares/compare/v0.0.10...v0.0.11) (2020-12-15)


### Features

* auto focus on first input in modals ([1476e89](https://github.com/Fabio286/antares/commit/1476e899d164562f12342ced8c76903b9bdcfa55))
* foreign keys management ([206597e](https://github.com/Fabio286/antares/commit/206597e5b891e13e6f7635075bd11599355ab778))
* improved data table sorts ([5712b80](https://github.com/Fabio286/antares/commit/5712b8002203b32027f0e820f98a61e2ec965e79))
* query tabs auto focus ([f81312a](https://github.com/Fabio286/antares/commit/f81312aeb02ef55affd2ae9e81a9b4cb4c2e6da2))


### Bug Fixes

* data tab sort not maintained at refresh ([15b08d7](https://github.com/Fabio286/antares/commit/15b08d7ea858cb28111c7b548af9a13b1bf0da91))
* deletion of rows with non-numeric ID ([d385832](https://github.com/Fabio286/antares/commit/d38583262e672a2b47c5ad0aca0f13c129830a7b))
* file field editor not show ([9291a7a](https://github.com/Fabio286/antares/commit/9291a7a7b41e7aeb9b65c7f32e496f523e482272))
* improved changes dedection in props tab ([acebe43](https://github.com/Fabio286/antares/commit/acebe435ff6fa1581692fbf7ee1bc23b334e3947))
* some properties do not reset after fields changes ([3ed5ea0](https://github.com/Fabio286/antares/commit/3ed5ea023e1852d724b2b59ab156f8722876f85b))
* unable to switch tabs when no table selected ([c545815](https://github.com/Fabio286/antares/commit/c5458159d1e30cecf6615086c074d98b4b599637))
* wrong field type detection ([5cfdc9b](https://github.com/Fabio286/antares/commit/5cfdc9b92d4b778a7863b02fd64e6445236c89bc))

### [0.0.10](https://github.com/Fabio286/antares/compare/v0.0.9...v0.0.10) (2020-12-04)


### Features

* approximate totals in table tata tab ([e95d29c](https://github.com/Fabio286/antares/commit/e95d29c7c37e24e7cc14b466f9b539fa667042c2))
* create new tables ([e6602d1](https://github.com/Fabio286/antares/commit/e6602d1bfa9ca10c6bb078ee80ddc94fb338763d))
* display all keys in properties tab ([27769f2](https://github.com/Fabio286/antares/commit/27769f204f731d20c7ba2f838c02b7c2f28fa0c3))
* drop and truncate tables ([a4122b4](https://github.com/Fabio286/antares/commit/a4122b4eaaa5b30d97ba5a93df8c9d21c30bc40b))
* index management ([41505bd](https://github.com/Fabio286/antares/commit/41505bde6547c0af3c3413248ad8a0d182838bb1))
* tables options edit ([0805b96](https://github.com/Fabio286/antares/commit/0805b96a75e439a7d65e8341ecc86fa938679a9f))
* unsaved changes reminder ([33d1fa2](https://github.com/Fabio286/antares/commit/33d1fa22905f477924292135b0dcfefe168ee641))


### Bug Fixes

* index deletion issue ([f8cf90a](https://github.com/Fabio286/antares/commit/f8cf90a89e7367c95e164b7dc669506df392b700))
* some problems with properties and data tabs when changing database from sidebar ([0fe7157](https://github.com/Fabio286/antares/commit/0fe71572a5e74c17a5c66237351bb0b02c33e824))
* sqlEscaper function wrong quotes conversion ([dfb24c6](https://github.com/Fabio286/antares/commit/dfb24c65f3c395d78d27a2f29e9aa8eeb427cff7))

### [0.0.9](https://github.com/EStarium/antares/compare/v0.0.8...v0.0.9) (2020-11-13)


### Features

* ability to edit table fields ([249926b](https://github.com/EStarium/antares/commit/249926b8e040d62d50244362b7f999f26337b93c))
* support to aliased tables ([1658432](https://github.com/EStarium/antares/commit/1658432fd30073ba3bffb39b5c4ca69194ae1330))
* table fields addition ([0765403](https://github.com/EStarium/antares/commit/07654039b6a99f3115c378b53d659593e5c81f35))
* table fields deletion ([242ddec](https://github.com/EStarium/antares/commit/242ddec744814d15657db1ca88b2d865045ea219))
* **ui:** display table properties tab ([2dc16e8](https://github.com/EStarium/antares/commit/2dc16e8ea8d6d9b79288335888e155ff180eebf5))


### Bug Fixes

* duplicate header fields on join result tables ([ea9b489](https://github.com/EStarium/antares/commit/ea9b489f5f45cffa4a7ac87873fff070205e88c4))
* F9 key shortcut refresh all query tabs instead of just selected one ([c9ba2e5](https://github.com/EStarium/antares/commit/c9ba2e5962eae1afc46daf35e55fb0ea5c3af5a4))
* issue with tabs horizontal scroll with wheel ([c393f86](https://github.com/EStarium/antares/commit/c393f86947d1f65f896cadaa39d53f13e0a1f4eb))
* zero fill field option was not saved ([3e5770f](https://github.com/EStarium/antares/commit/3e5770f7de51bdf2bc0f1f38c7ceb9ef0f4dcd00))
* **mysql:** error getting foreign key list ([ee18388](https://github.com/EStarium/antares/commit/ee183886f64947305cc4f0d38dbdf7919953ec01))
* wrong result fields type and order with some queries ([a8cd177](https://github.com/EStarium/antares/commit/a8cd17748f4ac7d75092f65ae7ca5f96a8a9e8c5))

### [0.0.8](https://github.com/EStarium/antares/compare/v0.0.7...v0.0.8) (2020-10-18)


### Features

* **render:** field type and length on table header mouse hover ([04804b0](https://github.com/EStarium/antares/commit/04804b07c71cec271c31ace13bd41b2c7415e892))
* close modals pressing ESC ([d563cec](https://github.com/EStarium/antares/commit/d563cec70d996f66c4f724bba7de618fc8678e66))
* data table autorefresh, closes [#36](https://github.com/EStarium/antares/issues/36) ([9ecd888](https://github.com/EStarium/antares/commit/9ecd88870d1fcf32bb2c970a1506206c477810a0))
* pie chart with table size in database explore bar ([426628f](https://github.com/EStarium/antares/commit/426628f268c77496a13b3498f03fd7b11fee299a))
* query and data tabs keyboard shortcuts (F5, F9) ([0bf2c8d](https://github.com/EStarium/antares/commit/0bf2c8dc9dd9bdf7a8f48bed61eed7f1f1aacf71))


### Bug Fixes

* context menu outside window when near bottom or right edge ([d4ecaf6](https://github.com/EStarium/antares/commit/d4ecaf65e56044170139bac61c3ee69efc35a8f0))
* disable cell editor for not editable results ([b7c779e](https://github.com/EStarium/antares/commit/b7c779eef63c257c166e7128ea643bdd6142aa88))
* missing connection name when "ask for crendential" selected ([c70e5b4](https://github.com/EStarium/antares/commit/c70e5b422c3534e92a64a0b534eb58663621489c))
* missing header for some query results ([d560c38](https://github.com/EStarium/antares/commit/d560c384f5aed58ea975935975843c3b9061dd85))
* no connection passed to connection's edit modal ([ce25cd0](https://github.com/EStarium/antares/commit/ce25cd0a3130db486ea4da24dd393d45c2ef9e0d))

### [0.0.7](https://github.com/EStarium/antares/compare/v0.0.6...v0.0.7) (2020-10-03)


### Features

* Database creation ([3d0a83f](https://github.com/EStarium/antares/commit/3d0a83f2cf68c4dd412fd7679c39d63f081b7c19))
* Database deletion ([4288a1f](https://github.com/EStarium/antares/commit/4288a1fd331f4a28de2e756f898d208a6a6599c4))
* Edit database collation ([54717e1](https://github.com/EStarium/antares/commit/54717e1f6a36ec0b3dd096d0e1e747512f6dda09))
* Field comment on mouse over a table field name ([2554444](https://github.com/EStarium/antares/commit/2554444322b59a6b1ab3ff05ccf8604bf6f8c8b8))
* Support to multiple queries in the same tab ([48f77ba](https://github.com/EStarium/antares/commit/48f77bae01efbff40bd0f5ce8c66e2619f44bf3a))
* Update italian translation ([89c3dc9](https://github.com/EStarium/antares/commit/89c3dc9fede63c77eb22b48df1a375ea44830306))
* **Spanish translation** thanks to 
[hongkfui](https://github.com/hongkfui) ([#32](https://github.com/EStarium/antares/pull/32))

### Bug Fixes

* Cell update soft reload doesn't apply changes ([1b04b21](https://github.com/EStarium/antares/commit/1b04b216b21b697e47062a9366bc1b6a040a1a72))
* Empty databases not shown in explore bar ([3e737cb](https://github.com/EStarium/antares/commit/3e737cba62f795f225e944939c6bff04b27fa3d4))
* Glitch on table data tab ([10b426b](https://github.com/EStarium/antares/commit/10b426b90b6b9461cfffce3026c982463f6e0599))
* Lack of loading progressbar when an update is available ([86aec4f](https://github.com/EStarium/antares/commit/86aec4f5e41c059e88066a01f0d85155de99a5ee))
* Missing schema when queryng INFORMATION_SCHEMA ([530d1bd](https://github.com/EStarium/antares/commit/530d1bd43fa95de05f594b9b5cae2f4b397f96e0))
* Prevent multiple app instances ([12fbe8c](https://github.com/EStarium/antares/commit/12fbe8c1a03259648554f2a5c69b5abbedc18a48))
* Several fix on data and query tabs ([530907d](https://github.com/EStarium/antares/commit/530907d097ac4d995e1bfcb02e6c890fd6007e21))
* Unable to obtain fields informations for some queries ([43c7072](https://github.com/EStarium/antares/commit/43c7072c1c83a2455ae48a37be69b444b3eb6560))
* Unable to obtain keyUsage informations when adding new row ([023c6a6](https://github.com/EStarium/antares/commit/023c6a633a7f268b1a97b748ad08d2416cc30ffe))
* Value overridden when join tables with fields with same name ([78965d2](https://github.com/EStarium/antares/commit/78965d23e3efb7d8d6d110d79142966e57200757))
* Wrong field names when join tables ([ad0bad8](https://github.com/EStarium/antares/commit/ad0bad8486c3d67ec14ec1aed3d8aff6cce9df87))
* Wrong italian translation ([b29e07c](https://github.com/EStarium/antares/commit/b29e07c3b722aec7e78f3cef2e357a53cbcac474))
* Wrong schema fetching table fields and key usage ([8e71f42](https://github.com/EStarium/antares/commit/8e71f42a28060fdfeeb81502b0759d0d11f5bcfd))
* Wrong table and schema when more than one query in a tab ([4684b41](https://github.com/EStarium/antares/commit/4684b4114b9c9c253120292d7d164d7676011f86))

### [0.0.6](https://github.com/EStarium/antares/compare/v0.0.5...v0.0.6) (2020-09-03)


### Features

* Aliases support ([264de9c](https://github.com/EStarium/antares/commit/264de9c5686fb3a2ef22d96171f45b915ba1b34b))
* Middle click to close tabs ([256ec76](https://github.com/EStarium/antares/commit/256ec765883fcf247355190827e943c76e95f13b))
* Monaco-editor as query editor ([196a3e0](https://github.com/EStarium/antares/commit/196a3e0185a3d68b7c4ade8dbf187d2b216cc00b))
* Sql suggestions in query editor ([8dc74ef](https://github.com/EStarium/antares/commit/8dc74ef2c335e8ae4a69f5d2651df65939139b1b))
* Support to multiple query tabs ([d7ed00f](https://github.com/EStarium/antares/commit/d7ed00f4a3613da9015c9fc48c4d8062d292e416))
* Tabs horizontal scroll with mouse wheel ([3a6ea76](https://github.com/EStarium/antares/commit/3a6ea76b93682ebd50908df7368c62c2c1e27958))
* **Arabic translation** thanks to [Mohd-PH](https://github.com/Mohd-PH) ([#29](https://github.com/EStarium/antares/pull/29))

### Bug Fixes

* Error when launching queries without a result from query tabs ([a1a6f51](https://github.com/EStarium/antares/commit/a1a6f51f2fba5140f5e3bd9cd6557c8a13dfaa2c))
* Field name displayed instead of alias ([801a0de](https://github.com/EStarium/antares/commit/801a0de1865dea2a59ff057b7c2cc988cc9c87ed))
* Wrong table height calc in some cases ([fd6d517](https://github.com/EStarium/antares/commit/fd6d5177efb6161aab01f9e108eda60df6c7d8c4))

### [0.0.5](https://github.com/EStarium/antares/compare/v0.0.4...v0.0.5) (2020-08-17)

### Features

* Badge on setting icon and update tab when update is available ([e8141b6](https://github.com/EStarium/antares/commit/e8141b632154f765ca73fa50b9b7120dc592ead0))
* Foreign key support in add/edit row ([0b6a188](https://github.com/EStarium/antares/commit/0b6a188d1959b80b4a66946cc79d2dd3853a428b))
* Option to insert table rows ([2f1dfdc](https://github.com/EStarium/antares/commit/2f1dfdc6543b4a6c1d595f0daa00c0832be49c77))

### Bug Fixes

* Insert files via add row option ([3c6e818](https://github.com/EStarium/antares/commit/3c6e818ba06f1b8b5db0ecf80c3b7498d6d2a841))
* Newline replaced with undefined inside queries ([59e4a79](https://github.com/EStarium/antares/commit/59e4a79f42076b3fce98a764e9ad6a01c674555b))
* Query result header didn't show just selected fields ([7bc1009](https://github.com/EStarium/antares/commit/7bc10092fe4823e03133e69e0a7bf86e44fde43b))
* Table header not fixed on top when fast scrolling ([13b0816](https://github.com/EStarium/antares/commit/13b0816837461119eaab79fdb7e92223e0950630))
* Time and datetime precision ([771f8a2](https://github.com/EStarium/antares/commit/771f8a2d682c64105231e3fef199f05150596298))
* Update a row with a string key value ([eb348b3](https://github.com/EStarium/antares/commit/eb348b3095b6905321b62eed6cea228374ebc3d1))
* Window title not perfectly centered ([7651d05](https://github.com/EStarium/antares/commit/7651d05b37970574d6ae4bdf75c20c69d59c1e6d))
* Wrong schema passed in query tab when a different database was selected ([6d0724d](https://github.com/EStarium/antares/commit/6d0724dc90cdebb10e0342d2c472bdd07aa345f8))

### [0.0.4](https://github.com/EStarium/antares/compare/v0.0.3-alpha...v0.0.4) (2020-08-06)

### Features

* Blob fields edit/view/download ([712fe9f](https://github.com/EStarium/antares/commit/712fe9f00d210db0f2317eca61e7fb648383e3fe))
* Window title in app title bar ([0089c0c](https://github.com/EStarium/antares/commit/0089c0cbac6caf0a6fd195849099f18713580228))
