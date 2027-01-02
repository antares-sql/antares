import { scanSql } from 'common/libs/sqlScanner';

import { SQLServerDialect } from './SQLServerDialect';

/** Indexes of the views, that SQL Server drops at every change of their view: read whole, to create them again as they were */

const dialect = new SQLServerDialect();

/* eslint-disable camelcase */
export interface ViewIndex {
   view: string;
   name: string;
   kind: string;
   is_unique: boolean;
   is_disabled: boolean;
   is_padded: boolean;
   fill_factor: number;
   ignore_dup_key: boolean;
   allow_row_locks: boolean;
   allow_page_locks: boolean;
   no_recompute: boolean;
   /** Only since SQL Server 2019 */
   optimize_for_sequential_key?: boolean;
   /** Quoted columns, as in SQL */
   keys: string | null;
   included: string | null;
   /** DATA_COMPRESSION options */
   compression: string | null;
   /** Filegroup or partition scheme */
   space: string | null;
   partition_column: string | null;
   comment: string | null;
}
/* eslint-enable camelcase */

/** Rows of ViewIndex, the clustered index of each view first. `condition` is on sys.indexes i */
export function viewIndexesQuery (condition: string): string {
   const columns = (condition: string, order: string, suffix = '') => `(
      SELECT STRING_AGG(CONVERT(nvarchar(max), QUOTENAME(c.name))${suffix}, ', ') WITHIN GROUP (ORDER BY ic.${order})
      FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
      WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ${condition})`;

   const compression = (expression: string) => `(
      SELECT ${expression} FROM sys.partitions p
      WHERE p.object_id = i.object_id AND p.index_id = i.index_id AND p.data_compression_desc NOT IN ('NONE', 'COLUMNSTORE'))`;

   return `
      SELECT i.*, OBJECT_NAME(i.object_id) AS [view], i.type_desc AS kind, s.no_recompute, d.name AS space,
         ${columns('ic.key_ordinal > 0', 'key_ordinal', ' + CASE ic.is_descending_key WHEN 1 THEN \' DESC\' ELSE \'\' END')} AS keys,
         ${columns('ic.is_included_column = 1', 'index_column_id')} AS included,
         (SELECT c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
            WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.partition_ordinal = 1) AS partition_column,
         CASE d.type WHEN 'PS' THEN ${compression('STRING_AGG(CONCAT(CONVERT(nvarchar(max), \'DATA_COMPRESSION = \'), p.data_compression_desc, \' ON PARTITIONS (\', p.partition_number, \')\'), \', \')')}
            ELSE ${compression('MAX(\'DATA_COMPRESSION = \' + p.data_compression_desc)')} END AS compression,
         (SELECT CAST(e.value AS nvarchar(max)) FROM sys.extended_properties e
            WHERE e.class = 7 AND e.major_id = i.object_id AND e.minor_id = i.index_id AND e.name = N'MS_Description') AS comment
      FROM sys.indexes i
      LEFT JOIN sys.stats s ON s.object_id = i.object_id AND s.stats_id = i.index_id
      LEFT JOIN sys.data_spaces d ON d.data_space_id = i.data_space_id
      WHERE ${condition} AND i.type > 0 AND i.is_hypothetical = 0
      ORDER BY i.object_id, i.index_id
   `;
}

interface ViewIndexParts {
   /** UNIQUE CLUSTERED INDEX [name] */
   start: string;
   /** From the columns on */
   end: string;
}

/**
 * An index with the options that are not the default ones. With `isPortable` it leaves out what another server or database
 * may not have: filegroup, partitions and options of the last versions.
 */
export function viewIndexParts (index: ViewIndex, isPortable = false): ViewIndexParts {
   const isColumnstore = index.kind.includes('COLUMNSTORE');
   const options = [
      index.is_padded && 'PAD_INDEX = ON',
      index.fill_factor && `FILLFACTOR = ${index.fill_factor}`,
      index.ignore_dup_key && 'IGNORE_DUP_KEY = ON',
      index.no_recompute && 'STATISTICS_NORECOMPUTE = ON',
      !isColumnstore && !index.allow_row_locks && 'ALLOW_ROW_LOCKS = OFF',
      !isColumnstore && !index.allow_page_locks && 'ALLOW_PAGE_LOCKS = OFF',
      !isPortable && index.optimize_for_sequential_key && 'OPTIMIZE_FOR_SEQUENTIAL_KEY = ON',
      !(isPortable && index.partition_column) && index.compression
   ].filter(Boolean);
   const columns = isColumnstore ? `(${index.included})` : `(${index.keys})${index.included ? ` INCLUDE (${index.included})` : ''}`;
   const space = index.space && !isPortable
      ? ` ON ${dialect.quoteIdentifier(index.space)}${index.partition_column ? `(${dialect.quoteIdentifier(index.partition_column)})` : ''}`
      : '';
   return {
      start: `${index.is_unique ? 'UNIQUE ' : ''}${index.kind} INDEX ${dialect.quoteIdentifier(index.name)}`,
      end: `${columns}${options.length ? ` WITH (${options.join(', ')})` : ''}${space}`
   };
}

/** `ref` is the quoted name of the view */
export const createViewIndex = (ref: string, { start, end }: ViewIndexParts) => `CREATE ${start} ON ${ref} ${end}`;

const DISABLED = ' DISABLED';

/** The indexes of a view as a text that can be compared, the clustered one first as the others need it */
export function viewIndexesText (indexes: ViewIndex[]): string {
   const isClustered = ({ kind }: ViewIndex) => kind === 'CLUSTERED';
   return [...indexes]
      .sort((a, b) => Number(isClustered(b)) - Number(isClustered(a)) || (a.name < b.name ? -1 : 1))
      .map(index => {
         const { start, end } = viewIndexParts(index, true);
         return `${start} ${end}${index.is_disabled ? DISABLED : ''}`;
      })
      .join(';\n');
}

/** Statements that create the indexes of a text of `viewIndexesText()` */
export function viewIndexesOfText (ref: string, text: string): string[] {
   const separators = scanSql(text, 'mssql').filter(({ type }) => type === 'code')
      .flatMap(({ start, end }) => [...text.slice(start, end).matchAll(/;\n/g)].map(({ index }) => start + index));
   const indexes = [0, ...separators.map(position => position + 2)].map((start, i) => text.slice(start, separators[i]));
   const found = indexes.map(index => /^(.*? INDEX (\[(?:[^\]]|\]\])*\])) (\(.*?)( DISABLED)?$/s.exec(index)).filter(Boolean);
   return [
      ...found.map(([, start, , end]) => createViewIndex(ref, { start, end })),
      // At the end, as no index can be created when the clustered one is disabled
      ...found.filter(([, , , , disabled]) => disabled).map(([, , name]) => `ALTER INDEX ${name} ON ${ref} DISABLE`)
   ];
}
