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
    show('missing', '未检测到工作台扩展', '请在当前 Chrome 用户配置中安装或启用扩展。');
    timer = setTimeout(pair, 1500);
  } finally {
    checking = false;
  }
}
document.querySelector('#manager').onclick = async (e) => {
  e.currentTarget.disabled = true;
  try {
    const res = await fetch('/extension-manager', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 403) return expired();
    if (!res.ok) throw Error();
  } catch {
    document.querySelector('#manager-note').textContent = '请在新标签页地址栏输入 chrome://extensions/，保留本页。';
  }
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && document.querySelector('main').dataset.state === 'missing') pair();
});
pair();
