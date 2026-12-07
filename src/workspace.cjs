'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  YAML = require('yaml');
const { database, overview, platforms, record } = require('./store.cjs');
const { planLinks, appendLinks } = require('./post-links.cjs');
const marker = '.workbench/workspace.json',
  dbFile = '.workbench/platform.sqlite';
const known = new Set(platforms.map((p) => p.id));
function safe(root, rel) {
  const abs = path.resolve(root, rel),
    sub = path.relative(root, abs);
  if (
    path.isAbsolute(rel) ||
    sub.startsWith('..' + path.sep) ||
    sub === '..' ||
    path.isAbsolute(sub)
  )
    throw Error('路径超出工作区');
  let at = root;
  for (const part of sub.split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('不读取符号链接：' + rel);
  }
  return abs;
}
function text(root, rel, optional = false) {
  const file = safe(root, rel),
    s = fs.statSync(file, { throwIfNoEntry: false });
  if (!s && optional) return '';
  if (!s?.isFile() || s.size > 2 * 1024 * 1024)
    throw Error('文件不存在或超过 2 MiB：' + rel);
  return fs.readFileSync(file, 'utf8');
}
function init(root) {
  root = fs.realpathSync(root);
  if (fs.readdirSync(root).length)
    throw Error(
      '请选择空文件夹；已有工作区请使用「打开工作区」。不会覆盖原有文件。',
    );
  const internal = path.join(root, '.workbench');
  fs.mkdirSync(internal);
  fs.mkdirSync(path.join(internal, 'covers'));
  fs.mkdirSync(path.join(root, '作品'));
  fs.copyFileSync(
    path.join(__dirname, '../resources/workspace-guide.md'),
    path.join(root, 'AGENTS.md'),
    fs.constants.COPYFILE_EXCL,
  );
  database(path.join(root, dbFile), true).close();
  fs.writeFileSync(
    path.join(root, marker),
    JSON.stringify({ format: 'creator-workspace-ryan', version: 1 }, null, 2) +
      '\n',
    { flag: 'wx' },
  );
  return open(root);
}
function open(folder) {
  const root = fs.realpathSync(folder);
  if (!fs.existsSync(safe(root, marker)))
    throw Error('这不是已初始化的工作区。');
  const m = JSON.parse(text(root, marker));
  if (m.format !== 'creator-workspace-ryan' || m.version !== 1)
    throw Error('工作区格式不兼容');
  if (!fs.statSync(safe(root, '作品')).isDirectory())
    throw Error('缺少作品目录');
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    safe(root, dbFile + suffix);
  return { root, db: database(path.join(root, dbFile)) };
}
function validDate(d) {
  return (
    typeof d === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    !Number.isNaN(Date.parse(d)) &&
    new Date(d + 'T00:00:00Z').toISOString().startsWith(d + 'T')
  );
}
function create(ws, title, date) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim().length > 100 ||
    /[<>:"/\\|?*\x00-\x1f]/.test(title) ||
    /[. ]$/.test(title) ||
    /^(\.|\.\.|con|prn|aux|nul|lpt\d|com\d)(\.|$)/i.test(title.trim())
  )
    throw Error('请输入可用作文件夹名的作品名称（不超过 100 字）');
  if (!validDate(date)) throw Error('请输入有效的选题创建日期');
  title = title.trim();
  const dir = safe(ws.root, path.join('作品', title));
  if (fs.existsSync(dir)) throw Error('同名作品目录已存在');
  fs.mkdirSync(dir);
  for (const name of ['素材', '成片', '封面', '平台文案', '文章'])
    fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, '口播脚本.md'), '');
  fs.writeFileSync(
    path.join(dir, '作品.yaml'),
    YAML.stringify({ 名称: title, 创建日期: date, 平台投稿: [] }),
  );
  return title;
}
function manifest(ws, key, originals) {
  if (
    typeof key !== 'string' ||
    key !== path.basename(key) ||
    ['.', '..', ''].includes(key)
  )
    throw Error('作品目录无效');
  const rel = path.join('作品', key);
  const raw = text(ws.root, path.join(rel, '作品.yaml'));
  const m = YAML.parse(raw, { maxAliasCount: 0 });
  originals?.set(key, raw);
  if (!m || typeof m.名称 !== 'string' || !m.名称.trim())
    throw Error('作品.yaml 缺少名称');
  const refs = m.平台投稿 ?? [];
  if (!Array.isArray(refs)) throw Error('平台投稿应为列表');
  for (const r of refs)
    if (
      !r ||
      !known.has(r.平台) ||
      !['string', 'number'].includes(typeof r.投稿ID) ||
      !String(r.投稿ID).trim()
    )
      throw Error('平台投稿标识无效');
  const unpublished = m.确认未发布 ?? [];
  if (!Array.isArray(unpublished) || unpublished.some((p) => !known.has(p)))
    throw Error('确认未发布应为平台标识列表');
  return {
    key,
    title: m.名称,
    date: validDate(m.创建日期) ? m.创建日期 : null,
    refs,
    unpublished,
  };
}
function scan(ws, { autoLink = false } = {}) {
  const originals = autoLink ? new Map() : null;
  const works = [],
    warnings = [],
    owners = new Map();
  for (const ent of fs.readdirSync(safe(ws.root, '作品'), {
    withFileTypes: true,
  })) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    try {
      const w = manifest(ws, ent.name, originals);
      works.push(w);
      for (const r of w.refs) {
        const k = JSON.stringify([r.平台, String(r.投稿ID)]);
        if (!owners.has(k)) owners.set(k, new Set());
        owners.get(k).add(w.key);
      }
    } catch (e) {
      warnings.push(ent.name + '：' + e.message);
    }
  }
  if (autoLink) {
    const additions = planLinks(ws, works, platforms, owners,
      (w, p) => readCopy(ws, w.key, p), warnings);
    for (const [w, refs] of additions) {
      try {
        appendLinks(safe(ws.root, path.join('作品', w.key, '作品.yaml')), originals.get(w.key), refs);
        w.refs.push(...refs);
      } catch (err) {
        warnings.push(`${w.key}：自动关联未写入，${err.message}`);
      }
    }
  }
  const conflict = new Set(
    [...owners].filter(([, v]) => v.size > 1).map(([k]) => k),
  );
  for (const k of conflict)
    warnings.push('投稿关联冲突：' + k + '。请核对作品.yaml。');
  for (const w of works) {
    w.channels = platforms.map((p) => {
      const refs = w.refs.filter((r) => r.平台 === p.id);
      const posts = refs
        .filter((r) => !conflict.has(JSON.stringify([p.id, String(r.投稿ID)])))
        .map((r) => record(ws.db, p.id, String(r.投稿ID)))
        .filter(Boolean);
      return {
        id: p.id,
        posts,
        status: posts.length
          ? '已发布'
          : !refs.length && w.unpublished.includes(p.id)
            ? '未发布'
            : '待确认',
      };
    });
    w.status = w.channels.some((c) => c.status === '已发布')
      ? '已发布'
      : w.channels.every((c) => c.status === '未发布')
        ? '未发布'
        : '待确认';
    delete w.refs;
    delete w.unpublished;
  }
  works.sort(
    (a, b) =>
      (b.date || '').localeCompare(a.date || '') ||
      a.title.localeCompare(b.title, 'zh'),
  );
  return {
    name: path.basename(ws.root),
    root: ws.root,
    works,
    warnings,
    overview: overview(ws.db),
  };
}
const imageTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
function image(root, rel) {
  const s = fs.statSync(safe(root, rel), { throwIfNoEntry: false });
  const type = imageTypes[path.extname(rel).toLowerCase()];
  return s?.isFile() && s.size <= 8 * 1024 * 1024 && type
    ? 'data:' +
        type +
        ';base64,' +
        fs.readFileSync(safe(root, rel)).toString('base64')
    : null;
}
function readCopy(ws, key, p) {
  const raw = text(ws.root, path.join('作品', key, '平台文案', p.file + '.md'), true);
  if (!raw) return null;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  const meta = match ? YAML.parse(match[1], { maxAliasCount: 0 }) : {};
  return {
    id: p.id,
    title: String(meta?.标题 || ''),
    tags: (Array.isArray(meta?.标签) ? meta.标签 : []).map(String),
    body: raw.slice(match?.[0].length || 0).trim(),
  };
}
function assets(ws, key, tab) {
  manifest(ws, key);
  const base = path.join('作品', key),
    read = (rel) => text(ws.root, path.join(base, rel), true);
  if (tab === 'script') return read('口播脚本.md');
  if (tab === 'article') return read('文章/公众号正文.md');
  if (tab === 'copy')
    return platforms.map((p) => readCopy(ws, key, p)).filter(Boolean);
  if (tab === 'covers') {
    const dir = safe(ws.root, path.join(base, '封面'));
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(
        (e) => e.isFile() && imageTypes[path.extname(e.name).toLowerCase()],
      )
      .map((e) => e.name);
  }
  throw Error('未知资料类型');
}
function localCover(ws, key, name) {
  manifest(ws, key);
  if (typeof name !== 'string' || path.basename(name) !== name)
    throw Error('封面名无效');
  return image(ws.root, path.join('作品', key, '封面', name));
}
function onlineCover(ws, p, id) {
  if (!known.has(p) || typeof id !== 'string') throw Error('无效投稿');
  const file = record(ws.db, p, id)?.cover_file;
  return typeof file === 'string' && path.basename(file) === file
    ? image(ws.root, path.join('.workbench', 'covers', file))
    : null;
}
module.exports = {
  init,
  open,
  create,
  scan,
  safe,
  manifest,
  assets,
  localCover,
  onlineCover,
  image,
};
