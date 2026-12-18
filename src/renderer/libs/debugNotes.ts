import { ChartConfig } from 'common/interfaces/charts';
import { DEBUG_CONNECTION_PREFIX } from 'common/libs/testConnections';

import type { ConnectionNote } from '@/stores/scratchpad';

/** Fixed prefix: debug notes are recognized (and replaced) by uid */
export const DEBUG_NOTE_PREFIX = 'NDEBUG';

/** Debug connections of testConnections.ts the saved queries belong to */
const CONNECTIONS = {
   chinook: `${DEBUG_CONNECTION_PREFIX}SQLITECHINOOK`,
   northwind: `${DEBUG_CONNECTION_PREFIX}SQLITENORTHWIND`,
   mysql: `${DEBUG_CONNECTION_PREFIX}MYSQL`,
   maria: `${DEBUG_CONNECTION_PREFIX}MARIA`,
   pg: `${DEBUG_CONNECTION_PREFIX}PG`,
   mssqlNorthwind: `${DEBUG_CONNECTION_PREFIX}MSSQLNORTHWIND`,
   duckdbShowcase: `${DEBUG_CONNECTION_PREFIX}DUCKDBSHOWCASE`,
   duckdbMemory: `${DEBUG_CONNECTION_PREFIX}DUCKDBINMEMORY`
};

const chart = (config: Omit<ChartConfig, 'v'>): ChartConfig => ({ v: 1, ...config });

interface DebugNote extends Omit<ConnectionNote, 'uid' | 'date' | 'isArchived'> {
   key: string;
   /** Days before today, to fill several day groups of the list */
   daysAgo: number;
   isArchived?: boolean;
}

