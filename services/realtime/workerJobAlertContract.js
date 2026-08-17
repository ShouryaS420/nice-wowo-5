export const WORKER_JOB_ALERT_CONTRACT_VERSION = 1;

export const WORKER_JOB_ALERT_TYPES = Object.freeze({
  OFFERED: "WORKER_POOL_OFFER",
  ACCEPTED: "WORKER_POOL_OFFER_ACCEPTED",
  EXPIRED: "WORKER_POOL_OFFER_EXPIRED",
  CAPACITY_FILLED: "WORKER_POOL_CAPACITY_FILLED",
});

export const WORKER_JOB_ALERT_ACTIONS = Object.freeze({
  ACCEPT_JOB: "ACCEPT_JOB",
  VIEW_JOB: "VIEW_JOB",
  OPEN_WARKR: "OPEN_WARKR",
  DISMISS: "DISMISS",
});

export function buildWorkerJobAlertEventId(type, offerId) {
  const normalizedType = String(type || "").trim().toUpperCase();
  const id = String(offerId || "").trim();
  if (!id) return "";

  switch (normalizedType) {
    case WORKER_JOB_ALERT_TYPES.OFFERED:
      return `worker-pool-offer:${id}`;
    case WORKER_JOB_ALERT_TYPES.ACCEPTED:
      return `worker-pool-offer-accepted:${id}`;
    case WORKER_JOB_ALERT_TYPES.EXPIRED:
      return `worker-pool-offer-expired:${id}`;
    case WORKER_JOB_ALERT_TYPES.CAPACITY_FILLED:
      return `worker-pool-capacity-filled:${id}`;
    default:
      return `worker-job-alert:${normalizedType.toLowerCase()}:${id}`;
  }
}
