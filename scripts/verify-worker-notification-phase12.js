import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const failures = [];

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

function read(relativePath) {
  const file = path.join(root, relativePath);
  if (!fs.existsSync(file)) {
    failures.push(`Missing: ${relativePath}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

const model = read("models/WorkerNotification.js");
const taxonomy = read(
  "services/notifications/workerNotificationTaxonomy.service.js"
);
const registry = read(
  "services/notifications/workerNotificationRegistry.service.js"
);
const service = read(
  "services/notifications/workerNotification.service.js"
);
const realtime = read(
  "services/notifications/workerNotificationRealtime.service.js"
);
const dispatcher = read(
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"
);
const vendor = read("services/vendorNotificationService.js");
const controller = read(
  "controllers/workerNotification.controller.js"
);
const routes = read("routes/workerNotification.routes.js");
const retention = read(
  "services/notifications/workerNotificationRetention.service.js"
);

for (const type of TYPES) {
  for (const [name, source] of [
    ["taxonomy", taxonomy],
    ["registry", registry],
  ]) {
    if (!source.includes(type)) {
      failures.push(`${name} missing ${type}`);
    }
  }
}

for (const token of [
  "worker-notifications",
  "notificationId",
  "businessKey",
  "isRead",
  "isArchived",
  "delivery",
  "transportGroup",
]) {
  if (!model.includes(token)) {
    failures.push(`WorkerNotification model missing ${token}`);
  }
}

if (
  !model.includes(
    "WorkerNotificationSchema.index({ workerId: 1, businessKey: 1 }, { unique: true })"
  )
) {
  failures.push("Worker/business dedup index regressed");
}

for (const token of [
  "buildWorkerNotificationFromPriorityEvent",
  "upsertWorkerNotificationFromPriorityEvent",
  "buildWorkerNotificationFromNormalPush",
  "upsertWorkerNotificationFromNormalPush",
  "recordWorkerNotificationDelivery",
  "serializeWorkerNotification",
]) {
  if (!service.includes(token)) {
    failures.push(`Notification service missing ${token}`);
  }
}

if (!service.includes('`PRIORITY:${eventId}`')) {
  failures.push("Priority deterministic business key regressed");
}

for (const token of [
  '"worker:notification:new"',
  "countWorkerUnreadNotifications",
  "serializeWorkerNotification",
]) {
  if (!realtime.includes(token)) {
    failures.push(`Realtime layer missing ${token}`);
  }
}

for (const channel of [
  'channel: "realtime"',
  'channel: "socket"',
  'channel: "fcm"',
]) {
  if (!dispatcher.includes(channel)) {
    failures.push(`Priority delivery audit missing ${channel}`);
  }
}

if (
  !dispatcher.includes(
    "IN_APP_NOTIFICATION_REALTIME_FAILED"
  ) ||
  !dispatcher.includes(
    "IN_APP_NOTIFICATION_PERSIST_FAILED"
  )
) {
  failures.push(
    "Priority in-app failure isolation regressed"
  );
}

if (
  !vendor.includes("RECENT_PRIORITY_FCM_SUCCESS") ||
  !vendor.includes("NO_RECENT_PRIORITY_FCM_SUCCESS")
) {
  failures.push("Priority/normal fail-open overlap rule regressed");
}

for (const token of [
  "upsertWorkerNotificationFromNormalPush",
  "emitWorkerNotificationRealtime",
  'channel: "normalPush"',
]) {
  if (!vendor.includes(token)) {
    failures.push(`Normal notification inbox path missing ${token}`);
  }
}

for (const token of [
  "listWorkerNotifications",
  "getWorkerNotificationUnreadCount",
  "markWorkerNotificationRead",
  "markAllWorkerNotificationsRead",
  "archiveWorkerNotification",
]) {
  if (!controller.includes(token)) {
    failures.push(`Notification controller missing ${token}`);
  }
}

if (!routes.includes("isVendorAuthenticated")) {
  failures.push("Worker ownership/auth route protection regressed");
}

for (const token of [
  "activeReadRetentionDays",
  "expiredGraceDays",
  "hardDeleteEnabled: false",
  "dryRun = true",
]) {
  if (!retention.includes(token)) {
    failures.push(`Retention safety missing ${token}`);
  }
}

if (
  retention.includes("deleteMany(") ||
  retention.includes("findOneAndDelete(")
) {
  failures.push("Retention hard-delete path detected");
}

if (
  !registry.includes('"2026.08.phase12.v1"') ||
  !registry.includes("WARKR_NOTIFICATION_CENTER_CONTRACT_VERSION")
) {
  failures.push("Final backend registry contract missing");
}

if (failures.length) {
  console.error(
    "\nWorker Notification Phase 12 backend verification FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Worker Notification Phase 12 backend verified: final lifecycle/dedup/delivery/retention regression lock passed"
);