const NOTES: DebugNote[] = [
   // Notes and TODOs: all connections, one connection, archived, markdown of every kind
   {
      key: 'MARKDOWN',
      cUid: null,
      type: 'note',
      title: 'Markdown showcase',
      daysAgo: 0,
      note: [
         '# Heading 1',
         '## Heading 2',
         '',
         'Text with **bold**, *italic*, ~~strikethrough~~, `inline code` and a [link](https://antares-sql.app).',
         '',
         '- first item',
         '- second item',
         '  - nested item',
         '',
         '1. ordered',
         '2. list',
         '',
         '> A quote over',
         '> two lines',
         '',
         '| Engine | Port |',
         '| --- | ---: |',
         '| MySQL | 33306 |',
         '| PostgreSQL | 55432 |',
         '',
         '```sql',
         'SELECT film_id, title',
         'FROM pagila.film',
         'WHERE rating = \'PG-13\';',
         '```',
         '',
         '---',
         '',
         'Last line after a rule.'
      ].join('\n')
   },
   {
      key: 'PLAIN',
      cUid: null,
      type: 'note',
      title: 'NOTE: plain text without markdown',
      daysAgo: 1,
      note: 'Just one line of plain text, no markdown, to compare with the other notes.'
   },
   {
      key: 'LONG',
      cUid: CONNECTIONS.pg,
      type: 'note',
      title: 'A very long title that does not fit in the list of the notes and has to be cut with an ellipsis somewhere',
      daysAgo: 2,
      note: Array.from({ length: 30 }, (_, i) =>
         `Paragraph ${i + 1}: long notes scroll inside the preview. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`
      ).join('\n\n')
   },
   {
      key: 'UNICODE',
      cUid: CONNECTIONS.mysql,
      type: 'note',
      title: 'Unicode: àèìòù 日本語 العربية 🚀',
      daysAgo: 3,
      note: 'Accents àèìòù, CJK 日本語のテキスト, RTL العربية والعبرية עברית, emoji 🚀🐘🐬 and a very_long_identifier_without_spaces_that_has_to_wrap_somewhere_in_the_preview_frame.'
   },
   {
      key: 'ARCHIVEDNOTE',
      cUid: null,
      type: 'note',
      title: 'Archived note',
      daysAgo: 20,
      isArchived: true,
      note: 'An archived note: shown only among the archived ones.'
   },
   {
      key: 'TODOOPEN',
      cUid: null,
      type: 'todo',
      title: 'TODO: check the charts on every engine',
      daysAgo: 0,
      note: '- [ ] SQLite\n- [ ] MySQL and MariaDB\n- [ ] PostgreSQL\n- [ ] SQL Server\n- [ ] DuckDB'
   },
   {
      key: 'TODOCONN',
      cUid: CONNECTIONS.maria,
      type: 'todo',
      title: 'TODO: add an index on sakila.rental',
      daysAgo: 5,
      note: 'Rentals by day are slow: add an index on `rental_date`.'
   },
   {
      key: 'TODODONE',
      cUid: CONNECTIONS.chinook,
      type: 'todo',
      title: 'TODO: done and archived',
      daysAgo: 9,
      isArchived: true,
      note: 'A completed TODO.'
   },

   // Saved queries: every chart type and option, without chart, without name, with a chart that does not fit
   {
      key: 'QLINEAREA',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Revenue by month (line, area)',
      daysAgo: 0,
      note: 'SELECT strftime(\'%Y-%m\', InvoiceDate) AS month, ROUND(SUM(Total), 2) AS revenue\nFROM invoices\nGROUP BY month\nORDER BY month;',
      chart: chart({ type: 'line', x: 'month', y: ['revenue'], area: true })
   },
   {
      key: 'QBARHORIZONTAL',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Top 10 genres by tracks (horizontal bar)',
      daysAgo: 1,
      note: 'SELECT g.Name AS genre, COUNT(*) AS tracks\nFROM tracks t\nJOIN genres g ON g.GenreId = t.GenreId\nGROUP BY g.Name\nORDER BY tracks DESC\nLIMIT 10;',
      chart: chart({ type: 'bar', x: 'genre', y: ['tracks'], horizontal: true })
   },
   {
      key: 'QBARSTACKED',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Revenue by year and country (stacked bar, series by column)',
      daysAgo: 1,
      note: 'SELECT strftime(\'%Y\', InvoiceDate) AS year, BillingCountry AS country, ROUND(SUM(Total), 2) AS revenue\nFROM invoices\nWHERE BillingCountry IN (\'USA\', \'Canada\', \'France\', \'Brazil\', \'Germany\')\nGROUP BY year, country\nORDER BY year, country;',
      chart: chart({ type: 'bar', x: 'year', y: ['revenue'], seriesBy: 'country', stacked: true })
   },
   {
      key: 'QKPI',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Total revenue (KPI)',
      daysAgo: 2,
      note: 'SELECT ROUND(SUM(Total), 2) AS total_revenue\nFROM invoices;',
      chart: chart({ type: 'kpi', x: 'total_revenue', y: ['total_revenue'] })
   },
   {
      key: 'QSCATTER',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Track length and size (scatter, over the row limit)',
      daysAgo: 2,
      note: 'SELECT ROUND(Milliseconds / 1000.0, 1) AS seconds, ROUND(Bytes / 1048576.0, 2) AS megabytes\nFROM tracks\nWHERE MediaTypeId = 1;',
      chart: chart({ type: 'scatter', x: 'seconds', y: ['megabytes'] })
   },
   {
      key: 'QBROKEN',
      cUid: CONNECTIONS.chinook,
      type: 'query',
      title: 'Chart on a column the query no longer returns',
      daysAgo: 4,
      note: 'SELECT strftime(\'%Y\', InvoiceDate) AS year, COUNT(*) AS invoices\nFROM invoices\nGROUP BY year;',
      chart: chart({ type: 'line', x: 'year', y: ['revenue'] })
   },
   {
      key: 'QPIE',
      cUid: CONNECTIONS.northwind,
      type: 'query',
      title: 'Products by category (pie)',
      daysAgo: 3,
      note: 'SELECT c.CategoryName AS category, COUNT(*) AS products\nFROM Products p\nJOIN Categories c ON c.CategoryID = p.CategoryID\nGROUP BY c.CategoryName\nORDER BY products DESC;',
      chart: chart({ type: 'pie', x: 'category', y: ['products'] })
   },
   {
      key: 'QNOCHART',
      cUid: CONNECTIONS.northwind,
      type: 'query',
      daysAgo: 6,
      note: 'SELECT *\nFROM "Order Details"\nLIMIT 100;'
   },
   {
      key: 'QLINEMULTI',
      cUid: CONNECTIONS.mysql,
      type: 'query',
      title: 'Payments by month (line, two series)',
      daysAgo: 0,
      note: 'SELECT DATE_FORMAT(paymentDate, \'%Y-%m\') AS month, SUM(amount) AS total, COUNT(*) AS payments\nFROM classicmodels.payments\nGROUP BY month\nORDER BY month;',
      chart: chart({ type: 'line', x: 'month', y: ['total', 'payments'] })
   },
   {
      key: 'QBARMYSQL',
      cUid: CONNECTIONS.mysql,
      type: 'query',
      title: 'Stock by product line (bar)',
      daysAgo: 7,
      note: 'SELECT productLine, SUM(quantityInStock) AS in_stock\nFROM classicmodels.products\nGROUP BY productLine;',
      chart: chart({ type: 'bar', x: 'productLine', y: ['in_stock'] })
   },
   {
      key: 'QTIMEAXIS',
      cUid: CONNECTIONS.maria,
      type: 'query',
      title: 'Rentals by day (line on a date axis)',
      daysAgo: 1,
      note: 'SELECT DATE(rental_date) AS day, COUNT(*) AS rentals\nFROM sakila.rental\nGROUP BY day\nORDER BY day;',
      chart: chart({ type: 'line', x: 'day', y: ['rentals'] })
   },
   {
      key: 'QPGBAR',
      cUid: CONNECTIONS.pg,
      type: 'query',
      title: 'Revenue by film category (bar)',
      daysAgo: 0,
      note: 'SELECT c.name AS category, SUM(p.amount) AS revenue\nFROM pagila.payment p\nJOIN pagila.rental r USING (rental_id)\nJOIN pagila.inventory i USING (inventory_id)\nJOIN pagila.film_category fc USING (film_id)\nJOIN pagila.category c USING (category_id)\nGROUP BY c.name\nORDER BY revenue DESC;',
      chart: chart({ type: 'bar', x: 'category', y: ['revenue'] })
   },
   {
      key: 'QPGSERIES',
      cUid: CONNECTIONS.pg,
      type: 'query',
      title: 'Netflix titles by year and type (line, series by column)',
      daysAgo: 8,
      note: 'SELECT release_year, type, COUNT(*) AS titles\nFROM netflix.netflix_shows\nWHERE release_year >= 2000\nGROUP BY release_year, type\nORDER BY release_year, type;',
      chart: chart({ type: 'line', x: 'release_year', y: ['titles'], seriesBy: 'type' })
   },
   {
      key: 'QMSSQLMULTI',
      cUid: CONNECTIONS.mssqlNorthwind,
      type: 'query',
      title: 'Sales by employee (bar on the second result set)',
      daysAgo: 4,
      note: 'SELECT COUNT(*) AS orders FROM Orders;\n\nSELECT e.LastName AS employee, CAST(SUM(od.UnitPrice * od.Quantity * (1 - od.Discount)) AS DECIMAL(12, 2)) AS sales\nFROM Orders o\nJOIN [Order Details] od ON od.OrderID = o.OrderID\nJOIN Employees e ON e.EmployeeID = o.EmployeeID\nGROUP BY e.LastName\nORDER BY sales DESC;',
      chart: chart({ type: 'bar', x: 'employee', y: ['sales'], resultIndex: 1 })
   },
   {
      key: 'QDUCKDBSERIES',
      cUid: CONNECTIONS.duckdbShowcase,
      type: 'query',
      title: 'Revenue by month and category (line, series by column)',
      daysAgo: 0,
      note: 'SELECT month, category, revenue\nFROM reports.monthly_sales\nORDER BY month, category;',
      chart: chart({ type: 'line', x: 'month', y: ['revenue'], seriesBy: 'category' })
   },
   {
      key: 'QDUCKDBMACRO',
      cUid: CONNECTIONS.duckdbShowcase,
      type: 'query',
      title: 'Top customers (bar on a table macro)',
      daysAgo: 1,
      note: 'SELECT name, spent\nFROM shop.top_customers(how_many := 15);',
      chart: chart({ type: 'bar', x: 'name', y: ['spent'], horizontal: true })
   },
   {
      key: 'QDUCKDBPARQUET',
      cUid: CONNECTIONS.duckdbMemory,
      type: 'query',
      title: 'Orders by status in a Parquet file (pie)',
      daysAgo: 0,
      note: 'SELECT status, COUNT(*) AS orders\nFROM \'docker/samples/duckdb/files/orders.parquet\'\nGROUP BY status;',
      chart: chart({ type: 'pie', x: 'status', y: ['orders'] })
   },
   {
      key: 'QDUCKDBCSV',
      cUid: CONNECTIONS.duckdbMemory,
      type: 'query',
      title: 'Average temperatures in a compressed CSV file (line, series by column)',
      daysAgo: 2,
      note: 'SELECT date_trunc(\'hour\', measured_at) AS hour, sensor, round(avg(temperature), 2) AS degrees\nFROM \'docker/samples/duckdb/files/temperatures.csv.gz\'\nGROUP BY ALL\nORDER BY hour, sensor;',
      chart: chart({ type: 'line', x: 'hour', y: ['degrees'], seriesBy: 'sensor' })
   }
];

/**
 * Notes, TODOs and saved queries (with charts) of the debug connections, as test cases of the notes
 * and of the charts. Dates relative to now, so that the list shows several day groups.
 */
export function getDebugNotes (now = new Date()): ConnectionNote[] {
   return NOTES.map(({ key, daysAgo, isArchived = false, ...note }, i) => {
      const date = new Date(now);
      date.setDate(date.getDate() - daysAgo);
      date.setMinutes(date.getMinutes() - i); // a different time for each note of the same day

      return { ...note, uid: `${DEBUG_NOTE_PREFIX}${key}`, date, isArchived };
   });
}
