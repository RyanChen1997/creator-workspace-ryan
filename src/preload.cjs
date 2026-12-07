'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  onRelease(callback) {
    const listener = (_e, status) => callback(status);
    ipcRenderer.on('cw:release', listener);
    return () => ipcRenderer.removeListener('cw:release', listener);
  },
  onSyncState(callback) {
    const listener = (_e, info) => callback(info);
    ipcRenderer.on('cw:sync-state', listener);
    return () => ipcRenderer.removeListener('cw:sync-state', listener);
  },
  onChromeConnection(callback) {
    const listener = (_event, connected) => callback(connected);
    ipcRenderer.on('cw:chrome-connection', listener);
    return () => ipcRenderer.removeListener('cw:chrome-connection', listener);
  },
  onFilesChanged(callback) {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('cw:files-changed', listener);
    return () => ipcRenderer.removeListener('cw:files-changed', listener);
  },
  ...Object.fromEntries(
    [
      'snapshot',
      'pairChrome',
      'manageChrome',
      'copyExtensionPath',
      'releaseStatus',
      'checkUpdate',
      'openRelease',
      'statistics',
      'chromeStatus',
      'syncPlatforms',
      'syncSetting',
      'syncFailureFolder',
      'choose',
      'create',
      'assets',
      'finalVideos',
      'readDoc',
      'saveDoc',
      'docImage',
      'documentLink',
      'localCover',
      'onlineCover',
      'platformPosts',
      'folder',
      'postLink',
    ].map((name) => [
      name,
      (...args) => ipcRenderer.invoke('cw:' + name, ...args),
    ]),
  ),
});
