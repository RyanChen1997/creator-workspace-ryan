'use strict';
const { WebSocketServer, WebSocket } = require('ws');
const { randomUUID, createHmac, timingSafeEqual } = require('node:crypto');
const mac = (secret, s) => createHmac('sha256', secret).update(s).digest('hex');
const { servePair, extensionId } = require('./pair-page.cjs');
async function startBridge(
  secret,
  port = 47863,
  connectionChanged = () => {},
  requestPair = () => {},
  openManager = () => {},
) {
  let grant, expires = 0, managerOpened = false;
  const http = require('node:http').createServer(async (req, res) => {
    if (req.url !== '/extension-manager') return servePair(req, res);
    const host = `127.0.0.1:${req.socket.localPort}`;
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST' || req.headers.host !== host ||
        req.headers.origin !== `http://${host}` || !grant || Date.now() >= expires ||
        req.headers.authorization !== `Bearer ${grant}`) {
      res.writeHead(403).end();
      return;
    }
    if (managerOpened) return res.writeHead(409).end();
    managerOpened = true;
    try {
      await openManager();
      res.writeHead(204).end();
    } catch {
      res.writeHead(503).end();
    }
  });
  const server = new WebSocketServer({
    server: http,
    path: '/bilibili',
    maxPayload: 12 * 1024 * 1024,
    perMessageDeflate: false,
    verifyClient: ({ origin }) =>
      /^chrome-extension:\/\/[a-p]{32}$/.test(origin || ''),
  });
  await new Promise((res, rej) => {
    http.once('listening', res);
    server.once('error', rej);
    http.once('error', rej);
    http.listen(port, '127.0.0.1');
  });
  let peer,
    job,
    batchLoginHandoff = false,
    supported = new Set();
  function finish(err, data) {
    if (!job) return;
    const active = job;
    job = null;
    clearTimeout(active.timeout);
    if (err) active.reject(err);
    else active.resolve(data);
  }
  let lastPrompt = 0;
  server.on('connection', (s, req) => {
    let challenge;
    const timeout = setTimeout(() => s.terminate(), 5000);
    s.on('error', () => {});
    s.on('message', (raw) => {
      try {
        const m = JSON.parse(raw);
        if (s !== peer) {
          if (
            !challenge &&
            req.headers.origin === `chrome-extension://${extensionId}`
          ) {
            if (m.type === 'requestPair') {
              s.send('{"type":"requested"}');
              s.close();
              if (Date.now() - lastPrompt > 5000) {
                lastPrompt = Date.now();
                Promise.resolve(requestPair()).catch(console.error);
              }
              return;
            }
            if (m.type === 'redeem') {
              if (
                grant &&
                Date.now() < expires &&
                typeof m.token === 'string' &&
                m.token === grant
              ) {
                grant = null;
                s.send(JSON.stringify({ type: 'key', secret }));
              }
              s.close();
              return;
            }
          }
          if (
            !challenge &&
            m.type === 'hello' &&
            /^[a-f0-9-]{36}$/.test(m.nonce)
          ) {
            const nonce = randomUUID();
            challenge = m.nonce + ':' + nonce;
            s.send(
              JSON.stringify({
                type: 'challenge',
                nonce,
                proof: mac(secret, 'server:' + challenge),
              }),
            );
          } else if (
            !peer &&
            challenge &&
            m.type === 'auth' &&
            typeof m.proof === 'string' &&
            /^[a-f0-9]{64}$/.test(m.proof) &&
            timingSafeEqual(
              Buffer.from(m.proof, 'hex'),
              Buffer.from(mac(secret, 'client:' + challenge), 'hex'),
            )
          ) {
            peer = s;
            batchLoginHandoff = m.batchLoginHandoff === true;
            supported = new Set(
              Array.isArray(m.platforms) ? m.platforms : ['bilibili'],
            );
            clearTimeout(timeout);
            s.send('{"type":"paired"}');
            const version = typeof m.version === 'string' && /^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(m.version) ? m.version : null;
            connectionChanged(true, version);
          } else s.close();
          return;
        }
        if (m.type === 'heartbeat') return;
        if (!job || m.id !== job.id) return;
        if (
          m.type === 'detailProgress' &&
          job.continueDetails &&
          Number.isInteger(m.total) &&
          m.total >= 1 &&
          m.total <= 400 &&
          (job.total === undefined || m.total === job.total) &&
          Number.isInteger(m.attempted) &&
          m.attempted === job.attempted + 1 &&
          m.attempted <= m.total
        ) {
          // Real, strictly advancing work renews the idle deadline. Heartbeats cannot.
          job.total = m.total;
          job.attempted = m.attempted;
          job.timeout.refresh();
          return;
        }
        if (m.type === 'error')
          finish(
            Object.assign(
              Error(String(m.error || '扩展读取失败').slice(0, 240)),
              { needsLogin: m.needsLogin === true },
            ),
          );
        else if (m.type === 'result') finish(null, m.data);
      } catch {
        s.close();
      }
    });
    s.on('close', () => {
      clearTimeout(timeout);
      if (s === peer) {
        peer = null;
        connectionChanged(false);
        finish(Error('Chrome 扩展已断开，未保存本次采集。'));
      }
    });
  });
  return {
    port: server.address().port,
    pairingUrl() {
      grant = require('node:crypto').randomBytes(24).toString('hex');
      managerOpened = false;
      expires = Date.now() + 5 * 60000;
      return `http://127.0.0.1:${http.address().port}/pair#${grant}`;
    },
    request(platform = 'bilibili', batch = false) {
      if (peer?.readyState !== WebSocket.OPEN)
        throw Error(
          'Chrome 扩展未连接。请打开已配对的扩展，看到「已连接」后再同步。',
        );
      if (batch && !batchLoginHandoff)
        throw Error(
          '批量同步需要 0.5.0 或更新版本的 Chrome 扩展，请重新加载。',
        );
      if (!supported.has(platform))
        throw Error(
          '当前扩展不支持此平台，请在 chrome://extensions 重新加载项目内的最新版扩展。',
        );
      if (job) throw Error('正在同步，请稍候');
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        job = {
          id,
          continueDetails: ['douyin', 'xiaohongshu', 'x'].includes(platform),
          attempted: 0,
          resolve,
          reject,
          timeout: setTimeout(
            () => finish(Error('Chrome 读取超时，请检查登录状态。')),
            300000, // Includes bounded history pagination, login and optional detail reads.
          ),
        };
        peer.send(
          JSON.stringify({
            type: 'sync',
            id,
            platform,
            batch,
            ...(job.continueDetails ? { continueDetails: true } : {}),
          }),
        );
      });
    },
    close() {
      finish(Error('同步已取消'));
      for (const s of server.clients) s.terminate();
      return new Promise((resolve) => server.close(() => http.close(resolve)));
    },
  };
}
module.exports = { startBridge };
