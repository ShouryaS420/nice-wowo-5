import WorkerPriorityAlertSetting from "../../models/WorkerPriorityAlertSetting.js";
const DEFAULTS = Object.freeze({
  enabled: true,
  events: {
    ATTENDANCE_APPROVED: { enabled: true, soundEnabled: true },
    WORKER_POOL_OFFER: { enabled: true, soundEnabled: true },
    WORKER_POOL_OFFER_ACCEPTED: { enabled: true, soundEnabled: true },
    CHECKIN_READINESS_DUE: { enabled: true, leadMinutes: 15, soundEnabled: true },
    CHECKOUT_DUE: { enabled: true, delayMinutes: 0, soundEnabled: true },
    CHECKOUT_OVERDUE: { enabled: true, delayMinutes: 30, repeatIntervalMinutes: 30, maxRepeatCount: 3, soundEnabled: true, loopSound: true },
    // Phase 12 presentation is ready, but early-warning dispatch stays opt-in.
    SITE_EXIT_WARNING: { enabled: false, soundEnabled: false },
    SITE_EXIT_DETECTED: { enabled: true, soundEnabled: true, loopSound: true },
    SITE_EXIT_ESCALATED: { enabled: true, soundEnabled: true, loopSound: true },
    SITE_RETURNED: { enabled: true, soundEnabled: true },
    SITE_EXIT_RESOLVED: { enabled: true, soundEnabled: false },
  },
  scheduler: { batchSize: 50, claimTtlMs: 120000 },
  actions: { snoozeMinutes: 10, maxSnoozeCount: 3 },
});
let cache = null; let cacheAt = 0; const TTL = 15000;
export async function getWorkerPriorityAlertSettings({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < TTL) return cache;
  const row = await WorkerPriorityAlertSetting.findOneAndUpdate({ key: "GLOBAL" }, { $setOnInsert: { key: "GLOBAL", ...DEFAULTS } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
  cache = { ...DEFAULTS, ...row, events: { ...DEFAULTS.events, ...(row.events || {}) }, scheduler: { ...DEFAULTS.scheduler, ...(row.scheduler || {}) }, actions: { ...DEFAULTS.actions, ...(row.actions || {}) } }; cacheAt = Date.now(); return cache;
}
export function invalidateWorkerPriorityAlertSettingsCache() { cache = null; cacheAt = 0; }
export async function isWorkerPriorityAlertEnabled(type) { const s = await getWorkerPriorityAlertSettings(); return Boolean(s.enabled && s.events?.[type]?.enabled !== false); }
