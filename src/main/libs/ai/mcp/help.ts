import customizations from 'common/customizations';
import { applyVersion } from 'common/customizations/resolve';
import { ClientCode } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { clientNames } from 'common/libs/clientNames';
import { shortcutEvents, ShortcutRecord, shortcuts as defaultShortcuts } from 'common/shortcuts';

import { enUS } from '../../../../renderer/i18n/en-US';

/**
 * Help about Antares itself, for the agent (tool get_app_help): written in English, the agent answers
 * in the user's language. Whatever changes with the app (shortcuts, engine features) is generated.
 */

export const REPOSITORY_URL = 'https://github.com/antares-sql/antares';
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;
export const WEBSITE_URL = 'https://antares-sql.app/';
export const AI_GUIDE_URL = 'https://antares-sql.app/docs/ai-agents/';

export const HELP_TOPICS = ['overview', 'shortcuts', 'features', 'settings', 'ai', 'support'] as const;
export type HelpTopic = typeof HELP_TOPICS[number];

/** What the help reads from the running app (injected: tests and the agent test run without Electron) */
export interface HelpEnvironment {
   appVersion: string | null;
   platform: NodeJS.Platform;
   /** How the app was installed: flatpak, snap, appimage, microsoft-store or installer */
   packaging: string;
   logsPath: string | null;
   /** Shortcuts in use: the defaults merged with the user's changes */
   shortcuts (): ShortcutRecord[];
}

export const fallbackHelpEnvironment = (platform: NodeJS.Platform = process.platform): HelpEnvironment => ({
   appVersion: null,
   platform,
   packaging: 'unknown',
   logsPath: null,
   shortcuts: () => platformDefaults(platform)
});

const platformDefaults = (platform: NodeJS.Platform) => defaultShortcuts.filter(s => s.os.includes(platform));

const SUPPORT_LINE = `For bugs, feature requests or questions Antares can't answer, point the user to the GitHub repository: ${ISSUES_URL} (search existing issues first).`;

/** `CommandOrControl+Shift+P` as the user sees it on their platform */
export function formatAccelerator (accelerator: string, platform: NodeJS.Platform): string {
   const isMac = platform === 'darwin';
   return accelerator.split('+').map(part => {
      switch (part.toLowerCase()) {
         case 'commandorcontrol':
         case 'cmdorctrl':
            return isMac ? 'Cmd' : 'Ctrl';
         case 'command':
         case 'cmd':
            return 'Cmd';
         case 'control':
            return 'Ctrl';
         case 'alt':
         case 'option':
            return isMac ? 'Option' : 'Alt';
         default:
            return part.length === 1 ? part.toUpperCase() : part;
      }
   }).join('+');
}

/** English label of a shortcut event, from the reference locale */
function eventLabel (event: string): string {
   const def = shortcutEvents[event];
   if (!def) return event.replace(/[-_]/g, ' ');
   const [section, key] = def.i18n.split('.');
   const text = (enUS as unknown as Record<string, Record<string, string>>)[section]?.[key];
   if (!text) return event.replace(/[-_]/g, ' ');
   return text.replace('{param}', String(def.i18nParam ?? ''));
}

const sameKeys = (a: string[], b: string[]) => {
   const norm = (keys: string[]) => keys.map(k => k.toLowerCase()).sort().join('|');
   return norm(a) === norm(b);
};

/** Editor and window keys that can't be changed in the settings (accelerator syntax) */
const FIXED_SHORTCUTS: { action: string; keys: string[]; mac?: string[] }[] = [
   { action: 'Show autocompletion (SQL editor)', keys: ['Control+Space'] },
   { action: 'Find in editor', keys: ['CommandOrControl+F'] },
   { action: 'Replace in editor', keys: ['CommandOrControl+H'], mac: ['CommandOrControl+Alt+F'] },
   { action: 'Go to line', keys: ['CommandOrControl+L'] },
   { action: 'Toggle line comment', keys: ['CommandOrControl+/'] },
   { action: 'Toggle block comment', keys: ['CommandOrControl+Shift+/'] },
   { action: 'Delete line', keys: ['CommandOrControl+D'] },
   { action: 'Duplicate line', keys: ['CommandOrControl+Shift+D'] },
   { action: 'Selection to upper case / lower case', keys: ['Control+U', 'Control+Shift+U'] },
   { action: 'Fold all / unfold all', keys: ['Alt+0', 'Alt+Shift+0'] },
   { action: 'Undo / redo', keys: ['CommandOrControl+Z', 'CommandOrControl+Shift+Z'] },
   { action: 'Move focus to the next / previous area of the window', keys: ['F6', 'Shift+F6'] }
];

