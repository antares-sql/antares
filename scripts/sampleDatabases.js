/**
 * Sample databases for development, from https://github.com/antares-sql/test-databases
 *
 * - downloads the dumps once (cached in docker/samples/.cache, pinned to SAMPLES_REF);
 * - loads them into the running test DBs of docker/docker-compose.yml (start them with `npm run test:db:up`):
 *   MySQL gets the classicmodels, sakila and world_x databases, MariaDB the first two
 *   (world_x holds an X DevAPI document collection, MySQL-only),
 *   PostgreSQL gets the chinook, netflix and pagila schemas in antares_test;
 * - copies the SQLite ones into docker/samples/sqlite, where "Apply debug data" finds them;
 * - creates the DuckDB databases chinook and showcase in docker/samples/duckdb, with some data files next to them;
 * - creates the Firebird database samples.fdb from the bookshop script;
 * - creates the SQL Server databases Northwind, pubs and AdventureWorksLT (restored from a backup).
 *
 * Running it again resets the samples to their original content.
 * Usage: npm run test:db:samples [-- mysql maria pg firebird sqlserver sqlite duckdb]
 *
 * ANTARES_TEST_SAMPLES_SOURCE=<folder>: reads the dumps from a local clone of the repo above, to try changes to them.
 *
 * --if-missing (run by `npm run test:db:up`): loads only the engines whose samples are not there yet,
 * so running containers keep their changes. ANTARES_TEST_NO_SAMPLES=1 turns it off (CI).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SAMPLES_REPO = 'antares-sql/test-databases';
const SAMPLES_REF = '57063e7c71cb89b196376f17f3e721e13e87b638';

const ROOT = path.resolve(__dirname, '..');
const COMPOSE_FILE = path.join(ROOT, 'docker', 'docker-compose.yml');
const SAMPLES_DIR = path.join(ROOT, 'docker', 'samples');
const CACHE_DIR = path.join(SAMPLES_DIR, '.cache');
const SQLITE_DIR = process.env.ANTARES_TEST_SQLITE_DIR || path.join(SAMPLES_DIR, 'sqlite');

const DUCKDB_DIR = process.env.ANTARES_TEST_DUCKDB_DIR || path.join(SAMPLES_DIR, 'duckdb');
const LOCAL_SOURCE = process.env.ANTARES_TEST_SAMPLES_SOURCE && path.resolve(process.env.ANTARES_TEST_SAMPLES_SOURCE);

const mysqlDumps = [
   'docker/mysql/init-sql/01-classicmodels.sql',
   'docker/mysql/init-sql/02-sakila-schema.sql',
   'docker/mysql/init-sql/03-sakila-data.sql',
   'docker/mysql/init-sql/04-world_x.sql'
];
const mysqlReset = 'DROP DATABASE IF EXISTS classicmodels; DROP DATABASE IF EXISTS sakila; DROP DATABASE IF EXISTS world_x;';

/** Engines that run in docker: compose service, CLI that reads SQL from stdin, dumps */
const dockerEngines = {
   mysql: {
      service: 'mysql',
      command: ['mysql', '-uroot', '--default-character-set=utf8mb4'],
      env: { MYSQL_PWD: 'antares' },
      reset: mysqlReset,
      samples: ['classicmodels', 'sakila', 'world_x'],
      dumps: mysqlDumps
   },
   maria: {
      service: 'mariadb',
      command: ['mariadb', '-uroot', '--default-character-set=utf8mb4'],
      env: { MYSQL_PWD: 'antares' },
      reset: mysqlReset,
      samples: ['classicmodels', 'sakila'],
      dumps: mysqlDumps.filter(dump => !dump.includes('world_x'))
   },
   pg: {
      service: 'postgres',
      command: ['psql', '-U', 'postgres', '-d', 'antares_test', '-q', '-v', 'ON_ERROR_STOP=1'],
      env: {},
      reset: 'DROP SCHEMA IF EXISTS chinook, netflix, pagila CASCADE;',
      samples: ['chinook', 'netflix', 'pagila'],
      dumps: [
         'docker/pg/init-sql/01-chinook.sql',
         'docker/pg/init-sql/02-netflix.sql',
         'docker/pg/init-sql/03-pagila.sql'
      ]
   }
};

const sqliteFiles = ['sqlite/chinook.db', 'sqlite/northwind.db'];

/** DuckDB databases, created by their script: the showcase one also writes data files (Parquet, CSV, JSON) */
const duckdbScripts = {
   'chinook.duckdb': 'duckdb/01-chinook.sql',
   'showcase.duckdb': 'duckdb/02-showcase.sql'
};

