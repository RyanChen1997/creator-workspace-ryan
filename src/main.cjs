'use strict';
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  session,
  Menu,
  clipboard,
  net,
  powerMonitor,
  protocol,
} = require('electron');
const path = require('node:path'),
  fs = require('node:fs'),
  { pathToFileURL } = require('node:url');
const workspace = require('./workspace.cjs');
const { watchWorks } = require('./workspace-watch.cjs');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cw-video',
    privileges: { standard: true, secure: true, stream: true },
  },
]);
const videos = require('./final-video.cjs').finalVideos(() => ws);
const entry = path.join(__dirname, 'renderer', 'index.html');
let stopWatching;
function restartWatch() {
  stopWatching?.().catch(console.error);
  stopWatching = undefined;
  if (!ws || !win || win.isDestroyed()) return;
  const current = ws;
  const notify = (message) => {
    if (ws === current && win && !win.isDestroyed())
      win.webContents.send('cw:files-changed', message);
  };
  stopWatching = watchWorks(
    ws.root,
    () => notify(null),
    (err) => {
      console.warn('Workspace watch:', err.message);
      notify('工作区文件监听异常，仍可手动刷新。');
    },
  );
}
let win,
  ws,
  choosing = false;
function saved() {
  return path.join(app.getPath('userData'), 'last-workspace.json');
}
function activate(next) {
  ws?.db.close();
  ws = next;
  schedule.select(ws);
  schedule.tick();
  restartWatch();
  fs.writeFileSync(saved(), JSON.stringify(ws.root));
}
function register(name, fn) {
  ipcMain.handle('cw:' + name, (e, ...args) => {
    if (
      !win ||
      e.sender !== win.webContents ||
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== pathToFileURL(entry).href
    )
      throw Error('无效工作台窗口');
    return fn(...args);
  });
}
function snapshot() {
  return ws ? { ...workspace.scan(ws, { autoLink: true }), schedule: schedule.status() } : null;
}
register('snapshot', snapshot);
register('choose', async (mode) => {
  if (choosing) return null;
  if (!['open', 'init'].includes(mode)) throw Error('选择模式无效');
  choosing = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: mode === 'init' ? '初始化：选择一个空文件夹' : '打开已有工作区',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled) return null;
    const next = (mode === 'init' ? workspace.init : workspace.open)(
      filePaths[0],
    );
    activate(next);
    return snapshot();
  } finally {
    choosing = false;
  }
});
const { startBridge } = require('./chrome-bridge.cjs');
const { persistPlatform } = require('./bili-sync.cjs');
const secretPath = () => path.join(app.getPath('userData'), 'chrome-pair.key');
let bridgePromise,
  scheduleTimer,
  chromeConnected = false,
  peerVersion = null;
