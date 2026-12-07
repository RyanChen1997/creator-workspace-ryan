const line = document.querySelector('#status');
async function call(msg) {
  try {
    const r = await chrome.runtime.sendMessage(msg);
    if (line.textContent !== r.status) line.textContent = r.status;
    line.classList.toggle('connected', r.connected === true);
  } catch {
    line.classList.remove('connected');
    line.textContent = '连接失败，请重新打开扩展。';
  }
}
document.querySelector('#pair').onclick = () => {
  call({ type: 'pair' });
};
document.querySelector('#forget').onclick = () => call({ type: 'forget' });
call({ type: 'status' });
setInterval(() => call({ type: 'status' }), 1500);
