'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { manifest, safe } = require('./workspace.cjs');
const types = new Map([
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.mov', 'video/quicktime'],
]);
const prefix = 'cw-video://local/';

// The renderer receives opaque URLs, never an arbitrary local-file reader.
function finalVideos(current) {
  const grants = new Map();
  function list(key) {
    const ws = current();
    if (!ws) throw Error('请先打开工作区');
    manifest(ws, key);
    const base = path.join('作品', key, '成片'),
      dir = safe(ws.root, base);
    grants.clear();
    if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(
        (e) =>
          e.isFile() &&
          !e.name.startsWith('.') &&
          types.has(path.extname(e.name).toLowerCase()),
      )
      .map((e) => e.name)
      .sort(
        (a, b) =>
          Number(b === '正片.mp4') - Number(a === '正片.mp4') ||
          a.localeCompare(b, 'zh-CN', { numeric: true }),
      )
      .map((name) => {
        const url = prefix + randomUUID();
        grants.set(url, {
          ws,
          rel: path.join(base, name),
          type: types.get(path.extname(name).toLowerCase()),
        });
        return { name, url };
      });
  }
  async function serve(request) {
    const grant = grants.get(request.url);
    if (!grant || grant.ws !== current())
      return new Response(null, { status: 404 });
    if (!['HEAD', 'GET'].includes(request.method))
      return new Response(null, { status: 405 });
    let file;
    try {
      file = await fs.promises.open(
        safe(grant.ws.root, grant.rel),
        fs.constants.O_RDONLY |
          (fs.constants.O_NOFOLLOW ?? 0) |
          fs.constants.O_NONBLOCK,
      );
      const stat = await file.stat();
      if (!stat.isFile()) return new Response(null, { status: 404 });
      const { size } = stat;
      const raw = request.headers.get('Range');
      const headers = {
        'Content-Type': grant.type,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      };
      let start = 0,
        end = size - 1;
      if (raw) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(raw);
        if (m && (m[1] || m[2])) {
          start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
          end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
        } else start = size;
        if (!Number.isSafeInteger(start) || start > end || start >= size)
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${size}` },
          });
        headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      }
      headers['Content-Length'] = String(end - start + 1);
      const opts = { status: raw ? 206 : 200, headers };
      if (request.method === 'HEAD' || !size) return new Response(null, opts);
      const stream = file.createReadStream({
        start,
        end,
        signal: request.signal,
      });
      file = null; // stream owns and closes its descriptor
      return new Response(Readable.toWeb(stream), opts);
    } catch {
      return new Response(null, { status: 404 });
    } finally {
      if (file) await file.close();
    }
  }
  return { list, serve };
}
module.exports = { finalVideos };
