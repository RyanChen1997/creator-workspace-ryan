'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { platforms } = require('./store.cjs');
const { failureLog, safeMessage } = require('./sync-failure-log.cjs');
const ids = platforms.map((p) => p.id),
  hours = [0, 1, 6, 12, 24];
const HOUR = 3600000,
  FRESH = HOUR / 2;
const initial = () => ({
  version: 2,
  interval: 0,
  nextAt: 0,
  rows: Object.fromEntries(
    ids.map((id) => [
      id,
      { enabled: true, lastSuccess: 0, lastAttempt: 0, error: null },
    ]),
  ),
});
function scheduleStore(userData) {
  const folder = path.join(userData, 'sync-plans');
  const file = (root) =>
    path.join(
      folder,
      createHash('sha256').update(root).digest('hex') + '.json',
    );
  return {
    failures: failureLog(userData),
    load(root) {
      try {
        return JSON.parse(fs.readFileSync(file(root), 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT')
          console.warn('同步计划无法读取，定时同步已关闭');
        return null;
      }
    },
    save(root, data) {
      fs.mkdirSync(folder, { recursive: true });
      const tmp = path.join(folder, randomUUID() + '.tmp');
      try {
        fs.writeFileSync(tmp, JSON.stringify(data), {
          flag: 'wx',
          mode: 0o600,
        });
        fs.renameSync(tmp, file(root));
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    },
  };
}
class SyncQueue {
  constructor({
    store,
    connected,
    collect,
    notify = () => {},
    now = Date.now,
    telemetry,
  }) {
    Object.assign(this, { store, connected, collect, notify, now, telemetry });
    this.plan = initial();
    this.busy = false;
    this.current = null;
  }
  select(target) {
    this.target = target;
    this.plan = initial();
    this.current = null;
    if (target) {
      const stored = this.store.load(target.root);
      if (stored?.version === 2) {
        if (hours.includes(stored.interval) && Number.isFinite(stored.nextAt)) {
          this.plan.interval = stored.interval;
          this.plan.nextAt = stored.nextAt;
        }
        for (const id of ids) {
          const r = stored.rows?.[id];
          if (!r) continue;
          this.plan.rows[id] = {
            enabled: r.enabled !== false,
            lastSuccess: Number(r.lastSuccess) || 0,
            lastAttempt: Number(r.lastAttempt) || 0,
            historyDays: r.historyDays === 60 && r.detailVersion === 2 ? 60 : 0,
            detailVersion: r.detailVersion === 2 ? 2 : 0,
            partialWarning:
              typeof r.partialWarning === 'string'
                ? r.partialWarning.slice(0, 160)
                : null,
            historyNote:
              typeof r.historyNote === 'string'
                ? r.historyNote.slice(0, 160)
                : null,
            needsLogin: !!r.error && r.needsLogin === true,
            error: typeof r.error === 'string' ? r.error.slice(0, 240) : null,
          };
        }
      } else if (stored?.enabled === true) {
        // Do not expand an old B-only opt-in to seven platforms.
        for (const id of ids) this.plan.rows[id].enabled = id === 'bilibili';
        this.plan.interval = 24;
        this.plan.nextAt = this.now() + 24 * HOUR;
        this.save();
      }
      if (target.db) {
        for (const r of target.db
          .prepare(
            'SELECT platform,MAX(succeeded_at) AS at FROM sync_state GROUP BY platform',
          )
          .all()) {
          if (!ids.includes(r.platform)) continue;
          const row = this.plan.rows[r.platform];
          if (!row.lastSuccess) row.lastSuccess = Date.parse(r.at) || 0;
        }
      }
    }
    this.publish();
  }
  save() {
    this.store.save(this.target.root, this.plan);
  }
  status() {
    return {
      ...structuredClone(this.plan),
      running: this.busy,
      current: this.current,
      waiting:
        !!this.plan.interval &&
        this.now() >= this.plan.nextAt &&
        !this.connected(),
    };
  }
  publish(completed = false) {
    const status = this.status(),
      key = JSON.stringify(status);
    if (completed || key !== this.last) {
      this.last = key;
      this.notify(status, completed);
    }
  }
  configure(id, value) {
    if (!this.target) throw Error('请先打开工作区');
    if (id === 'interval' && hours.includes(value)) {
      const nextAt = value ? this.now() + value * HOUR : 0;
      this.store.save(this.target.root, {
        ...this.plan,
        interval: value,
        nextAt,
      });
      Object.assign(this.plan, { interval: value, nextAt });
    } else if (ids.includes(id) && typeof value === 'boolean') {
      const rows = {
        ...this.plan.rows,
        [id]: { ...this.plan.rows[id], enabled: value },
      };
      this.store.save(this.target.root, { ...this.plan, rows });
      this.plan.rows[id].enabled = value;
    } else throw Error('同步设置无效');
    this.publish();
    return this.status();
  }
  async tick() {
    if (
      !this.target ||
      this.busy ||
      !this.plan.interval ||
      this.now() < this.plan.nextAt ||
      !this.connected()
    ) {
      this.publish();
      return;
    }
    try {
      await this.run(null, true);
    } catch (e) {
      console.warn('定时同步：', e.message);
    }
  }
  async run(id = null, automatic = false) {
    if (!this.target) throw Error('请先打开工作区');
    if (id !== null && !ids.includes(id)) throw Error('未知平台');
    if (this.busy) throw Error('同步队列正在运行');
    if (!this.connected()) throw Error('Chrome 扩展未连接');
    const target = this.target,
      plan = this.plan,
      report = { success: 0, failed: 0, skipped: 0 };
    const runId = randomUUID(),
      trigger = automatic ? 'scheduled' : id ? 'single' : 'batch';
    const attempted = [], succeeded = [];
    const eligible = (key) => {
      const row = plan.rows[key], age = this.now() - row.lastSuccess;
      return row.enabled && !(!row.error && !row.partialWarning && row.historyDays === 60 && row.lastSuccess && age >= 0 && age < FRESH);
    };
    let ticket, single,
      savedData = false;
    this.busy = true;
    try {
      if (automatic) {
        plan.nextAt = this.now() + plan.interval * HOUR;
        try {
          this.save();
        } catch (e) {
          plan.interval = 0;
          throw e;
        }
      }
      this.publish();
      for (const key of id ? [id] : ids) {
        if (this.target !== target || this.plan !== plan)
          throw Error('工作区已切换，本轮停止');
        const row = plan.rows[key];
        if (!id && !eligible(key)) {
          report.skipped++;
          continue;
        }
        if (!id && !attempted.length) {
          try { ticket = this.telemetry?.batchStart(runId, automatic ? 'scheduled' : 'manual_batch', ids.filter(eligible)); } catch { /* optional */ }
        }
        attempted.push(key);
        this.current = key;
        row.lastAttempt = this.now();
        this.publish();
        let failure;
        try {
          if (!this.connected())
            throw Object.assign(Error('Chrome 扩展已断开，未读取该平台。'), {
              stage: 'connection',
            });
          single = await this.collect(target, key, !id);
        } catch (e) {
          failure = e;
        }
        if (this.target !== target || this.plan !== plan)
          throw Error('工作区已切换，本轮停止');
        if (failure) {
          row.needsLogin = failure.needsLogin === true;
          row.error = safeMessage(failure.message || failure);
          row.partialWarning = null;
          row.historyNote = null;
          report.failed++;
        } else {
          savedData = true;
          row.historyDays = 60;
          row.detailVersion = 2;
          row.partialWarning = single?.partialWarning || null;
          row.historyNote = single?.historyNote ?? null;
          row.error = null;
          row.needsLogin = false;
          if (row.partialWarning) {
            report.partial = (report.partial ?? 0) + 1;
            report.failed++;
          } else {
            row.lastSuccess = this.now();
            report.success++;
            succeeded.push(key);
          }
        }
        if (failure || row.partialWarning) {
          const ended = this.now();
          try {
            this.store.failures.append(target.root, {
              runId,
              trigger,
              platform: key,
              startedAt: new Date(row.lastAttempt).toISOString(),
              endedAt: new Date(ended).toISOString(),
              durationMs: Math.max(0, ended - row.lastAttempt),
              outcome: failure ? 'failed' : 'incomplete',
              stage: failure ? (failure.stage ?? 'collect') : 'coverage',
              ...(row.needsLogin ? { errorKind: 'needs_login' } : {}),
              reason: row.error || row.partialWarning,
              ...(!failure && single.diagnostics
                ? { coverage: single.diagnostics }
                : {}),
            });
          } catch {
            row.error =
              (row.error || row.partialWarning) +
              '；失败日志写入失败，请检查磁盘空间和权限。';
          }
        }
        this.save();
        this.publish();
        if (failure && (id || !this.connected())) throw Error(row.error);
      }
      return id ? single : report;
    } finally {
      if (ticket) {
        try { this.telemetry.batchEnd(ticket, attempted, succeeded); } catch { /* optional */ }
      }
      this.current = null;
      this.busy = false;
      this.publish(savedData && this.target === target);
    }
  }
}
module.exports = { SyncQueue, scheduleStore };
