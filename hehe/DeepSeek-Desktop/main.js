const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');

const APP_ID = 'Local.DeepSeekChat.Desktop';
const NODE_EXE = path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe');
const DSH_BIN = path.join(__dirname, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const DSH_HOME = path.join(os.homedir(), '.dsh');
const PORT = 3080;

app.setName('DeepSeek Chat');
app.setAppUserModelId(APP_ID);

let window;
let dshProcess;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
  });
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('DeepSeek Chat', error.message);
    app.quit();
  });
}

function probe(url) {
  return new Promise(resolve => {
    const request = http.get(url, response => {
      response.resume();
      resolve(response.statusCode === 200 || (response.statusCode === 303 && Boolean(response.headers['set-cookie'])));
    });
    request.setTimeout(2500, () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

function startDSH() {
  return new Promise((resolve, reject) => {
    const logFile = path.join(path.dirname(process.execPath), 'dsh-server.log');
    const logStream = fs.createWriteStream(logFile, { flags: 'w' });

    dshProcess = spawn(NODE_EXE, [DSH_BIN, '--profile', 'web', '--no-open'], {
      env: { ...process.env, DSH_HOME },
      windowsHide: true,
      shell: false
    });

    const timeout = setTimeout(
      () => reject(new Error(`DSH server did not start within 60 seconds.\nLog: ${logFile}`)),
      60000
    );

    let stderrBuf = '';

    function findUrl(text) {
      logStream.write(text);
      const match = text.match(/http:\/\/127\.0\.0\.1:\d+\/\?[A-Za-z0-9=_&%-]+/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[0].trim());
      }
    }

    dshProcess.stdout.on('data', d => findUrl(d.toString()));
    dshProcess.stderr.on('data', d => { stderrBuf += d.toString(); findUrl(d.toString()); });
    dshProcess.on('error', err => { clearTimeout(timeout); reject(err); });
    dshProcess.on('exit', code => {
      if (code !== 0) {
        clearTimeout(timeout);
        logStream.end();
        reject(new Error(`DSH exited with code ${code}\n\n${stderrBuf.slice(-800)}\n\nFull log: ${logFile}`));
      }
    });
  });
}

async function start() {
  const icon = path.join(__dirname, 'deepseek-transparent.ico');

  // Create desktop shortcut (ignore failure if icon missing)
  try {
    const shortcut = path.join(app.getPath('desktop'), 'DeepSeek Chat.lnk');
    shell.writeShortcutLink(shortcut, 'create', {
      target: process.execPath, cwd: path.dirname(process.execPath),
      description: 'DeepSeek Chat desktop', appUserModelId: APP_ID,
      icon: fs.existsSync(icon) ? icon : process.execPath, iconIndex: 0
    });
    const startMenu = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'DeepSeek Chat.lnk');
    shell.writeShortcutLink(startMenu, 'create', {
      target: process.execPath, cwd: path.dirname(process.execPath),
      description: 'DeepSeek Chat desktop', appUserModelId: APP_ID,
      icon: fs.existsSync(icon) ? icon : process.execPath, iconIndex: 0
    });
  } catch {}

  // Start DSH and capture auth URL from its stdout
  let url;
  const candidates = [
    'C:/kien/hehe/DeepSeek-App/server.log',
    'C:/kien/hehe/harness-after-apply.stdout.log',
    'C:/kien/hehe/harness-restart.stdout.log',
    path.join(os.tmpdir(), 'dsh-open.log')
  ];
  for (const file of candidates) {
    try {
      const matches = fs.readFileSync(file, 'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\?[A-Za-z0-9=_&%-]+/g) || [];
      for (const candidate of matches.reverse()) {
        if (await probe(candidate)) { url = candidate; break; }
      }
      if (url) break;
    } catch {}
  }
  if (!url) url = await startDSH();

  // Verify the URL is actually reachable
  if (!await probe(url)) throw new Error('DSH server started but sign-in link is not responding.');

  window = new BrowserWindow({
    title: 'DeepSeek Chat', width: 1250, height: 850, minWidth: 760, minHeight: 520,
    icon: fs.existsSync(icon) ? icon : undefined,
    backgroundColor: '#151515', autoHideMenuBar: true, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });

  window.setAppDetails({
    appId: APP_ID,
    appIconPath: fs.existsSync(icon) ? icon : process.execPath,
    appIconIndex: 0,
    relaunchCommand: '"' + process.execPath + '"',
    relaunchDisplayName: 'DeepSeek Chat'
  });

  window.on('page-title-updated', event => { event.preventDefault(); window.setTitle('DeepSeek Chat'); });

  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (new URL(target).origin !== new URL(url).origin) {
        event.preventDefault();
        if (/^https?:\/\//i.test(target)) shell.openExternal(target);
      }
    } catch {}
  });

  await window.loadURL(url);
  window.show();
}

app.on('window-all-closed', () => {
  if (dshProcess && !dshProcess.killed) dshProcess.kill();
  app.quit();
});
