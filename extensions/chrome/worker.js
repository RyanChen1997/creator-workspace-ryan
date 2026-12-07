import { collectRecentBili as collect } from './bilibili.mjs';
import { collectFromCreator, landing, showLogin } from './creator-tab.mjs';
const address = 'ws://127.0.0.1:47863/bilibili',
  enc = new TextEncoder();
let socket,
  ready = false,
  retryTimer,
  fastAttempts = 0,
  status = '未连接',
  epoch = 0;
async function proof(secret, text) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return Array.from(
    new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('');
}
async function connect() {
  const generation = epoch,
    { secret } = await chrome.storage.local.get('secret');
  if (!secret || generation !== epoch) return;
  // Alarms can disappear on browser restart or extension reload even though the
  // pairing key survives. Repair on worker wake; don't postpone an existing alarm.
  const alarm = await chrome.alarms.get('connect');
  if (alarm?.periodInMinutes !== 0.5 && generation === epoch)
    await chrome.alarms.create('connect', { periodInMinutes: 0.5 });
  if (socket || generation !== epoch) return;
  clearTimeout(retryTimer);
  const s = (socket = new WebSocket(address)),
    nonce = crypto.randomUUID();
  const handshakeTimeout = setTimeout(() => s.close(), 5000);
  let busy = false,
    verified = false,
    heartbeat;
  const send = (o) =>
    s.readyState === WebSocket.OPEN && s.send(JSON.stringify(o));
  status = '正在连接工作台';
  s.onopen = () => send({ type: 'hello', nonce });
  s.onmessage = async (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (socket !== s) return;
      if (msg.type === 'challenge' && !ready) {
        const key = nonce + ':' + msg.nonce;
        if ((await proof(secret, 'server:' + key)) !== msg.proof) {
          status = '配对码不匹配，请重新配对';
          s.close();
          return;
        }
        verified = true;
        send({
          type: 'auth',
          version: chrome.runtime.getManifest().version,
          proof: await proof(secret, 'client:' + key),
          platforms: ['bilibili', ...Object.keys(landing)],
          batchLoginHandoff: true,
        });
      } else if (msg.type === 'paired' && verified && !ready) {
        clearTimeout(handshakeTimeout);
        ready = true;
        fastAttempts = 0;
        status = '已连接，等待工作台发起同步';
        heartbeat = setInterval(() => send({ type: 'heartbeat' }), 20000);
      } else if (ready && msg.type === 'sync' && !busy) {
        busy = true;
        try {
          const platform = msg.platform ?? 'bilibili';
          const data =
            platform === 'bilibili'
              ? await collect().catch(async (err) => {
                  if (err.code === -101 || err.code === 401) {
                    await showLogin('bilibili');
                    throw Error(
                      '需要登录 B 站，已打开创作中心。登录后请再次同步。',
                    );
                  }
                  throw err;
                })
              : await collectFromCreator(
                  platform,
                  msg.batch === true,
                  msg.continueDetails === true &&
                    ['xiaohongshu', 'douyin', 'x'].includes(platform)
                    ? (attempted, total) => {
                        if (socket !== s || s.readyState !== WebSocket.OPEN)
                          throw Error('工作台已断开，停止读取后续详情。');
                        send({
                          type: 'detailProgress',
                          id: msg.id,
                          attempted,
                          total,
                        });
                      }
                    : undefined,
                );
          send({ type: 'result', id: msg.id, data });
        } catch (err) {
          send({
            type: 'error',
            id: msg.id,
            needsLogin: err.needsLogin === true,
            error: String(err.message).slice(0, 240),
          });
        } finally {
          busy = false;
        }
      }
    } catch {
      s.close();
    }
  };
  s.onerror = () => {};
  s.onclose = () => {
    clearTimeout(handshakeTimeout);
    clearInterval(heartbeat);
    if (socket === s) {
      socket = undefined;
      ready = false;
      if (!status.includes('不匹配')) {
        status = '未连接：等待工作台启动，将自动重试';
        // A desktop restart often takes longer than the first retry. Bound this
        // burst; the alarm wakes a suspended worker during longer outages.
        if (fastAttempts < 3)
          retryTimer = setTimeout(connect, 1500 * 2 ** fastAttempts++);
      }
    }
  };
}
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'connect') connect();
});
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
function pairExchange(message) {
  return new Promise((resolve, reject) => {
    const s = new WebSocket(address),
      timer = setTimeout(() => s.close(), 5000);
    s.onopen = () => s.send(JSON.stringify(message));
    s.onmessage = (e) => {
      try {
        resolve(JSON.parse(e.data));
      } catch {
        reject(Error('配对响应无效'));
      }
      s.close();
    };
    s.onerror = () => {};
    s.onclose = () => {
      clearTimeout(timer);
      reject(Error('请启动工作台并检查扩展版本，然后重试。'));
    };
  });
}
async function redeem(token) {
  const r = await pairExchange({ type: 'redeem', token });
  if (r.type !== 'key' || !/^[a-f0-9]{48}$/.test(r.secret))
    throw Error('配对请求已过期，请重试。');
  epoch++;
  socket?.close();
  socket = undefined;
  ready = false;
  await chrome.storage.local.set({ secret: r.secret });
  await connect();
}
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (
    sender.url?.split('#', 1)[0] !== 'http://127.0.0.1:47863/pair' ||
    sender.frameId !== 0 ||
    msg.type !== 'redeem' ||
    !/^[a-f0-9]{48}$/.test(msg.token)
  )
    return;
  (async () => {
    // A localhost page alone must never be able to silently replace the paired desktop.
    const { allowUntil } = await chrome.storage.session.get('allowUntil');
    if (allowUntil > Date.now()) {
      await chrome.storage.session.remove('allowUntil');
      await redeem(msg.token);
      reply({ ok: true });
      return;
    }
    const { secret } = await chrome.storage.local.get('secret');
    if (secret) {
      await connect();
      // Reuse the existing secret only after the desktop's challenge was verified.
      for (let i = 0; !ready && socket && i < 25; i++)
        await new Promise((resolve) => setTimeout(resolve, 100));
      if (ready) {
        reply({ connected: true });
        return;
      }
    }
    await chrome.storage.session.set({
      pendingGrant: { token: msg.token, until: Date.now() + 60000 },
    });
    await chrome.tabs.create({
      url: chrome.runtime.getURL('pair.html'),
      active: true,
    });
    reply({ confirm: true });
  })().catch(() => reply({ ok: false }));
  return true;
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('pair.html')) return;
  (async () => {
    if (msg.type === 'pair') {
      const { pendingGrant } = await chrome.storage.session.get('pendingGrant');
      await chrome.storage.session.remove('pendingGrant');
      if (pendingGrant?.until > Date.now()) {
        await redeem(pendingGrant.token);
      } else if (!ready) {
        await chrome.storage.session.set({ allowUntil: Date.now() + 60000 });
        await pairExchange({ type: 'requestPair' });
        status = '请在桌面工作台确认配对。';
      }
    } else if (msg.type === 'forget') {
      epoch++;
      clearTimeout(retryTimer);
      const s = socket;
      socket = undefined;
      ready = false;
      s?.close();
      await chrome.storage.session.remove(['allowUntil', 'pendingGrant']);
      await chrome.storage.local.remove('secret');
      await chrome.alarms.clear('connect');
      status = '未配对';
    } else if (msg.type === 'status') await connect();
    reply({ status, connected: ready });
  })().catch((e) => {
    status = e.message;
    reply({ status, connected: ready });
  });
  return true;
});
connect();
