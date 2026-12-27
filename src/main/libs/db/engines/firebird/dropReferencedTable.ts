const quoteString = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;

/** PSQL block that drops a table, if it exists, and the foreign keys to it: Firebird has no DROP TABLE IF EXISTS nor CASCADE */
export function dropReferencedTable (table: string): string {
   const name = quoteString(table);
   const statement = quoteString(`DROP TABLE "${table.replaceAll('"', '""')}"`);

   return `EXECUTE BLOCK AS
   DECLARE fk VARCHAR(255) CHARACTER SET UTF8;
   DECLARE tbl VARCHAR(255) CHARACTER SET UTF8;
BEGIN
   FOR SELECT TRIM(rc.RDB$CONSTRAINT_NAME), TRIM(rc.RDB$RELATION_NAME)
      FROM RDB$RELATION_CONSTRAINTS rc
      JOIN RDB$REF_CONSTRAINTS ref ON ref.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
      JOIN RDB$RELATION_CONSTRAINTS uq ON uq.RDB$CONSTRAINT_NAME = ref.RDB$CONST_NAME_UQ
      WHERE uq.RDB$RELATION_NAME = ${name}
      INTO :fk, :tbl
   DO
      EXECUTE STATEMENT 'ALTER TABLE "' || REPLACE(tbl, '"', '""') || '" DROP CONSTRAINT "' || REPLACE(fk, '"', '""') || '"';

   IF (EXISTS (SELECT 1 FROM RDB$RELATIONS WHERE RDB$RELATION_NAME = ${name})) THEN
      EXECUTE STATEMENT ${statement};
END`;
}
