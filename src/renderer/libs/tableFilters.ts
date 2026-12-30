import customizations from 'common/customizations';
import { FLOAT, NUMBER } from 'common/fieldTypes';
import { ClientCode, TableField } from 'common/interfaces/antares';
import { TableFilterClausole, TableFilterOperator, TableFilterState } from 'common/interfaces/tableApis';
import { literalsOf, PLAIN_NUMBER } from 'common/libs/sqlLiterals';

/** Operators that take no value */
export const NO_VALUE_OPERATORS: TableFilterOperator[] = ['IS NULL', 'IS NOT NULL'];
/** Operators whose value is a comma separated list or a pattern, never a single number */
const NON_NUMERIC_OPERATORS: TableFilterOperator[] = ['IN', 'NOT IN', 'RLIKE', 'NOT RLIKE'];

export const emptyFilterState = (): TableFilterState => ({ mode: 'builder', rows: [], raw: '' });

export const cloneFilterState = (state: TableFilterState): TableFilterState => ({
   mode: state.mode,
   rows: state.rows.map(row => ({ ...row })),
   raw: state.raw
});

export const newFilterRow = (field: string, op: TableFilterOperator = '=', value = ''): TableFilterClausole => ({
   active: true,
   field,
   op,
   value,
   value2: ''
});

/** A condition the server can run: a value operator with an empty value is still valid (`= ''`) */
const isUsableRow = (row: TableFilterClausole, fields: TableField[]) =>
   row.active && fields.some(field => field.name === row.field);

/** Conditions that count as applied (badge, chips) */
export const activeFiltersCount = (state: TableFilterState) => {
   if (state.mode === 'raw')
      return state.raw.trim() ? 1 : 0;
   return state.rows.filter(row => row.active).length;
};

const quoteIdentifier = (name: string, client: ClientCode) => {
   const { elementsWrapper: ew } = customizations[client];
   if (!ew) return name;
   return `${ew}${name.replaceAll(ew, ew + ew)}${ew}`;
};

/** One condition as SQL: string values are escaped by the engine rules, numbers are checked */
export const filterRowToSql = (row: TableFilterClausole, fieldType: string, client: ClientCode) => {
   const isNumeric = [...NUMBER, ...FLOAT].includes(fieldType) && !NON_NUMERIC_OPERATORS.includes(row.op);
   const literals = literalsOf(client);
   const literal = (val: string) => {
      if (isNumeric) {
         const trimmed = String(val ?? '').trim();
         // An invalid number matches nothing, as an empty string does
         return PLAIN_NUMBER.test(trimmed) ? literals.number(trimmed, fieldType) : literals.string('');
      }
      return literals.string(String(val ?? ''));
   };

   let value: string;

   switch (row.op) {
      case 'BETWEEN':
         value = `${literal(row.value)} AND ${literal(row.value2)}`;
         break;
      case 'IN':
      case 'NOT IN': {
         const isNumericField = [...NUMBER, ...FLOAT].includes(fieldType);
         const list = String(row.value ?? '').split(',').map(val => {
            val = val.trim();
            return isNumericField ? literals.number(val, fieldType) : literals.string(val);
         });
         value = `(${list.join(', ')})`;
         break;
      }
      case 'IS NULL':
      case 'IS NOT NULL':
         value = '';
         break;
      case 'LIKE':
      case 'NOT LIKE':
         value = literals.string(`%${row.value ?? ''}%`);
         break;
      default:
         value = literal(row.value);
   }

   return `${quoteIdentifier(row.field, client)} ${row.op}${value ? ` ${value}` : ''}`;
};

/** WHERE clauses (joined with AND by the query builder) */
export const filterStateToWhere = (state: TableFilterState, fields: TableField[], client: ClientCode): string[] => {
   if (state.mode === 'raw') {
      const raw = state.raw.trim().replace(/;+\s*$/, '');
      return raw ? [`(${raw})`] : [];
   }

   return state.rows
      .filter(row => isUsableRow(row, fields))
      .map(row => filterRowToSql(row, fields.find(field => field.name === row.field).type, client));
};

/** Short text of a condition, for the chips */
export const filterRowLabel = (row: TableFilterClausole) => {
   if (NO_VALUE_OPERATORS.includes(row.op))
      return `${row.field} ${row.op}`;
   if (row.op === 'BETWEEN')
      return `${row.field} BETWEEN ${row.value} AND ${row.value2}`;
   if (row.op === 'IN' || row.op === 'NOT IN')
      return `${row.field} ${row.op} (${row.value})`;
   return `${row.field} ${row.op} ${row.value}`;
};