/** Firebird has no schemas: the samples are a database of their own, created by isql */
const firebirdSample = {
   service: 'firebird',
   database: '/var/lib/firebird/data/samples.fdb',
   scripts: ['docker/firebird/init-sql/01-bookshop.sql']
};

/**
 * SQL Server samples are databases of their own. sqlcmd breaks the long lines it reads from stdin,
 * so files are copied into the container: .sql scripts create their database, a NN-Name.bak is restored as "Name"
 */
const sqlserverSample = {
   service: 'sqlserver',
   password: 'Antares_Test1!',
   databases: ['Northwind', 'pubs', 'AdventureWorksLT'],
   files: [
      'docker/mssql/init-sql/01-northwind.sql',
      'docker/mssql/init-sql/02-pubs.sql',
      'docker/mssql/init-sql/03-AdventureWorksLT.bak'
   ]
};

const cachePath = file => path.join(LOCAL_SOURCE || CACHE_DIR, ...file.split('/'));

async function download (file) {
   const target = cachePath(file);
   if (fs.existsSync(target)) return;
   if (LOCAL_SOURCE) throw new Error(`${target} not found`);

   const url = `https://raw.githubusercontent.com/${SAMPLES_REPO}/${SAMPLES_REF}/${file}`;
   console.log(`Downloading ${file}`);
   const res = await fetch(url);
   if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);

   fs.mkdirSync(path.dirname(target), { recursive: true });
   fs.writeFileSync(`${target}.part`, Buffer.from(await res.arrayBuffer()));
   fs.renameSync(`${target}.part`, target);
}

function compose (args, options = {}) {
   return spawnSync('docker', ['compose', '-f', COMPOSE_FILE, ...args], { encoding: 'utf8', ...options });
}

function runningServices () {
   const res = compose(['ps', '--services', '--status', 'running']);
   if (res.error || res.status !== 0)
      throw new Error(`docker compose ps failed: ${res.error?.message || res.stderr}`);
   return res.stdout.split(/\r?\n/).filter(Boolean);
}

