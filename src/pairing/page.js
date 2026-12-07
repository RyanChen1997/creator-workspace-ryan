'use strict';
const token = location.hash.slice(1);
history.replaceState(null, '', '/pair');
const extensionId = document.currentScript.dataset.extension;
const deadline = Date.now() + 5 * 60000;
let timer, checking = false, stopped = false;
function show(state, heading, note) {
  document.querySelector('main').dataset.state = state;
  document.querySelector('#state-title').textContent = heading;
  document.querySelector('#state-note').textContent = note;
  document.querySelector('#install-guide').hidden = state !== 'missing';
}
let loadedDirectory = false;
async function showDirectory() {
  if (loadedDirectory) return;
  const field = document.querySelector('#extension-dir');
  try {
    const response = await fetch('/pair-directory', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 403) return expired();
    if (!response.ok) throw Error();
    const { directory } = await response.json();
    if (!directory) throw Error();
    field.textContent = directory;
    loadedDirectory = true;
    document.querySelector('#folder-tip').textContent = navigator.platform.startsWith('Mac')
      ? '在文件选择窗口按 ⌘⇧G，粘贴下方路径并回车，再点「选择」。'
      : '在文件选择窗口的地址栏粘贴下方路径，按回车，再点「选择文件夹」。';
  } catch { field.textContent = '目录暂时无法读取，请确认工作台仍在运行。'; }
}
function expired() {
  clearTimeout(timer);
  stopped = true;
  show('expired', '此配对链接已失效', '请回到工作台，在设置中重新点击「连接 Chrome 扩展」。');
}
async function pair() {
  if (checking || stopped) return;
  clearTimeout(timer);
  if (!/^[a-f0-9]{48}$/.test(token) || Date.now() >= deadline) return expired();
  checking = true;
  try {
    const r = await chrome.runtime.sendMessage(extensionId, { type: 'redeem', token });
    if (stopped) return;
    if (r?.connected)
      show('paired', '扩展已连接', '已使用原有配对连接工作台，可以关闭此页。');
    else if (r?.ok)
      show('paired', '已配对，正在连接工作台', '可以关闭此页。扩展显示绿点时即可同步。');
    else if (r?.confirm)
      show('confirm', '已检测到扩展，等待确认', '请在刚打开的扩展页点击「配对」。连接结果会显示在扩展和工作台中。');
    else expired();
  } catch {
    if (stopped) return;
    show('missing', '未检测到工作台扩展', '请在平时登录创作者后台的 Chrome 用户配置中，按以下步骤安装或启用扩展。');
    await showDirectory();
    if (!stopped) timer = setTimeout(pair, 1500);
  } finally {
    checking = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && document.querySelector('main').dataset.state === 'missing') pair();
});
pair();