/** Keys by event, in order of first appearance (an event can have several records) */
const keysByEvent = (records: ShortcutRecord[]) => {
   const map = new Map<string, string[]>();
   for (const record of records)
      map.set(record.event, [...(map.get(record.event) ?? []), ...(record.keys as string[])]);
   return map;
};

function shortcutsHelp (env: HelpEnvironment) {
   const defaults = keysByEvent(platformDefaults(env.platform));
   const current = keysByEvent(env.shortcuts());
   const fmt = (keys: string[]) => keys.map(k => formatAccelerator(k, env.platform));

   // Events the user removed stay listed with no keys: the action has no shortcut now
   const events = [...current.keys(), ...[...defaults.keys()].filter(event => !current.has(event))];
   const configurable = events.map(event => {
      const keys = current.get(event) ?? [];
      const def = defaults.get(event);
      const isCustom = !def || !sameKeys(def, keys);
      return {
         action: eventLabel(event),
         keys: fmt(keys),
         ...(isCustom ? { customized: true, default: fmt(def ?? []) } : {})
      };
   });

   return {
      note: 'Shortcuts in use on this computer. "customized" marks the ones the user changed (with the default). The user changes them in Settings > Shortcuts: you cannot change them. Editor keys give way to an app shortcut on the same keys, except Find, which wins inside the editor.',
      configurable,
      fixed: FIXED_SHORTCUTS.map(s => ({
         action: s.action,
         keys: fmt(env.platform === 'darwin' && s.mac ? s.mac : s.keys)
      }))
   };
}

