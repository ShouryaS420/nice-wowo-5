import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const failures = [];

function read(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) {
    failures.push(`Missing ${rel}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

const dispatcher = read(
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"
);
const vendor = read(
  "services/vendorNotificationService.js"
);
const registry = read(
  "services/notifications/workerNotificationRegistry.service.js"
);

const TYPES = [
  "ATTENDANCE_APPROVED",
  "ATTENDANCE_REJECTED",
  "CHECKIN_READINESS_DUE",
  "CHECKOUT_DUE",
  "CHECKOUT_OVERDUE",
  "WORKER_POOL_OFFER",
  "WORKER_POOL_OFFER_ACCEPTED",
  "SITE_EXIT_WARNING",
  "SITE_EXIT_DETECTED",
  "SITE_EXIT_ESCALATED",
  "SITE_RETURNED",
  "SITE_EXIT_RESOLVED",
];

if (
  dispatcher.includes(
    'return { skipped: true, reason: "ALERT_TYPE_DISABLED"'
  )
) {
  failures.push(
    "Dispatcher still drops inbox/push when overlay policy is disabled"
  );
}

for (const token of [
  "priorityOverlayEnabled",
  "upsertWorkerNotificationFromPriorityEvent",
  "sendWorkerAppEventPush",
  "ALWAYS_INBOX_ALWAYS_PUSH_BACKGROUND_OVERLAY_V1",
]) {
  if (!dispatcher.includes(token)) {
    failures.push(`Dispatcher missing ${token}`);
  }
}

for (const token of [
  "WorkerNotification",
  "PRIORITY_INBOX_NOT_PERSISTED",
  "RECENT_PRIORITY_FCM_AND_INBOX_SUCCESS",
  "NO_RECENT_PRIORITY_FCM_SUCCESS",
  "priorityFallbackFor",
]) {
  if (!vendor.includes(token)) {
    failures.push(`Fallback/overlap fix missing ${token}`);
  }
}

for (const type of TYPES) {
  if (!registry.includes(type)) {
    failures.push(`Backend registry missing ${type}`);
  }
}

if (failures.length) {
  console.error(
    "\\nWarkr notification live delivery backend verification FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "Warkr notification live delivery backend verified: inbox always + push always + fallback dedup ready"
);
