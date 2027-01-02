/*
 * Tables on their way from an engine to another. Every engine describes its columns with a common model, and the type
 * of the destination comes from the model: two translations for each engine, not one for each pair.
 */
import type { ClientCode, ServerVersion } from './antares';

export type ColumnKind =
   | 'integer' | 'decimal' | 'float' | 'boolean'
   | 'text' | 'enum' | 'uuid' | 'json' | 'binary'
   | 'date' | 'time' | 'timestamp' | 'timestamptz'
   /** Without an equivalent: its text, as the source writes it */
   | 'other';

/** What a scan of the rows has to tell before choosing a type */
export type ColumnCheck =
   /** Values that are not 0 or 1: TINYINT(1) */
   | 'boolean'
   /** Highest absolute value, and digits after the point if not declared */
   | 'digits'
   /** Longest value, in characters or bytes */
   | 'length'
   /** Dates nobody else has (0000-00-00, infinity), numbers that are not finite, times of more than a day, empty ENUM, texts of an unknown encoding */
   | 'invalid'
   /** Values that are not of the declared type: SQLite accepts any */
   | 'mixed';

/** Results of the checks, `null` for an empty table */
export interface ColumnFacts {
   outside?: number;
   maxAbs?: string | null;
   scale?: number | null;
   length?: number | null;
   invalid?: number;
   mixed?: number;
}

/** By table, then by column. Only counts and sizes: never a value, except the highest number */
export type SchemaFacts = Record<string, Record<string, ColumnFacts>>;

export type ModelDefault =
   | { kind: 'null' }
   | { kind: 'string'; value: string }
   | { kind: 'number'; value: string }
   | { kind: 'boolean'; value: boolean }
   /** Current date or time */
   | { kind: 'now' }
   | { kind: 'expression'; value: string };

export interface ModelColumn {
   name: string;
   kind: ColumnKind;
   /** As the source shows it: NUMERIC(10,2) */
   type: string;
   /** Name of the type for the server, under a domain or an alias of the user: NUMERIC */
   baseType: string;
   /** Integers: 1, 2, 4, 8 or 16 */
   bytes?: number;
   unsigned?: boolean;
   /** Decimals: missing when the source has no limit */
   precision?: number;
   scale?: number;
   /** Floats of 4 bytes */
   isSingle?: boolean;
   /** Texts in characters, binaries in bytes: missing without a limit */
   length?: number;
   isFixed?: boolean;
   /** Texts of Firebird (CHARACTER SET NONE): bytes of an encoding that nobody knows */
   hasNoCharset?: boolean;
   /** Digits of the fractions of a second */
   fraction?: number;
   /** ENUM */
   values?: string[];
   /** Lists: read as JSON */
   isList?: boolean;
   /** Unlimited numbers in the source that are not a count: read from the rows */
   checks?: ColumnCheck[];
   nullable: boolean;
   default?: ModelDefault;
   autoIncrement?: boolean;
   isGenerated?: boolean;
   /** The database sets the current time at each update */
   hasOnUpdate?: boolean;
   comment?: string;
}

export interface ModelIndex {
   name: string;
   type: 'PRIMARY' | 'UNIQUE' | 'INDEX';
   columns: string[];
   /** Predicate of a partial index */
   where?: string;
}

/** An index only the source can have: on an expression, FULLTEXT, spatial... */
export interface SkippedIndex { name: string; type: string }

export interface ModelForeign {
   name: string;
   columns: string[];
   refSchema: string;
   refTable: string;
   refColumns: string[];
   onUpdate: string;
   onDelete: string;
}

export interface ModelTable {
   name: string;
   comment?: string;
   columns: ModelColumn[];
   indexes: ModelIndex[];
   skippedIndexes: SkippedIndex[];
   foreigns: ModelForeign[];
   /** Names of its checks: their SQL can't be translated */
   checks: string[];
   /** Policies limit the rows each user can see or change */
   hasRowSecurity?: boolean;
   /** Where its rows are, if not in the database: each connection has its own ones and loses them, or they are in a file of the server */
   kind?: 'temporary' | 'external';
   /** Partitions whose rows are read with the ones of the table */
   partitions?: string[];
}

/** An object of the schema that is not a table with rows: views, triggers, routines... */
export interface SkippedObject { type: string; name: string }

export interface ModelSchema {
   client: ClientCode;
   name: string;
   tables: ModelTable[];
   skippedObjects: SkippedObject[];
}