/** Engine features worth telling the user about, by customization flag */
const FEATURES: [keyof Customizations, string][] = [
   ['schemas', 'Schemas'],
   ['databaseAdd', 'Create a new database on the server: "Create new database…" in the tools menu above the database explorer, which then switches to it'],
   ['tables', 'Tables'],
   ['views', 'Views'],
   ['triggers', 'Triggers'],
   ['triggerFunctions', 'Trigger functions'],
   ['routines', 'Stored procedures'],
   ['functions', 'Functions'],
   ['schedulers', 'Schedulers (events)'],
   ['userTypes', 'User-defined types'],
   ['sequences', 'Sequences'],
   ['indexes', 'Indexes'],
   ['foreigns', 'Foreign keys'],
   ['generatedColumns', 'Generated columns'],
   ['temporaryTables', 'Temporary tables that stay in the database, where only the rows are temporary: a clock on the icon of the table in the explorer. Table type, when a new table is created, chooses them; it can\'t be changed later. Every connection sees only its own rows, and with auto commit Antares uses several connections: to work on those rows use a query tab with manual commit'],
   ['tableDuplicate', 'Duplicate a table'],
   ['tableCheck', 'Check constraints'],
   ['tableDdl', 'Show the DDL of tables'],
   ['schemaExport', 'Export a schema or a table to an SQL dump (right-click it > Export to SQL… / Export table to SQL…), plain or compressed (.sql.gz, .sql.zip); Create the schema writes it in the file, that otherwise can be imported into any schema (in SQL Server the name of the schema in the file can be changed). With Destination: Connection in the same window the schema, or some of its tables, is copied straight to another schema or to another connection, without a file: objects already there stop the copy unless Replace is chosen, and a copy that fails or is cancelled removes what it created. To another engine only the tables go, with their rows, keys and indexes: before writing, Continue shows what changes (what loses something, what is not included, what is adapted), asks what to do with the values and the names the destination can\'t have, and lets the type of every column be changed; views, triggers and routines are not converted. Among the connections, New SQLite file and New DuckDB file copy to a database file that the copy creates (never over one that is there), and that can be saved as a connection at the end. With Destination: File, Target database writes the file for another engine: the same conversion, with no connection to it needed; the file also runs outside Antares, with the client of that engine'],
   ['schemaImport', 'Import (run) an SQL file, also .sql.gz or .zip, into a schema: right-click it > Import SQL file…, or the tools menu above the explorer; a dialog asks for the destination, also a new schema, before running it. A file that sets its schema (USE, search_path) can go in that one or in another; one with schema-qualified names only in its own'],
   ['schemaCompare', 'Compare the structure of two schemas, of the same connection or of two connections of the same type (MySQL and MariaDB together): right-click a schema > Compare with…, choose the destination, Compare (F5 reads both again). It only reads, never the rows, and changes nothing. The list shows what is only in the source, different, only in the destination or equal; a click shows the details, with the definitions side by side, and warns when making the destination equal to the source could fail or lose data. The summary tells what is not compared, and can add comments, collations, definers, order of the columns and storage options. The arrow between the two swaps them'],
   ['schemaMigration', 'Migration script from a comparison of two schemas: the checkboxes choose the differences (what deletes data is never selected at first), a new column or table can be marked as one that had another name, to keep its data, and a new required column can have a value for the existing rows. Generate script opens it in a query tab of the destination, where the user reads and runs it: Antares never runs it alone. It can also be copied or saved. Check the data counts the rows of the destination that would make the script fail (empty values, duplicates, missing references, values too long) or that would lose something: it only reads'],
   ['processesList', 'Processes list'],
   ['usersManagement', 'Users management'],
   ['variables', 'Server variables'],
   ['cancelQueries', 'Cancel a running query'],
   ['explain', 'Plan of a query (Explain query in the Run menu, the context menu of the editor or Ctrl/Cmd+Shift+E): a tree of the steps with their rows and share, the costliest ones marked; a hand-written EXPLAIN in the plan format of the engine is shown the same way. A new plan of the tab is compared with the previous one measured the same way (totals, new steps; Previous plan shows the old one), and a full table scan offers the indexes of its table. Ask the agent sends the query and the plan shown to the AI agent, values removed'],
   ['explainAnalyze', 'Real timings of a plan (Measure real timings above the plan): runs the query, asking first when it changes data'],
   ['sshConnection', 'SSH tunnel (with "Use ~/.ssh/config" the host can be a Host of ~/.ssh/config: host name, user, port, keys, SSH agent and ProxyJump come from there)'],
   ['sslConnection', 'SSL connection'],
   ['socketConnection', 'Connection to a local server through a socket: its path goes in the host field (/run/mysqld/mysqld.sock, a \\\\.\\pipe\\ named pipe on Windows, or for PostgreSQL the folder of the socket, /var/run/postgresql)'],
   ['connectionString', 'Connection string'],
   ['readOnlyMode', 'Read-only connections'],
   ['memoryDatabase', 'In-memory databases (checkbox in the connection panel; lost when disconnecting)'],
   ['newDatabaseFile', 'Create a new database file (New button in the connection panel)'],
   ['dataImport', 'Import the rows of a CSV, JSON or Parquet file into a table: right-click a table > Import rows from file…, or "From file…" in Insert rows; columns matched by name, the others fixed, generated or left to their default; runs as a background task, undone at the first error. Right-click a schema > Add > Table from file… creates a table with the columns of the file, their types translated for the engine and editable, then imports its rows'],
   ['dataFiles', 'Query data files (CSV, JSON, Parquet) in place: drop them on the workspace, or "Query data files…" above the database explorer; right-click a schema > Add > Table from file… to create a table with a preview, encoding and numbers format'],
   ['parquetExport', 'Export a whole table or query result to a Parquet file (Export menu above the results), with the types of the columns'],
   ['dataSummary', 'Summary of every column of a table or query result, over all the rows: nulls, distinct values, minimum, maximum, average, quartiles (Summary button above the results)'],
   ['attachDatabases', 'Query other databases together with the connected one (read-only in DuckDB, also to edit in SQLite): "Attached databases" in the tools menu above the database explorer attaches a database file or another saved connection; its tables are `name.table` or `name.schema.table`. AI agents do not see the structure of attached databases'],
   ['extensions', 'Load extensions of the engine (functions, types, file formats) every time the connection connects, also the ones of the community: "Extensions" in the tools menu above the database explorer']
];

function featuresHelp (engine: { client: ClientCode; version: string } | null) {
   const base = engine ? (customizations as Record<string, Customizations>)[engine.client] : null;
   if (!engine || !base) return { note: 'Engine of this connection unknown: features vary by engine.' };

   const resolved = applyVersion(base, engine.version.replace(/^[^\d]*/, ''));
   const has = (flag: keyof Customizations) => resolved[flag] === true || Array.isArray(resolved[flag]);

   return {
      engine: clientNames.get(engine.client) ?? engine.client,
      serverVersion: engine.version || null,
      note: 'What Antares supports on the engine of this connection. Unsupported is about Antares, not the database server: the user can still run the SQL in a query tab.',
      supported: FEATURES.filter(([flag]) => has(flag)).map(([, label]) => label),
      notSupported: FEATURES.filter(([flag]) => !has(flag)).map(([, label]) => label)
   };
}

