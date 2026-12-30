import { SnapshotIndex, SnapshotObject, SnapshotObjectType } from 'common/interfaces/schemaDiff';

import type { PostgreSQLClient } from '../../../clients/PostgreSQLClient';
import { filled, noticesOf, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';

/* eslint-disable camelcase */
interface PostgreSQLRows {
   tables: { name: string; kind: string; persistence: string; is_inheriting: boolean; rls: boolean; options: string | null; comment: string | null };
   columns: { tab: string; name: string; type: string; notnull: boolean; value: string | null; identity: string; generated: string | null; collation: string | null; comment: string | null; serial_increment: string | null; identity_increment: string | null };
   indexes: { tab: string; name: string; relkind: string; is_primary: boolean; is_unique: boolean; method: string; col: string | null; expression: string | null; modifiers: string | null; is_included: boolean; predicate: string | null; constraint_type: string | null; deferrable: boolean; deferred: boolean; same_nulls: boolean; definition: string };
   foreigns: { tab: string; name: string; columns: string[]; ref_schema: string; ref_table: string; ref_columns: string[]; on_update: string; on_delete: string; match_full: boolean; deferrable: boolean; deferred: boolean; validated: boolean };
   checks: { tab: string; name: string; type: string; expression: string | null; definition: string; no_inherit: boolean; validated: boolean };
   views: { name: string; kind: string; definition: string; options: string | null; comment: string | null };
   routines: { name: string; kind: string; signature: string; definition: string; comment: string | null };
   triggers: { name: string; tab: string; definition: string; enabled: string; comment: string | null };
   types: { name: string; kind: string; definition: string; comment: string | null };
   sequences: { name: string; definition: string; comment: string | null };
   extensionNames: { nspname: string; name: string };
   others: { code: 'extensions' | 'rules' | 'policies'; name: string };
}
/* eslint-enable camelcase */

const ACTIONS = '(CASE $ WHEN \'c\' THEN \'CASCADE\' WHEN \'n\' THEN \'SET NULL\' WHEN \'d\' THEN \'SET DEFAULT\' WHEN \'r\' THEN \'RESTRICT\' ELSE \'NO ACTION\' END)';
const ROUTINE_TYPES: Record<string, SnapshotObjectType> = { p: 'procedure', a: 'aggregate' };

/** The object belongs to an extension: it comes with it */
const fromExtension = (table: string, oid: string) =>
   `EXISTS (SELECT 1 FROM pg_catalog.pg_depend e WHERE e.classid = 'pg_catalog.${table}'::pg_catalog.regclass AND e.objid = ${oid} AND e.deptype = 'e')`;

export class PostgreSQLSnapshotReader extends SnapshotReader<PostgreSQLClient> {
   protected async _read (schema: string): Promise<SnapshotContent> {
      // Every name is written with its schema: a view on the table of another one must not look like one on its own
      await this._query('SET LOCAL search_path TO \'\'');

      const name = this._str(schema);
      const inSchema = (column: string) => `${column} = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = ${name})`;
      const comment = (oid: string, table: string) => `pg_catalog.obj_description(${oid}, '${table}')`;

      const rows = await this._all<PostgreSQLRows>({
         tables: `
            SELECT c.relname AS name, c.relkind AS kind, c.relpersistence AS persistence, c.relrowsecurity AS rls, array_to_string(c.reloptions, ', ') AS options, ${comment('c.oid', 'pg_class')} AS comment,
               EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid = c.oid) AS is_inheriting
            FROM pg_catalog.pg_class c
            WHERE ${inSchema('c.relnamespace')} AND c.relkind IN ('r', 'p', 'f') AND NOT c.relispartition AND NOT ${fromExtension('pg_class', 'c.oid')} ORDER BY c.relname
         `,
         columns: `
            SELECT c.relname AS tab, a.attname AS name, pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull, a.attidentity AS identity, to_jsonb(a) ->> 'attgenerated' AS generated,
               pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS value, pg_catalog.col_description(c.oid, a.attnum) AS comment,
               CASE WHEN a.attcollation <> 0 AND a.attcollation <> t.typcollation THEN pg_catalog.quote_ident(co.collname) END AS collation,
               CASE WHEN s.deptype = 'a' AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) LIKE 'nextval(%' THEN s.seqincrement::text END AS serial_increment,
               CASE WHEN s.deptype = 'i' THEN s.seqincrement::text END AS identity_increment
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
            LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            LEFT JOIN pg_catalog.pg_collation co ON co.oid = a.attcollation
            LEFT JOIN LATERAL (
               SELECT o.deptype, q.seqincrement FROM pg_catalog.pg_depend o JOIN pg_catalog.pg_sequence q ON q.seqrelid = o.objid
               WHERE o.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND o.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
               AND o.refobjid = a.attrelid AND o.refobjsubid = a.attnum AND o.deptype IN ('a', 'i') LIMIT 1
            ) s ON true
            WHERE ${inSchema('c.relnamespace')} AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attnum
         `,
         indexes: `
            SELECT c.relname AS tab, c.relkind AS relkind, i.relname AS name, x.indisprimary AS is_primary, x.indisunique AS is_unique, am.amname AS method, a.attname AS col, k.position > x.indnkeyatts AS is_included,
               CASE WHEN a.attname IS NULL THEN pg_catalog.pg_get_indexdef(i.oid, k.position::int, false) END AS expression,
               CASE WHEN k.position <= x.indnkeyatts THEN concat_ws(' ',
                  CASE WHEN x.indcollation[k.position - 1] <> 0 AND x.indcollation[k.position - 1] <> COALESCE(a.attcollation, x.indcollation[k.position - 1]) THEN 'COLLATE ' || pg_catalog.quote_ident(co.collname) END,
                  CASE WHEN NOT oc.opcdefault THEN oc.opcname END,
                  CASE WHEN x.indoption[k.position - 1] & 1 = 1 THEN 'DESC' END,
                  CASE x.indoption[k.position - 1] & 3 WHEN 1 THEN 'NULLS LAST' WHEN 2 THEN 'NULLS FIRST' END
               ) END AS modifiers,
               pg_catalog.pg_get_expr(x.indpred, x.indrelid) AS predicate, con.contype AS constraint_type, COALESCE(con.condeferrable, false) AS deferrable, COALESCE(con.condeferred, false) AS deferred,
               COALESCE((to_jsonb(x) ->> 'indnullsnotdistinct')::boolean, false) AS same_nulls, CASE WHEN c.relkind = 'm' THEN pg_catalog.pg_get_indexdef(i.oid) END AS definition
            FROM pg_catalog.pg_index x
            JOIN pg_catalog.pg_class c ON c.oid = x.indrelid
            JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
            JOIN pg_catalog.pg_am am ON am.oid = i.relam
            CROSS JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(attnum, position)
            LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum AND k.attnum > 0
            LEFT JOIN pg_catalog.pg_opclass oc ON oc.oid = x.indclass[k.position - 1]
            LEFT JOIN pg_catalog.pg_collation co ON co.oid = x.indcollation[k.position - 1]
            LEFT JOIN pg_catalog.pg_constraint con ON con.conindid = x.indexrelid AND con.conrelid = x.indrelid AND con.contype IN ('p', 'u', 'x')
            WHERE ${inSchema('c.relnamespace')} AND c.relkind IN ('r', 'p', 'm') AND NOT c.relispartition ORDER BY c.relname, i.relname, k.position
         `,
         foreigns: `
            SELECT c.relname AS tab, con.conname AS name, rn.nspname AS ref_schema, r.relname AS ref_table, ${ACTIONS.replace('$', 'con.confupdtype')} AS on_update, ${ACTIONS.replace('$', 'con.confdeltype')} AS on_delete,
               con.confmatchtype = 'f' AS match_full, con.condeferrable AS deferrable, con.condeferred AS deferred, con.convalidated AS validated,
               (SELECT array_agg(a.attname::text ORDER BY k.position) FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, position) JOIN pg_catalog.pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS columns,
               (SELECT array_agg(a.attname::text ORDER BY k.position) FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, position) JOIN pg_catalog.pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS ref_columns
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            JOIN pg_catalog.pg_class r ON r.oid = con.confrelid
            JOIN pg_catalog.pg_namespace rn ON rn.oid = r.relnamespace
            WHERE con.contype = 'f' AND con.conparentid = 0 AND ${inSchema('c.relnamespace')} AND NOT c.relispartition ORDER BY c.relname, con.conname
         `,
         checks: `
            SELECT c.relname AS tab, con.conname AS name, con.contype AS type, pg_catalog.pg_get_expr(con.conbin, con.conrelid) AS expression, pg_catalog.pg_get_constraintdef(con.oid) AS definition,
               con.connoinherit AS no_inherit, con.convalidated AS validated
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            WHERE con.contype IN ('c', 'x') AND ${inSchema('c.relnamespace')} AND NOT c.relispartition ORDER BY c.relname, con.conname
         `,
         views: `
            SELECT c.relname AS name, c.relkind AS kind, pg_catalog.pg_get_viewdef(c.oid) AS definition, array_to_string(c.reloptions, ', ') AS options, ${comment('c.oid', 'pg_class')} AS comment
            FROM pg_catalog.pg_class c WHERE ${inSchema('c.relnamespace')} AND c.relkind IN ('v', 'm') AND NOT ${fromExtension('pg_class', 'c.oid')} ORDER BY c.relname
         `,
         routines: `
            SELECT p.proname AS name, p.prokind AS kind, pg_catalog.pg_get_function_identity_arguments(p.oid) AS signature, ${comment('p.oid', 'pg_proc')} AS comment,
               CASE WHEN p.prokind = 'a' THEN concat_ws(', ',
                  'SFUNC = ' || ag.aggtransfn, 'STYPE = ' || pg_catalog.format_type(ag.aggtranstype, NULL), 'FINALFUNC = ' || NULLIF(ag.aggfinalfn::text, '-'), 'COMBINEFUNC = ' || NULLIF(ag.aggcombinefn::text, '-'),
                  'MSFUNC = ' || NULLIF(ag.aggmtransfn::text, '-'), 'SORTOP = ' || NULLIF(ag.aggsortop, 0)::pg_catalog.regoperator, 'INITCOND = ' || quote_literal(ag.agginitval)
               ) ELSE pg_catalog.pg_get_functiondef(p.oid) END AS definition
            FROM pg_catalog.pg_proc p LEFT JOIN pg_catalog.pg_aggregate ag ON ag.aggfnoid = p.oid
            WHERE ${inSchema('p.pronamespace')} AND NOT ${fromExtension('pg_proc', 'p.oid')} ORDER BY p.proname, signature
         `,
         triggers: `
            SELECT t.tgname AS name, c.relname AS tab, pg_catalog.pg_get_triggerdef(t.oid) AS definition, t.tgenabled AS enabled, ${comment('t.oid', 'pg_trigger')} AS comment
            FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
            WHERE ${inSchema('c.relnamespace')} AND NOT t.tgisinternal AND NOT c.relispartition ORDER BY c.relname, t.tgname
         `,
         types: `
            SELECT t.typname AS name, t.typtype AS kind, ${comment('t.oid', 'pg_type')} AS comment, CASE t.typtype
               WHEN 'e' THEN 'ENUM (' || (SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid) || ')'
               WHEN 'c' THEN '(' || (SELECT string_agg(quote_ident(a.attname) || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum)
                  FROM pg_catalog.pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped) || ')'
               WHEN 'r' THEN (SELECT 'RANGE (SUBTYPE = ' || pg_catalog.format_type(r.rngsubtype, NULL) || ')' FROM pg_catalog.pg_range r WHERE r.rngtypid = t.oid)
               ELSE concat_ws(' ', pg_catalog.format_type(t.typbasetype, t.typtypmod), 'DEFAULT ' || t.typdefault, CASE WHEN t.typnotnull THEN 'NOT NULL' END,
                  (SELECT string_agg('CONSTRAINT ' || quote_ident(con.conname) || ' ' || pg_catalog.pg_get_constraintdef(con.oid), ' ' ORDER BY con.conname) FROM pg_catalog.pg_constraint con WHERE con.contypid = t.oid AND con.contype = 'c'))
               END AS definition
            FROM pg_catalog.pg_type t
            WHERE ${inSchema('t.typnamespace')} AND NOT ${fromExtension('pg_type', 't.oid')}
            AND (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c'))) ORDER BY t.typname
         `,
         sequences: `
            SELECT c.relname AS name, ${comment('c.oid', 'pg_class')} AS comment, concat_ws(' ', 'AS ' || pg_catalog.format_type(s.seqtypid, NULL), 'START ' || s.seqstart, 'INCREMENT ' || s.seqincrement,
               'MINVALUE ' || s.seqmin, 'MAXVALUE ' || s.seqmax, 'CACHE ' || s.seqcache, CASE WHEN s.seqcycle THEN 'CYCLE' END) AS definition
            FROM pg_catalog.pg_sequence s JOIN pg_catalog.pg_class c ON c.oid = s.seqrelid
            WHERE ${inSchema('c.relnamespace')} AND NOT ${fromExtension('pg_class', 'c.oid')}
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend o WHERE o.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND o.objid = c.oid AND o.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass AND o.refobjsubid > 0 AND o.deptype IN ('a', 'i'))
            ORDER BY c.relname
         `,
         extensionNames: `
            SELECT DISTINCT n.nspname, o.name FROM (
               SELECT t.typnamespace AS namespace, t.typname AS name FROM pg_catalog.pg_type t WHERE ${fromExtension('pg_type', 't.oid')}
               UNION ALL SELECT p.pronamespace, p.proname FROM pg_catalog.pg_proc p WHERE ${fromExtension('pg_proc', 'p.oid')}
               UNION ALL SELECT op.oprnamespace, op.oprname FROM pg_catalog.pg_operator op WHERE ${fromExtension('pg_operator', 'op.oid')}
            ) o JOIN pg_catalog.pg_namespace n ON n.oid = o.namespace WHERE n.nspname <> 'pg_catalog'
         `,
         others: `
            SELECT 'extensions' AS code, extname AS name FROM pg_catalog.pg_extension WHERE ${inSchema('extnamespace')}
            UNION ALL SELECT 'rules', r.rulename FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_class c ON c.oid = r.ev_class WHERE ${inSchema('c.relnamespace')} AND r.rulename <> '_RETURN'
            UNION ALL SELECT 'policies', p.polname FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid WHERE ${inSchema('c.relnamespace')}
            ORDER BY 1, 2
         `
      });

      const tables = new TableSet(rows.tables.filter(({ kind }) => kind !== 'f').map(table => ({
         name: table.name,
         comment: table.comment ?? undefined,
         properties: filled({ unlogged: table.persistence === 'u' ? 'yes' : undefined, partitioned: table.kind === 'p' ? 'yes' : undefined, rowSecurity: table.rls ? 'yes' : undefined }),
         options: filled({ storage: table.options })
      })));
      this._addTableItems(tables, rows);

      const extensionNames: Record<string, string[]> = {};
      for (const { nspname, name } of rows.extensionNames) (extensionNames[nspname] ??= []).push(name);

      const named = (list: { name: string }[]) => list.map(({ name }) => name);
      const others = (code: string) => named(rows.others.filter(row => row.code === code));
      return {
         caseSensitive: { objects: true, columns: true },
         tables: tables.list,
         objects: this._objects(rows),
         notices: noticesOf({
            partitions: named(rows.tables.filter(({ kind }) => kind === 'p')),
            inheritance: named(rows.tables.filter(({ is_inheriting: isInheriting }) => isInheriting)),
            foreignTables: named(rows.tables.filter(({ kind }) => kind === 'f')),
            extensions: others('extensions'),
            rules: others('rules'),
            policies: others('policies')
         }),
         ...(rows.extensionNames.length ? { extensionNames } : {})
      };
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof PostgreSQLRows]: PostgreSQLRows[K][] }) {
      const deferral = ({ deferrable, deferred }: { deferrable: boolean; deferred: boolean }) => words(deferrable && 'DEFERRABLE', deferred && 'INITIALLY DEFERRED');
      const increment = (value: string | null) => value !== null && value !== '1' && `INCREMENT ${value}`;

      for (const column of rows.columns) {
         const autoIncrement = column.identity
            ? words(column.identity === 'a' ? 'ALWAYS AS IDENTITY' : 'BY DEFAULT AS IDENTITY', increment(column.identity_increment))
            : column.serial_increment !== null ? words('serial', increment(column.serial_increment)) : undefined;
         tables.get(column.tab)?.columns.push(filled({
            name: column.name,
            type: column.type,
            nullable: !column.notnull,
            default: column.generated ? undefined : column.value ?? undefined,
            autoIncrement,
            generated: column.generated ? { expression: column.value, stored: column.generated === 's' } : undefined,
            collation: column.collation ?? undefined,
            comment: column.comment ?? undefined
         }));
      }

      tables.group(rows.indexes.filter(({ constraint_type: type }) => type !== 'x'), (table, group) => {
         const [first] = group;
         const keys = group.filter(({ is_included: isIncluded }) => !isIncluded);
         const include = group.filter(({ is_included: isIncluded }) => isIncluded).map(({ col }) => col);
         table.indexes.push(filled<SnapshotIndex>({
            name: first.name,
            type: first.is_primary ? 'PRIMARY' : first.is_unique ? 'UNIQUE' : 'INDEX',
            parts: keys.map(({ col, expression, modifiers }) => filled({ column: col ?? undefined, expression: expression ?? undefined, modifiers: modifiers || undefined })),
            method: first.method,
            include: include.length ? include : undefined,
            where: first.predicate ?? undefined,
            isConstraint: !!first.constraint_type || undefined,
            extra: words(first.same_nulls && 'NULLS NOT DISTINCT', deferral(first))
         }));
      });

      for (const foreign of rows.foreigns) {
         tables.get(foreign.tab)?.foreigns.push(filled({
            name: foreign.name,
            columns: foreign.columns,
            refSchema: foreign.ref_schema,
            refTable: foreign.ref_table,
            refColumns: foreign.ref_columns,
            onUpdate: foreign.on_update,
            onDelete: foreign.on_delete,
            extra: words(foreign.match_full && 'MATCH FULL', deferral(foreign), !foreign.validated && 'NOT VALID')
         }));
      }

      for (const check of rows.checks) {
         tables.get(check.tab)?.checks.push(filled({
            name: check.name,
            // An exclusion constraint has no condition: it's told whole
            clause: check.type === 'c' ? check.expression : check.definition,
            extra: words(check.type === 'c' && check.no_inherit && 'NO INHERIT', !check.validated && 'NOT VALID')
         }));
      }
   }

   private _objects (rows: { [K in keyof PostgreSQLRows]: PostgreSQLRows[K][] }): SnapshotObject[] {
      const comment = ({ comment }: { comment: string | null }) => comment ?? undefined;
      const indexesOf = (view: string) => [...new Set(rows.indexes.filter(({ tab, relkind }) => relkind === 'm' && tab === view).map(({ definition }) => definition))].join(';\n');
      const state: Record<string, string> = { D: 'disabled', R: 'replica', A: 'always' };

      return [
         ...rows.types.map((type): SnapshotObject => filled({ type: type.kind === 'd' ? 'domain' : 'type', name: type.name, definition: type.definition, comment: comment(type) })),
         ...rows.sequences.map((sequence): SnapshotObject => filled({ type: 'sequence', name: sequence.name, definition: sequence.definition, comment: comment(sequence) })),
         ...rows.routines.map((routine): SnapshotObject => ({
            ...filled({ type: ROUTINE_TYPES[routine.kind] ?? 'function', name: routine.name, definition: routine.definition, comment: comment(routine) }),
            signature: routine.signature
         })),
         ...rows.views.map((view): SnapshotObject => filled({
            type: view.kind === 'm' ? 'materializedView' : 'view',
            name: view.name,
            definition: view.definition,
            comment: comment(view),
            properties: filled({ options: view.options ?? undefined, indexes: view.kind === 'm' ? indexesOf(view.name) : undefined })
         })),
         ...rows.triggers.map((trigger): SnapshotObject => filled({
            type: 'trigger',
            name: trigger.name,
            table: trigger.tab,
            definition: trigger.definition,
            comment: comment(trigger),
            properties: filled({ state: state[trigger.enabled] })
         }))
      ];
   }
}
