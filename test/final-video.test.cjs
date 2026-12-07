'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { finalVideos } = require('../src/final-video.cjs');
test('local player grants stream only the selected workspace movies and support seeking', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-movie-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let ws = { root };
  const source = finalVideos(() => ws),
    dir = path.join(root, '作品', '中文 #1', '成片');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '../作品.yaml'), '名称: 烟测');
  assert.deepEqual(source.list('中文 #1'), []);
  assert.throws(() => source.list('../'));
  for (const name of ['a.mov', '正片.mp4', '字幕.srt', '.hidden.mp4'])
    fs.writeFileSync(path.join(dir, name), '0123456789');
  fs.symlinkSync(path.join(dir, '字幕.srt'), path.join(dir, 'link.mp4'));
  const files = source.list('中文 #1');
  assert.deepEqual(
    files.map((f) => f.name),
    ['正片.mp4', 'a.mov'],
  );
  const url = files[0].url;
  const read = (range, method = 'GET') =>
    source.serve(new Request(url, { method, headers: range ? { range } : {} }));
  assert.equal(await (await read()).text(), '0123456789');
  const part = await read('bytes=2-5');
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-5/10');
  assert.equal(await part.text(), '2345');
  assert.equal(await (await read('bytes=-3')).text(), '789');
  assert.equal((await read('bytes=10-')).status, 416);
  assert.equal((await read(null, 'HEAD')).headers.get('Content-Length'), '10');
  fs.unlinkSync(path.join(dir, '正片.mp4'));
  fs.symlinkSync(path.join(dir, '字幕.srt'), path.join(dir, '正片.mp4'));
  assert.equal((await read()).status, 404);
  ws = null;
  assert.equal((await source.serve(new Request(files[1].url))).status, 404);
});