const OVERVIEW = [
   'Antares SQL is a free, open source (GPL-3.0) SQL client for MySQL, MariaDB, PostgreSQL, SQLite, Firebird SQL, SQL Server and DuckDB (preview).',
   'Window: the left bar holds the saved connections (in folders); a tab on its edge (shown on hover) or the command palette widens it over the explorer to show their full names. The database explorer lists schemas and their tables, views, triggers, routines, functions (macros in DuckDB), sequences and schedulers: right-click an element for its actions. The buttons above it create a schema, refresh, open the tools (users, processes list, console, variables, as the engine allows) and disconnect.',
   'Tabs: query tabs (SQL editor and results), data tabs (browse, filter and edit rows) and tabs to edit the structure of elements. A single click in the explorer opens a temporary tab (dashed underline, name in italic), replaced by the next element opened: double-click the tab, or right-click it > Keep open, to keep it. Tabs can be split into two groups side by side. The arrow at the start of a tab bar lists its open tabs, to reach or close them without scrolling, and the tabs closed recently (until Antares is closed), to open them again. In the SQL editor of an open file or of a view, routine, function or trigger, a bar beside the line numbers marks what changed since the last save: green for added lines, yellow for modified ones, a red triangle where lines were deleted. The structure of a table does the same: yellow for changed cells and options, green for new fields, a red line where fields were removed, a dot on Indexes, Foreign keys and Table checks. So do the types of PostgreSQL and the fields of views, routines, functions, triggers, schedulers and sequences, with a dot on Parameters and Timing.',
   'Charts: above the results of a query tab, Grid | Chart switches the view without running the query again. Antares proposes a chart from the columns (line for a date and numbers, bar for a text and numbers, scatter for two numbers, a single value for one row with one number; pie on request): the user picks the type (types the result does not suit are disabled with the reason), X, Y columns, an optional "series from column" and, for lines and bars, Area, Stacked and Horizontal. Running another query keeps the chart view, with a chart proposed for the new result when the columns changed. Long axes get a zoom slider (Ctrl + wheel zooms inside the chart). Aggregations go in the SQL; the chart uses the first 1,000 rows. Charts are saved with the tab, in saved queries (Notes) and in .sql files as a trailing "-- antares:chart" comment; the Copy and Export menus of the results bar copy the chart image or save it as PNG or SVG. Agents set a chart with set_chart.',
   'Open as query, in the toolbar of a data tab: opens a query tab with the SELECT of the rows shown (applied filters, order, visible columns), without the limit of the page and without running it, to change it from there.',
   'Total rows of a data tab: above the grid, next to the rows of the page. It is exact up to 100,000 rows; beyond, it shows the estimate of the engine (≈) or a minimum (> or ≥): a click on it counts all the rows, another click cancels the count where the engine can stop a query. Views are counted only on click.',
   'Export: the Export menu above the results writes JSON, CSV, PHP array, SQL INSERT or Markdown (and Parquet where the engine offers it). When the grid holds only part of the rows (one page of a data tab, a query result read only in part), a dialog asks for the rows shown or all the rows, with their count (estimated when it is) and a warning above 100,000 rows, or above the 1,048,576 rows Excel opens for CSV; all the rows are read and written in blocks as a background task that can be cancelled. The CSV options (delimiters, \\t for a tab, line terminator, header) are remembered for the next export and used by the copy of rows as CSV. For SQL INSERT, the dialog can leave out the auto increment columns, so the database numbers the new rows; generated columns are always left out of SQL INSERT, copied or exported. Copy holds only the rows and the columns shown: hide a column to leave it out. Right-click a column header > Copy column copies the values of that column in the rows shown, as a SQL list for an IN (without NULLs) or one per line; with several rows selected, the Copy menu of a cell does it for those rows. Right-click a table or a view in the explorer > Export rows to file writes all its rows in the same formats without opening it.',
   'The console at the bottom logs the queries Antares runs: right-click one to copy it or open it in a query tab. The command palette in the title bar searches connections, tables and commands. Notes keep SQL snippets.',
   'Explorer search: the field above the schemas filters schemas and elements by name; schema.element searches the elements of a schema. The .* button in the field searches with a regular expression (case insensitive), e.g. ^contact for the names that start with contact, or _log$|_old$.',
   'Favorites: right-click a table or view in the explorer > Add to favorites; the favorites of the connection, from every schema, are listed at the top of the explorer.',
   'Background tasks: dumps (right-click a schema > Export to SQL…), copies of a schema to another connection, SQL imports and exports of all the rows keep running while the user works. While one runs, its dialog can be minimized; a Tasks icon in the left bar (above Notes, with a progress ring) lists the running and finished tasks, opens their dialog again, cancels them and shows exported files in their folder. Closing a dialog while its task runs asks to stop it, minimize it or go back. Ended tasks stay listed until Clear list or until Antares is closed. Tables and schemas in use show an hourglass in the explorer; actions that would break the task (drop, truncate, alter, row edits, a second import on the connection) are disabled with the reason. Closing Antares or disconnecting asks first, listing the tasks it would stop.',
   'This chat is the AI panel: you read the structure and write SQL in tabs, the user runs it.'
];