/** A name of the destination that is already used, by a table the copy doesn't replace */
export interface TakenName { name: string; /** Missing for the tables and the views */ table?: string }

export interface ConversionTarget {
   client: ClientCode;
   version?: Partial<ServerVersion>;
   takenNames?: TakenName[];
}

/** What the user chose: nothing for the proposals of the app */
export interface ConversionChoices {
   /** SQL type, by table and column of the source */
   types?: Record<string, Record<string, string>>;
   /** Answers to the differences to solve, by their `key` */
   solutions?: Record<string, string>;
}

/** Constant or expression of a default, for the engine of the destination */
export type TargetDefault = Exclude<ModelDefault, { kind: 'null' | 'now' }>;

export interface ConvertedColumn {
   /** Name in the source */
   source: string;
   name: string;
   /** SQL type of the destination */
   type: string;
   /** Kind of the values written, and of the ones read */
   kind: ColumnKind;
   sourceKind: ColumnKind;
   isFixed?: boolean;
   nullable: boolean;
   default?: TargetDefault;
   /** Numbered by the database */
   autoIncrement?: boolean;
   comment?: string;
   /** Written in place of a value the destination can't have: null, or a date or number chosen by the user */
   invalidValue?: string | null;
}

/** A condition of a partial index: the only ones that mean the same everywhere */
export interface NullCondition { column: string; isNull: boolean }

export interface ConvertedIndex {
   name: string;
   type: 'UNIQUE' | 'INDEX';
   columns: string[];
   /** All of them together */
   where?: NullCondition[];
}

export interface ConvertedCheck { name: string; column: string; values: string[] }

export interface ConvertedForeign {
   name: string;
   columns: string[];
   refTable: string;
   refColumns: string[];
   onUpdate: string;
   onDelete: string;
}

export interface ConvertedTable {
   source: string;
   name: string;
   comment?: string;
   columns: ConvertedColumn[];
   primaryKey?: { name: string; columns: string[] };
   indexes: ConvertedIndex[];
   checks: ConvertedCheck[];
   foreigns: ConvertedForeign[];
}

/** From the least to the most important: only the last one stops the copy, until the user chooses a solution */
export type DifferenceLevel = 'adapted' | 'lossy' | 'excluded' | 'unresolved';

export type DifferenceCode =
   // Columns
   | 'typeAdapted' | 'digitsReduced' | 'enumAsText' | 'typeAsText' | 'numberAsText' | 'timeZoneLost' | 'fractionLost' | 'mixedValues'
   | 'generatedColumn' | 'onUpdateLost' | 'defaultLost' | 'autoIncrementLost' | 'commentLost'
   | 'invalidAsNull' | 'invalidReplaced' | 'invalidValues'
   | 'textShortened'
   // Keys, indexes, names
   | 'indexSkipped' | 'indexTooLong' | 'partialIndex' | 'primaryKeySkipped' | 'renamed' | 'nameNotAllowed'
   | 'foreignKeyOutside' | 'foreignKeyCycle' | 'foreignKeyTypes' | 'foreignKeyAction' | 'checkSkipped'
   // Objects
   | 'objectSkipped' | 'partitionMerged' | 'rowSecurityLost' | 'temporaryTable' | 'externalTable';

export interface Difference {
   code: DifferenceCode;
   level: DifferenceLevel;
   table?: string;
   column?: string;
   /** Index, constraint or object */
   name?: string;
   /** Types before and after, kind of an object, action of a foreign key */
   from?: string;
   to?: string;
   /** Rows with the problem */
   count?: number;
   /** `unresolved` ones: where its answer goes in `ConversionChoices.solutions` */
   key?: string;
   /** Values accepted as an answer: `nullable`, a replacement of that kind, or another name */
   solutions?: ('nullable' | 'date' | 'number' | 'name')[];
   /** Answer proposed */
   proposal?: string;
}

export interface ConvertedSchema {
   /** In the order of the source */
   tables: ConvertedTable[];
   differences: Difference[];
}

/** What `preview-copy` answers: nothing was written */
export interface ConversionPreview extends ConvertedSchema {
   /** To convert it again with the choices of the user (`convertSchema`) */
   model: ModelSchema;
   target: ConversionTarget;
   facts: SchemaFacts;
   /** Tables of the destination with the name of a copied one */
   existing: string[];
}