/** Runs the engine CLI inside its container, feeding `input` (string or file path) to stdin */
function execSql (engine, input, isFile) {
   const envArgs = Object.entries(engine.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
   const args = ['exec', '-T', ...envArgs, engine.service, ...engine.command];
   const fd = isFile ? fs.openSync(input, 'r') : null;

   try {
      const res = compose(args, isFile
         ? { stdio: [fd, 'ignore', 'pipe'] }
         : { input, stdio: ['pipe', 'ignore', 'pipe'] });
      if (res.status !== 0)
         throw new Error(res.stderr || `exit code ${res.status}`);
   }
   finally {
      if (fd !== null) fs.closeSync(fd);
   }
}

/** Runs `sql` with the engine CLI and returns its output */
function querySql (engine, sql) {
   const envArgs = Object.entries(engine.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
   const res = compose(['exec', '-T', ...envArgs, engine.service, ...engine.command], {
      input: sql,
      stdio: ['pipe', 'pipe', 'pipe']
   });
   if (res.status !== 0) throw new Error(res.stderr || `exit code ${res.status}`);
   return res.stdout;
}

function loadDocker (name, engine) {
   console.log(`Loading samples into ${name}...`);
   execSql(engine, engine.reset, false);
   for (const dump of engine.dumps) {
      console.log(`  ${path.basename(dump)}`);
      execSql(engine, cachePath(dump), true);
   }
}

function loadFirebird () {
   console.log('Loading samples into firebird...');
   const { service, database } = firebirdSample;

   // Reset: the database is created again
   const rm = compose(['exec', '-T', service, 'rm', '-f', database], { stdio: ['ignore', 'ignore', 'pipe'] });
   if (rm.status !== 0) throw new Error(rm.stderr || `exit code ${rm.status}`);

   const create = `SET NAMES UTF8;\nCREATE DATABASE 'localhost:${database}' USER 'SYSDBA' PASSWORD 'antares' PAGE_SIZE 16384 DEFAULT CHARACTER SET UTF8;\n`;
   const scripts = firebirdSample.scripts.map(script => {
      console.log(`  ${path.basename(script)}`);
      return fs.readFileSync(cachePath(script), 'utf8');
   });

   // -bail: stops at the first error, with a non-zero exit code
   const res = compose(['exec', '-T', service, '/opt/firebird/bin/isql', '-q', '-bail', '-ch', 'UTF8'], {
      input: create + scripts.join('\n'),
      stdio: ['pipe', 'pipe', 'pipe']
   });
   if (res.status !== 0) throw new Error(res.stderr || res.stdout || `exit code ${res.status}`);
   console.log(`Firebird sample ready: ${database} (debug connection "Docker Firebird samples")`);
}

function sqlcmd (args) {
   const { service, password } = sqlserverSample;
   const res = compose(['exec', '-T', service, '/opt/mssql-tools18/bin/sqlcmd', '-C', '-b', '-S', 'localhost', '-U', 'sa', '-P', password, '-f', '65001', ...args], {
      stdio: ['ignore', 'pipe', 'pipe']
   });
   if (res.status !== 0) throw new Error(res.stderr || res.stdout || `exit code ${res.status}`);
   return res.stdout;
}

/** Whether all the samples of an engine are already there (--if-missing) */
function hasSamples (name) {
   const engine = dockerEngines[name];
   if (engine) {
      const sql = name === 'pg'
         ? 'SELECT nspname FROM pg_namespace;'
         : 'SELECT schema_name FROM information_schema.schemata;';
      const found = querySql(engine, sql).split(/\r?\n/).map(line => line.trim());
      return engine.samples.every(sample => found.includes(sample));
   }
   if (name === 'firebird')
      return compose(['exec', '-T', firebirdSample.service, 'test', '-f', firebirdSample.database], { stdio: 'ignore' }).status === 0;
   if (name === 'sqlserver') {
      const found = sqlcmd(['-h', '-1', '-W', '-Q', 'SET NOCOUNT ON; SELECT name FROM sys.databases']).split(/\r?\n/).map(line => line.trim());
      return sqlserverSample.databases.every(db => found.includes(db));
   }
   if (name === 'sqlite')
      return sqliteFiles.every(file => fs.existsSync(path.join(SQLITE_DIR, path.basename(file))));
   if (name === 'duckdb')
      return Object.keys(duckdbScripts).every(file => fs.existsSync(path.join(DUCKDB_DIR, file)));
   return false;
}

function loadSqlServer () {
   console.log('Loading samples into sqlserver...');
   const { service } = sqlserverSample;
   const run = (args, label) => {
      const res = compose(args, { stdio: ['ignore', 'ignore', 'pipe'] });
      if (res.status !== 0) throw new Error(`${label}: ${res.stderr || `exit code ${res.status}`}`);
   };

   // Reset: open connections (e.g. from the app) would block DROP DATABASE
   sqlcmd(['-Q', sqlserverSample.databases.map(db =>
      `IF DB_ID(N'${db}') IS NOT NULL BEGIN ALTER DATABASE [${db}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${db}] END`
   ).join('; ')]);

   const dir = '/tmp/antares-samples';
   run(['exec', '-T', service, 'mkdir', '-p', dir], 'mkdir');

   for (const file of sqlserverSample.files) {
      const name = path.basename(file);
      const target = `${dir}/${name}`;
      console.log(`  ${name}`);
      run(['cp', cachePath(file), `${service}:${target}`], `copy ${name}`);

      if (name.endsWith('.sql'))
         sqlcmd(['-i', target]);
      else {
         // Logical file names of the backup, moved into the server data folder
         const db = name.replace(/^\d+-/, '').replace(/\.bak$/, '');
         const list = sqlcmd(['-h', '-1', '-W', '-s', '|', '-Q', `SET NOCOUNT ON; RESTORE FILELISTONLY FROM DISK = N'${target}'`]);
         const moves = list.split(/\r?\n/)
            .map(line => line.split('|'))
            .filter(cols => cols.length > 2)
            .map(([logical, , type], i) => {
               const suffix = type === 'L' ? '_log.ldf' : type === 'D' && i === 0 ? '.mdf' : `_${i}.ndf`;
               return `, MOVE N'${logical}' TO N'/var/opt/mssql/data/${db}${suffix}'`;
            })
            .join('');
         sqlcmd(['-Q', `RESTORE DATABASE [${db}] FROM DISK = N'${target}' WITH REPLACE${moves}`]);
      }
   }

   run(['exec', '-T', service, 'rm', '-rf', dir], 'cleanup');
   console.log(`SQL Server samples ready: ${sqlserverSample.databases.join(', ')} (debug connections "Docker SQL Server <database>")`);
}

function copySqlite () {
   fs.mkdirSync(SQLITE_DIR, { recursive: true });
   for (const file of sqliteFiles) {
      const target = path.join(SQLITE_DIR, path.basename(file));
      fs.copyFileSync(cachePath(file), target);
      console.log(`SQLite sample ready: ${target}`);
   }
}

async function createDuckdb () {
   console.log('Creating the DuckDB samples...');
   const { DuckDBInstance } = require('@duckdb/node-api');
   const previousDir = process.cwd();
   fs.mkdirSync(path.join(DUCKDB_DIR, 'files'), { recursive: true });
   process.chdir(DUCKDB_DIR); // The scripts write their data files in ./files

   try {
      for (const [file, script] of Object.entries(duckdbScripts)) {
         // Created aside, so an error leaves the previous one
         const part = `${file}.part`;
         for (const old of [part, `${part}.wal`]) fs.rmSync(old, { force: true });

         const instance = await DuckDBInstance.create(part);
         const connection = await instance.connect();
         try {
            const statements = await connection.extractStatements(fs.readFileSync(cachePath(script), 'utf8'));
            for (let i = 0; i < statements.count; i++) {
               const statement = await statements.prepare(i);
               await statement.run();
               statement.destroySync();
            }
         }
         finally {
            connection.closeSync();
            instance.closeSync();
         }

         fs.rmSync(`${file}.wal`, { force: true });
         try {
            fs.renameSync(part, file);
         }
         catch (err) {
            throw ['EPERM', 'EBUSY', 'EACCES'].includes(err.code) ? new Error(`${file} is in use: disconnect from it and try again`) : err;
         }
         console.log(`DuckDB sample ready: ${path.join(DUCKDB_DIR, file)}`);
      }
   }
   finally {
      process.chdir(previousDir);
   }
}

async function main () {
   const all = [...Object.keys(dockerEngines), 'firebird', 'sqlserver', 'sqlite', 'duckdb'];
   const args = process.argv.slice(2);
   const ifMissing = args.includes('--if-missing');
   const requested = args.filter(arg => arg !== '--if-missing');
   const unknown = requested.filter(e => !all.includes(e));
   if (unknown.length) throw new Error(`Unknown engines: ${unknown.join(', ')} (available: ${all.join(', ')})`);
   let selected = requested.length ? requested : all;

   if (ifMissing && process.env.ANTARES_TEST_NO_SAMPLES) {
      console.log('Sample databases skipped (ANTARES_TEST_NO_SAMPLES)');
      return;
   }

   const docker = selected.filter(e => dockerEngines[e]);
   /** Engines with a loader of their own: name → [service, loader, files to download] */
   const custom = {
      firebird: [firebirdSample.service, loadFirebird, firebirdSample.scripts],
      sqlserver: [sqlserverSample.service, loadSqlServer, sqlserverSample.files]
   };
   const customSelected = Object.keys(custom).filter(name => selected.includes(name));
   const running = docker.length || customSelected.length ? runningServices() : [];
   let toLoad = docker.filter(name => {
      if (running.includes(dockerEngines[name].service)) return true;
      console.warn(`Skipping ${name}: service "${dockerEngines[name].service}" is not running (npm run test:db:up)`);
      return false;
   });

   let customToLoad = customSelected.filter(name => {
      if (running.includes(custom[name][0])) return true;
      console.warn(`Skipping ${name}: service "${custom[name][0]}" is not running (npm run test:db:up)`);
      return false;
   });

   if (ifMissing) {
      const present = [...toLoad, ...customToLoad, 'sqlite', 'duckdb'].filter(name => selected.includes(name) && hasSamples(name));
      if (present.length)
         console.log(`Samples already loaded: ${present.join(', ')} (npm run test:db:samples resets them)`);
      toLoad = toLoad.filter(name => !present.includes(name));
      customToLoad = customToLoad.filter(name => !present.includes(name));
      selected = selected.filter(name => !present.includes(name));
      if (!toLoad.length && !customToLoad.length && !selected.includes('sqlite') && !selected.includes('duckdb')) return;
   }

   const files = new Set(toLoad.flatMap(name => dockerEngines[name].dumps));
   customToLoad.forEach(name => custom[name][2].forEach(f => files.add(f)));
   if (selected.includes('sqlite')) sqliteFiles.forEach(f => files.add(f));
   if (selected.includes('duckdb')) Object.values(duckdbScripts).forEach(f => files.add(f));
   for (const file of files) await download(file);

   const failed = [];
   for (const name of toLoad) {
      try {
         loadDocker(name, dockerEngines[name]);
      }
      catch (err) {
         failed.push(name);
         console.error(`Failed to load samples into ${name}:\n${err.message}`);
      }
   }

   for (const name of customToLoad) {
      try {
         custom[name][1]();
      }
      catch (err) {
         failed.push(name);
         console.error(`Failed to load samples into ${name}:\n${err.message}`);
      }
   }

   if (selected.includes('sqlite')) copySqlite();
   if (selected.includes('duckdb')) {
      try {
         await createDuckdb();
      }
      catch (err) {
         failed.push('duckdb');
         console.error(`Failed to create the DuckDB samples:\n${err.message}`);
      }
   }

   if (failed.length) process.exit(1);
   console.log('Done. In the app (development only): Settings → Data → Apply debug data');
}

main().catch(err => {
   console.error(err.message);
   process.exit(1);
});