const SETTINGS = [
   'Settings open from the gear in the left bar. Sections:',
   '- General: language, rows per page in data tabs, query results limit, query history size (or off), restore the previous session, notifications (timeout, keep errors until closed), format copied by Ctrl/Cmd+C in the data grids ("Copy shortcut format"), confirm data changes (on by default: the changed cells of a grid are highlighted and saved together with Save or Ctrl/Cmd+S, with Discard and SQL preview; off: each cell is saved as soon as it is left), row numbers in a first column of the data grids (on or off), type of the columns under their name in the data grids (off by default), colors by data type in the data grids (on or off), numbers alignment in the data grids (right by default, or left).',
   '- Appearance: built-in light/dark themes and themes imported from file (gallery on GitHub: antares-sql/themes), interface and code editor fonts (bundled, system font or any installed font), interface and code editor text sizes, visual effects (reduce motion, disable blur, patterns in charts).',
   '- Editor: query editor options (autocompletion, wrap long lines, run only the selected text, default commit mode of new query tabs, close brackets and quotes automatically, indentation (also used by "format query"), case of the keywords written by "format query"), query toolbar (Run, Save, History...) below or above the editor.',
   '- Shortcuts: change, add or remove app shortcuts.',
   '- AI agents: add or edit agents (ACP agents or the built-in Ollama agent), and turn AI off globally.',
   '- Data: export and import connections, and optionally notes, saved queries, open tabs, settings, shortcuts and theme (encrypted .antares file, with a password); clear the query history; clear all app data (restarts Antares).',
   '- Update, Changelog, About.',
   'Connection settings (host, SSH, SSL, read-only, AI access) are in the connection\'s edit panel.',
   'SSH tunnels: the first connection to an SSH server asks to trust its host key (fingerprint shown); if the key changes later, Antares warns before connecting.'
];

const AI = [
   'Agents are added in Settings > AI agents; each connection allows them in the AI section of its edit panel (access to structure only or more, tables excluded from the agent).',
   'Agents never run SQL: they write it in query tabs, and changes are proposed for the user to review and run. They can read the estimated plan of a query (explain_query: never run, values hidden, not on tables hidden from them). Agents see only the Antares tools, not the shell or the files of the computer.',
   `Guide: ${AI_GUIDE_URL}`
];

function supportHelp (env: HelpEnvironment) {
   return {
      text: [
         SUPPORT_LINE,
         'A good bug report has the Antares version, operating system and how it was installed, the database engine and version, steps to reproduce, and the logs. Leave out hosts, passwords and data: tables and columns can be renamed.',
         `Website and documentation: ${WEBSITE_URL}`
      ],
      logsFolder: env.logsPath
   };
}

const appInfo = (env: HelpEnvironment) => ({
   version: env.appVersion,
   platform: env.platform,
   packaging: env.packaging
});

/** Answer of get_app_help: plain data, serialized to JSON by the tool */
export function buildHelp (topic: HelpTopic, env: HelpEnvironment, engine: { client: ClientCode; version: string } | null) {
   switch (topic) {
      case 'shortcuts':
         return { topic, ...shortcutsHelp(env) };
      case 'features':
         return { topic, ...featuresHelp(engine) };
      case 'settings':
         return { topic, text: SETTINGS };
      case 'ai':
         return { topic, text: AI };
      case 'support':
         return { topic, app: appInfo(env), ...supportHelp(env) };
      case 'overview':
      default:
         return {
            topic: 'overview',
            app: appInfo(env),
            text: [...OVERVIEW, SUPPORT_LINE],
            otherTopics: HELP_TOPICS.filter(t => t !== 'overview')
         };
   }
}
