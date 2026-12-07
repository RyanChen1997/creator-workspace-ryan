'use strict';
const path = require('node:path');
const chokidar = require('chokidar');

// Observe only files the workspace actually displays. In particular, do not
// traverse 素材/ or 成片/: copying a large video is not a UI change.
function relevant(relative) {
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some((p) => p.startsWith('.'))) return false;
  const [, section, file] = parts;
  if (parts.length === 1) return true;
  if (parts.length === 2)
    return ['作品.yaml', '口播脚本.md', '平台文案', '文章', '封面'].includes(
      section,
    );
  if (parts.length !== 3) return false;
  return (
    (section === '平台文案' && /\.md$/i.test(file)) ||
    (section === '文章' && file === '公众号正文.md') ||
    (section === '封面' && /\.(?:png|jpe?g|webp)$/i.test(file))
  );
}
function watchWorks(root, changed, onError) {
  const dir = path.join(root, '作品');
  let stopped = false,
    timer;
  const schedule = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!stopped) changed();
    }, 350);
  };
  const watcher = chokidar.watch(dir, {
    ignoreInitial: true,
    followSymlinks: false,
    depth: 3,
    ignored: (candidate) => !relevant(path.relative(dir, candidate)),
    atomic: true,
    awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
  });
  // Reconcile once after installing the initial directory watches to close the
  // gap between the initial snapshot and completion of the first filesystem scan.
  watcher
    .on('ready', schedule)
    .on('all', schedule)
    .on('error', (err) => {
      if (!stopped) onError(err);
    });
  return () => {
    stopped = true;
    clearTimeout(timer);
    return watcher.close();
  };
}
module.exports = { watchWorks };
