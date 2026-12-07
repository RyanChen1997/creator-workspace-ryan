import { readDetailTab } from './detail-pass.mjs';

// Runs in a dedicated profile tab. Only follow links actually listed by the platform;
// signed navigation URLs never leave this tab. Do not synthesize a signature or retry a refusal.
export async function readProfileCopy(owner, ids) {
  const origin = 'https://www.xiaohongshu.com',
    profile = '/user/profile/' + owner;
  const correct = () =>
    location.origin === origin && location.pathname === profile;
  if (!/^[a-f\d]{24}$/i.test(owner) || !correct()) return {};
  const pending = new Set(ids),
    rows = [],
    end = Date.now() + 55000,
    seen = new Set();
  let idle = 0;
  while (correct() && pending.size && Date.now() < end && idle < 5) {
    const cards = [
      ...document.querySelectorAll('section.note-item a.cover[href]'),
    ];
    const before = seen.size;
    for (const a of cards) {
      if (Date.now() >= end || !correct()) break;
      const u = new URL(a.href),
        id = u.pathname.split('/').pop();
      if (
        u.origin !== origin ||
        u.pathname !== profile + '/' + id ||
        !/^[a-f\d]{24}$/i.test(id)
      )
        continue;
      seen.add(id);
      if (!pending.delete(id)) continue;
      try {
        const res = await fetch(u.href, {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return { rows };
        // Parse inertly: template content does not execute scripts or load nested images.
        const template = document.createElement('template');
        template.innerHTML = await res.text();
        const doc = template.content,
          note = doc.querySelector('#noteContainer'),
          author = note?.querySelector(
            '.author-wrapper a[href*="/user/profile/"]',
          ),
          canonical = doc.querySelector('link[rel="canonical"]');
        if (
          !author ||
          !canonical ||
          new URL(author.getAttribute('href'), origin).href.split('?')[0] !==
            origin + profile ||
          new URL(canonical.getAttribute('href'), origin).href.split('?')[0] !==
            origin + '/explore/' + id
        )
          continue;
        const el = note.querySelector('#detail-desc');
        if (!el) continue;
        for (const br of el.querySelectorAll('br')) br.replaceWith('\n');
        const text = el.textContent.trim();
        if (text && correct()) rows.push([id, text.slice(0, 20000)]);
      } catch {
        return { rows };
      }
    }
    if (!pending.size) break;
    idle = before === seen.size ? idle + 1 : 0;
    cards.at(-1)?.scrollIntoView({ block: 'end' });
    await new Promise((r) => setTimeout(r, 600));
  }
  return correct() ? { rows } : {};
}
export async function enrichXhsCopy(data) {
  const missing = data.posts.filter(
    (p) => !p.description || p.description === p.title,
  );
  if (!missing.length) return;
  const owner = data.accountId;
  let result;
  if (/^[a-f\d]{24}$/i.test(owner))
    result = await readDetailTab(
      'https://www.xiaohongshu.com/user/profile/' + owner,
      readProfileCopy,
      [owner, missing.map((p) => p.id)],
    ).catch(() => null);
  const bodies = new Map(result?.rows ?? []);
  for (const p of missing) {
    p.description = bodies.get(p.id) || null;
  }
  data.missingCopy = missing.filter((p) => !p.description).length;
}