const { bundle, manifest: { version: expectedVersion } } = require('./extension-bundle.cjs');
const { updateChecker, releaseUrl, prepareExtension } = require('./release.cjs');
const userData = app.getPath('userData');
const fetcher = (...args) => net.fetch(...args);
const updates = updateChecker({ version: app.getVersion(), file: path.join(userData, 'release-check.json'), fetcher });
const stats = require('./telemetry.cjs').telemetry({ file: path.join(userData, 'usage-statistics.json'), version: app.getVersion(), os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : process.platform, token: require('../package.json').posthogProjectToken || process.env.CW_POSTHOG_PROJECT_TOKEN, fetcher });
let extensionError = '', maintenanceTimer, updateTimer;
function prepareChrome() {
  if (schedule.busy) throw Error('请等待本轮同步完成');
  try { const dir = prepareExtension(bundle, userData); extensionError = ''; return dir; }
  catch (e) { extensionError = '扩展文件未准备好，请点击复制扩展目录重试。'; throw e; }
}
register('copyExtensionPath', () => { clipboard.writeText(prepareChrome()); return true; });
const releaseStatus = () => ({ ...updates.status(), stats: stats.status(), extensionError });
register('releaseStatus', releaseStatus);
register('checkUpdate', async () => { await updates.check(true); return releaseStatus(); });
register('openRelease', () => shell.openExternal(releaseUrl));
register('statistics', (on) => { if (typeof on !== 'boolean') throw Error('设置无效'); return stats.consent(on); });
function noticeUpdate() {
  if (win && !win.isDestroyed()) win.webContents.send('cw:release', releaseStatus());
}
const { SyncQueue, scheduleStore } = require('./schedule.cjs');
const schedule = new SyncQueue({
  store: scheduleStore(userData),
  telemetry: stats,
  connected: () => chromeConnected,
  collect: async (target, platform, batch) => {
    let stage = 'collect';
    try {
      const data = await (await bridge()).request(platform, batch);
      stage = 'validate';
      if (
        data?.coverage?.days !== 60 ||
        !Object.hasOwn(data.coverage, 'latest') ||
        !data.detailPass
      )
        throw Error(
          '本轮未取得近 60 天列表及详情覆盖结果。请在 Chrome 重新加载 0.7.1 或更新版本的扩展，再次同步。',
        );
      if (ws !== target) throw Error('工作区已切换，本轮停止');
      stage = 'persist';
      return await persistPlatform(target, platform, data, () => ws === target);
    } catch (e) {
      e.stage = stage;
      throw e;
    }
  },
  notify: (info, completed) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('cw:sync-state', info);
      if (completed) win.webContents.send('cw:files-changed', null);
    }
  },
});
register('syncSetting', (id, value) => schedule.configure(id, value));
register('syncPlatforms', (id = null) => schedule.run(id));
register('syncFailureFolder', async () => {
  const folder = schedule.store.failures.folder(active().root);
  if (!fs.existsSync(folder)) return false;
  const err = await shell.openPath(folder);
  if (err) throw Error('无法打开失败日志目录');
  return true;
});
const chromeStatus = () => ({ connected: chromeConnected, version: peerVersion, expectedVersion });
register('chromeStatus', chromeStatus);
function setChromeConnected(connected, version = null) {
  chromeConnected = connected;
  peerVersion = version;
  if (connected) { try { stats.connected(version); } catch { /* optional */ } }
  if (win && !win.isDestroyed())
    win.webContents.send('cw:chrome-connection', chromeStatus());
  schedule.tick();
}
function pairingKey() {
  try {
    const savedKey = fs.readFileSync(secretPath(), 'utf8').trim();
    if (!/^[a-f0-9]{48}$/.test(savedKey))
      throw Error('本机配对配置损坏，请检查 chrome-pair.key');
    return savedKey;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    const key = require('node:crypto').randomBytes(24).toString('hex');
    fs.writeFileSync(secretPath(), key, { flag: 'wx', mode: 0o600 });
    return key;
  }
}
function bridge() {
  return (bridgePromise ??= startBridge(
    pairingKey(),
    47863,
    setChromeConnected,
    async () => {
      if (!win || win.isDestroyed() || promptOpen) return;
      promptOpen = true;
      try {
        win.show();
        const choice = await dialog.showMessageBox(win, {
          type: 'question',
          message: '允许 Chrome 扩展配对此工作台？',
          detail:
            '仅在你刚点击扩展的「配对」时允许。随后将在 Chrome 中完成连接，无需复制配对码。',
          buttons: ['允许配对', '取消'],
          defaultId: 1,
          cancelId: 1,
        });
        if (choice.response === 0) await openPairPage();
      } finally {
        promptOpen = false;
      }
    },
    () => openExtensionManager(),
  ).catch((e) => {
    bridgePromise = null;
    throw Error(
      e.code === 'EADDRINUSE'
        ? '本机同步端口已占用，请关闭其他工作台实例。'
        : e.message,
    );
  }));
}
let promptOpen = false;
async function openInChrome(url) {
  if (process.platform === 'darwin') {
    await new Promise((resolve, reject) =>
      require('node:child_process').execFile(
        '/usr/bin/open',
        ['-a', 'Google Chrome', url],
        (e) =>
          e
            ? reject(
                Error('未能打开 Google Chrome，请先安装 Chrome 和工作台扩展。'),
              )
            : resolve(),
      ),
    );
  } else if (process.platform === 'win32') {
    const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map(base => path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(p => fs.existsSync(p));
    if (!exe) throw Error('未找到 Google Chrome，请安装 Chrome 后重试。');
    await new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn(exe, [url], { detached: true, stdio: 'ignore' });
      child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(); });
    });
  } else await shell.openExternal(url);
}
async function openExtensionManager() {
  // An http page cannot navigate to chrome://. Route only this fixed URL
  // through the already-running browser, never a URL supplied by the page.
  const url = 'chrome://extensions/';
  if (process.platform !== 'darwin') return openInChrome(url);
  const { promisify } = require('node:util');
  await promisify(require('node:child_process').execFile)(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [url],
    { timeout: 5000 },
  );
}
async function openPairPage() {
  prepareChrome();
  await openInChrome((await bridge()).pairingUrl());
}
register('pairChrome', openPairPage);
register('manageChrome', openExtensionManager);
function active() {
  if (!ws) throw Error('请先打开工作区');
  return ws;
}
register('create', (title, date) => workspace.create(active(), title, date));
register('platformPosts', (id, page) =>
  require('./store.cjs').platformPosts(active().db, id, page),
);
register('finalVideos', (key) => videos.list(key));
register('assets', (key, tab) => workspace.assets(active(), key, tab));
const { readDoc, saveDoc, docImage } = require('./documents.cjs');
register('readDoc', (key, type) => readDoc(active(), key, type));
register('saveDoc', (key, type, base, title, body) =>
  saveDoc(active(), key, type, base, title, body),
);
register('docImage', (key, type, reference) =>
  docImage(active(), key, type, reference),
);
register('documentLink', async (value) => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error('仅支持 HTTPS 链接');
  await shell.openExternal(url.href);
});
register('localCover', (key, file) =>
  workspace.localCover(active(), key, file),
);
register('onlineCover', (p, id) => workspace.onlineCover(active(), p, id));
register('folder', async (key, kind) => {
  const w = active();
  workspace.manifest(w, key);
  if (!['', '素材', '成片'].includes(kind)) throw Error('文件夹类型无效');
  const dir = workspace.safe(w.root, path.join('作品', key, kind));
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw Error('该文件夹不存在');
  const error = await shell.openPath(dir);
  if (error) throw Error(error);
});
register('postLink', async (p, id) => {
  const { record, platforms } = require('./store.cjs');
  if (!platforms.some((x) => x.id === p) || typeof id !== 'string')
    throw Error('无效投稿');
  const url = new URL(record(active().db, p, id)?.url);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error('仅支持 HTTPS 投稿链接');
  await shell.openExternal(url.href);
});
function window() {
  win = new BrowserWindow({
    title: '创作工作台',
    width: 1380,
    height: 900,
    minWidth: 680,
    minHeight: 520,
    backgroundColor: '#f4f7fb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: '文稿尚未保存，要放弃修改并离开吗？',
      buttons: ['继续编辑', '放弃修改'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) e.preventDefault();
  });
  win.on('closed', () => {
    win = null;
    restartWatch();
  });
  restartWatch();
  try { stats.opened(chromeConnected, peerVersion); } catch { /* optional */ }
  win.loadFile(entry);
}
// On macOS closing the last window leaves the bridge running. A second `npm start`
// should reopen that instance, not create a disconnected window on the same port.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
function showWorkbench() {
  if (!win) window();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
app.on('second-instance', () => {
  if (app.isReady()) showWorkbench();
});
app.whenReady().then(() => {
  if (!primary) return;
  protocol.handle('cw-video', videos.serve);
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) =>
    cb(false),
  );
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  );
  try {
    ws = workspace.open(JSON.parse(fs.readFileSync(saved(), 'utf8')));
  } catch {
    /* Removed or incompatible previous folder: let the user choose again. */
  }
  schedule.select(ws);
  scheduleTimer = setInterval(() => schedule.tick(), 15000);
  scheduleTimer.unref();
  powerMonitor.on('resume', () => schedule.tick());
  const managed = path.join(userData, 'browser-extensions');
  if (fs.existsSync(managed)) { try { prepareChrome(); } catch { /* surfaced in settings */ } }
  bridge().catch((e) => console.warn(e.message));
  window();
  if (app.isPackaged) {
    const check = () => updates.check().then(noticeUpdate).catch(() => {});
    check(); updateTimer = setInterval(check, 3600000).unref();
  }
  maintenanceTimer = setInterval(() => stats.flush().catch(() => {}), 15000).unref();
  if (stats.status().configured && !stats.status().decided) {
    const firstWindow = win;
    dialog.showMessageBox(firstWindow, { type: 'question', message: '允许发送使用统计？', detail: '向美国区 PostHog 发送随机安装 ID、系统与版本、打开工作台、扩展连接结果，以及每日首轮批量同步的平台和结果。不发送作品、账号或本地路径。可在设置中关闭。', buttons: ['不参加', '允许统计'], defaultId: 0, cancelId: 0 }).then(({ response }) => {
      if (stats.status().decided) return;
      stats.consent(response === 1);
      if (response === 1 && win === firstWindow) stats.opened(chromeConnected, peerVersion);
      noticeUpdate();
    }).catch(() => {});
  }
  app.on('activate', showWorkbench);
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('will-quit', () => {
  clearInterval(maintenanceTimer);
  clearInterval(updateTimer);
  clearInterval(scheduleTimer);
  schedule.select(null);
  bridgePromise?.then((b) => b.close()).catch(() => {});
  ws?.db.close();
  ws = null;
});
