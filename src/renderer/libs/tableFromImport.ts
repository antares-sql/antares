import { ImportTypes } from 'common/interfaces/customizations';
import { DataFilePreview } from 'common/interfaces/dataFiles';
import { ImportColumn, importColumnType } from 'common/libs/importTypes';

/** A column of the new table, edited in the dialog */
export interface ProposedColumn extends ImportColumn {
   /** Its column in the file */
   fileColumn: string;
   /** First value of the file, to recognize it */
   sample: string | null;
}

/**
 * The columns proposed for a new table: the names of the file (unique, never empty) and the types of the engine for
 * what DuckDB read, texts sized on the longest value (`lengths`, by file column).
 */
export function proposeColumns (preview: DataFilePreview, lengths: Record<string, number>, types: ImportTypes): ProposedColumn[] {
   const used: string[] = [];
   return preview.columns.map(({ name, type }, i) => {
      let unique = name.trim() || `column_${i + 1}`;
      for (let n = 2; used.includes(unique.toLowerCase()); n++) unique = `${name.trim()}_${n}`;
      used.push(unique.toLowerCase());

      return {
         fileColumn: name,
         name: unique,
         ...{ length: undefined, scale: undefined },
         ...importColumnType(types, type, lengths[name]),
         sample: preview.rows.map(row => row[i]).find(value => value !== null) ?? null
      };
   });
}

/** Names the table can't have: empty, or repeated (ignoring case, as most engines do) */
export function columnProblems (columns: Pick<ImportColumn, 'name'>[]): { index: number; problem: 'empty' | 'duplicate' }[] {
   const seen = new Set<string>();
   const problems: { index: number; problem: 'empty' | 'duplicate' }[] = [];
   columns.forEach(({ name }, index) => {
      const key = name.trim().toLowerCase();
      if (!key) problems.push({ index, problem: 'empty' });
      else if (seen.has(key)) problems.push({ index, problem: 'duplicate' });
      seen.add(key);
   });
   return problems;
}
