'use strict';
const { existsSync } = require('node:fs');
const { randomUUID, randomUUIDv7 } = require('node:crypto');
const { readJson, saveJson } = require('./release.cjs');
const endpoint = 'https://us.i.posthog.com/i/v1/analytics/events';
const week = 7 * 86400000;
const chinaDay = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

function packagedProjectToken(packaged, platform, metadata) {
  return packaged && ['darwin', 'win32'].includes(platform) && platform === metadata.telemetryPlatform
    ? metadata.posthogProjectToken : undefined;
}

// Only typed methods below create events. No generic renderer IPC or sync payloads.
function telemetry({ file, token, version, os, fetcher, now = Date.now }) {
  const configured = /^phc_[A-Za-z0-9_-]+$/.test(token || '');
  let state = configured ? readJson(file, null) || {} : {}, request, nextAttempt = 0;
  const launches = new Map();
  const enabled = () => configured && !!state.id;
  const save = () => saveJson(file, state);
  const status = () => ({ configured, enabled: enabled() });
  function consent(on) {
    if (!configured) {
      if (on) throw Error('此构建尚未配置使用统计');
      return status();
    }
    if (on && enabled()) return status();
    for (const timer of launches.values()) clearTimeout(timer);
    launches.clear();
    request?.abort();
    state = { decided: true, ...(state.day ? { day: state.day } : {}), ...(on ? { id: randomUUID(), queue: [] } : {}) };
    nextAttempt = 0;
    save();
    return status();
  }
  function record(event, properties) {
    if (!enabled()) return;
    const timestamp = new Date(now()).toISOString();
    const item = { requestId: randomUUID(), attempt: 0, event: {
      event, uuid: (randomUUIDv7 ?? randomUUID)(), distinct_id: state.id, timestamp,
      options: { process_person_profile: false, disable_skew_correction: true },
      properties: { app_version: version, os, ...properties },
    } };
    state.queue = state.queue.filter(x => now() - Date.parse(x.event.timestamp) <= week).slice(-255);
    state.queue.push(item);
    save();
  }
  function result(id, ok, peer) {
    if (!launches.has(id)) return;
    clearTimeout(launches.get(id)); launches.delete(id);
    record('extension_connection_result', { launch_id: id, result: ok ? 'success' : 'failed', ...(peer ? { extension_version: peer } : {}), ...(!ok ? { reason: 'timeout' } : {}) });
  }
  function opened(connected, peer) {
    // Initialize only for the primary window of a genuinely new official install.
    // Never overwrite an old opt-out (or unreadable preferences) on upgrade.
    if (configured && !state.id && !state.decided && !existsSync(file)) {
      const first = { id: randomUUID(), queue: [] };
      saveJson(file, first);
      state = first;
    }
    if (!enabled()) return;
    const id = randomUUID();
    record('app_opened', { launch_id: id });
    launches.set(id, setTimeout(() => { try { result(id, false); } catch { /* statistics never block the app */ } }, 30000).unref());
    if (connected) result(id, true, peer);
  }
  function connected(peer) { for (const id of launches.keys()) result(id, true, peer); }
  function batchStart(id, trigger, platforms) {
    const day = chinaDay(now());
    if (!enabled() || state.day === day) return;
    state.day = day;
    record('batch_sync_started', { batch_id: id, trigger, planned_platforms: platforms });
    return { id, trigger, installation: state.id };
  }
  function batchEnd(ticket, attempted, succeeded) {
    if (!ticket || !enabled() || state.id !== ticket.installation) return;
    record('batch_sync_finished', { batch_id: ticket.id, trigger: ticket.trigger, attempted_platforms: attempted, succeeded_platforms: succeeded, failed_platforms: attempted.filter(p => !succeeded.includes(p)) });
  }
  async function flush() {
    if (!enabled() || request || now() < nextAttempt || !state.queue.length) return;
    const owner = state;
    const ctl = new AbortController(); request = ctl;
    try {
      while (enabled() && owner === state && owner.queue.length) {
        const item = owner.queue[0], e = item.event;
        if (now() - Date.parse(e.timestamp) > week) { owner.queue.shift(); save(); continue; }
        item.attempt++; save();
        const res = await fetcher(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)]), headers: {
          Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': `CreatorWorkspace/${version}`, 'PostHog-Sdk-Info': `creator-workspace/${version}`, 'PostHog-Request-Id': item.requestId, 'PostHog-Attempt': String(item.attempt), 'PostHog-Request-Timestamp': new Date(now()).toISOString(),
        }, body: JSON.stringify({ created_at: e.timestamp, batch: [e] }) });
        if (owner !== state) return;
        if (res.status === 429) nextAttempt = now() + (Number(res.headers.get('retry-after')) || 60) * 1000;
        if ([404,408,429].includes(res.status) || res.status >= 500) throw Error();
        if (res.ok && (await res.json()).results?.[e.uuid]?.result === 'retry') throw Error();
        if (owner !== state) return;
        owner.queue = owner.queue.filter(x => x !== item); save();
      }
    } catch {
      if (owner === state) nextAttempt = Math.max(nextAttempt, now() + Math.min(3600000, 15000 * 2 ** Math.min(owner.queue[0]?.attempt || 1, 8)));
    } finally { request = null; }
  }
  return { status, consent, opened, connected, batchStart, batchEnd, flush };
}
module.exports = { telemetry, packagedProjectToken };
