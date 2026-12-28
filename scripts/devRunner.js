process.env.NODE_ENV = 'development';
// process.env.ELECTRON_ENABLE_LOGGING = true
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = false;
// Terminals spawned by VS Code (and other Electron-based tools) may inherit this,
// which makes Electron start as plain Node.js (no `app`, `BrowserWindow`, ...)
delete process.env.ELECTRON_RUN_AS_NODE;

const chalk = require('chalk');
const electron = require('electron');
const webpack = require('webpack');
const WebpackDevServer = require('webpack-dev-server');
const kill = require('tree-kill');

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const mainConfig = require('../webpack.main.config');
const rendererConfig = require('../webpack.renderer.config');
const workersConfig = require('../webpack.workers.config');

let electronProcess = null;
let manualRestart = null;
const remoteDebugging = process.argv.includes('--remote-debug');
// The terminal of VS Code installed as Flatpak: the Chromium sandbox can't start inside the one of Flatpak
const insideFlatpak = fs.existsSync('/.flatpak-info');

if (remoteDebugging) {
   // disable devtools open in electron
   process.env.RENDERER_REMOTE_DEBUGGING = true;
}

async function killElectron (pid) {
   return new Promise((resolve, reject) => {
      if (pid) {
         kill(pid, 'SIGKILL', err => {
            if (err) reject(err);

            resolve();
         });
      }
      else
         resolve();
   });
}

async function restartElectron () {
   console.log(chalk.gray('\nStarting electron...'));

   const { pid } = electronProcess || {};
   await killElectron(pid);

   electronProcess = spawn(electron, [
      path.join(__dirname, '../dist/main.js'),
      // '--enable-logging', // Enable to show logs from all electron processes
      remoteDebugging ? '--inspect=9222' : '',
      remoteDebugging ? '--remote-debugging-port=9223' : '',
      ...(insideFlatpak ? ['--no-sandbox'] : [])
   ]);

   electronProcess.stdout.on('data', data => {
      console.log(chalk.white(data.toString()));
   });

   electronProcess.stderr.on('data', data => {
      console.error(chalk.red(data.toString()));
   });

   electronProcess.on('exit', code => {
      // DEV_RELAUNCH_EXIT_CODE of src/main/libs/misc/appData.ts: the app asks to be started again (e.g. after clearing its data)
      if (code === 75) {
         electronProcess = null;
         restartElectron();
         return;
      }
      if (!manualRestart) process.exit(0);
   });
}
function startWorkers () {
   const compiler = webpack(workersConfig);
   const { name } = compiler;

   compiler.hooks.afterEmit.tap('afterEmit', () => {
      console.log(chalk.gray(`\nCompiled ${name} script!`));
      console.log(chalk.gray(`\nWatching file changes for ${name} script...`));
   });

   compiler.watch({ aggregateTimeout: 500 }, err => {
      if (err) console.error(chalk.red(err));
   });
}

function startMain () {
   const compiler = webpack(mainConfig);
   const { name } = compiler;

   compiler.hooks.afterEmit.tap('afterEmit', async () => {
      console.log(chalk.gray(`\nCompiled ${name} script!`));

      manualRestart = true;
      await restartElectron();
      startWorkers();

      setTimeout(() => {
         manualRestart = false;
      }, 2500);

      console.log(chalk.gray(`\nWatching file changes for ${name} script...`));
   });

   compiler.watch({ aggregateTimeout: 500 }, err => {
      if (err) console.error(chalk.red(err));
   });
}

// Only this computer can reach the dev server, not the others of the network
const DEV_SERVER_HOST = 'localhost';

// Windows (WinNAT: Hyper-V, WSL, Docker) reserves random port ranges that can include 9080:
// fall back to a free port assigned by the OS, which never hands out reserved ones
function findDevServerPort (preferred = 9080) {
   const tryListen = port => new Promise((resolve, reject) => {
      const probe = net.createServer();
      probe.once('error', reject);
      probe.listen(port, DEV_SERVER_HOST, () => {
         const { port: assigned } = probe.address();
         probe.close(() => resolve(assigned));
      });
   });

   return tryListen(preferred).catch(() => tryListen(0));
}

async function startRenderer (callback) {
   const port = await findDevServerPort();
   if (port !== 9080) console.log(chalk.yellow(`\nPort 9080 unavailable, dev server on port ${port}`));
   process.env.ANTARES_DEV_PORT = String(port);

   const compiler = webpack(rendererConfig);
   const { name } = compiler;

   compiler.hooks.afterEmit.tap('afterEmit', () => {
      console.log(chalk.gray(`\nCompiled ${name} script!`));
      console.log(chalk.gray(`\nWatching file changes for ${name} script...`));
   });

   const server = new WebpackDevServer({
      host: DEV_SERVER_HOST,
      port,
      hot: true,
      client: {
         overlay: true,
         logging: 'warn'
      }
   }, compiler);

   server.startCallback(err => {
      if (err) console.error(chalk.red(err));

      callback();
   });
}

startRenderer(startMain);
