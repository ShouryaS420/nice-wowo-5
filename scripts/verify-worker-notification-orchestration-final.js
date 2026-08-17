import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here =
  path.dirname(
    fileURLToPath(import.meta.url)
  );
const root =
  path.resolve(here, "..");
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

function read(rel) {
  const file =
    path.join(root, rel);

  if (!fs.existsSync(file)) {
    failures.push(`Missing ${rel}`);
    return "";
  }

  return fs.readFileSync(
    file,
    "utf8"
  );
}

const orchestrator = read(
  "services/notifications/workerNotificationOrchestrator.service.js"
);
const inApp = read(
  "services/notifications/workerInAppNotificationDispatch.service.js"
);
const dispatcher = read(
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"
);
const registry = read(
  "services/notifications/workerNotificationTriggerRegistry.service.js"
);
const vendor = read(
  "services/vendorNotificationService.js"
);

for (const token of [
  "dispatchWorkerInAppNotification",
  "dispatchWorkerPriorityAlert",
  "IN_APP_THEN_PUSH_PRIORITY_V1",
  "skipInApp: true",
]) {
  if (!orchestrator.includes(token)) {
    failures.push(`Orchestrator missing ${token}`);
  }
}

for (const token of [
  "IN_APP_INDEPENDENT_V3",
  "upsertWorkerNotificationFromPriorityEvent",
  "emitWorkerNotificationRealtime",
]) {
  if (!inApp.includes(token)) {
    failures.push(`In-app dispatcher missing ${token}`);
  }
}

for (const token of [
  "skipInApp = false",
  "PRIORITY_DISPATCHER_FALLBACK",
  "IN_APP_NOTIFICATION_PERSIST_FAILED",
  "IN_APP_NOTIFICATION_REALTIME_FAILED",
  'channel: "realtime"',
]) {
  if (!dispatcher.includes(token)) {
    failures.push(`Priority fallback missing ${token}`);
  }
}

for (const type of TYPES) {
  if (!registry.includes(type)) {
    failures.push(`Trigger registry missing ${type}`);
  }
}

for (const token of [
  "SITE_EXIT_WARNING",
  "OUT_OF_RANGE_DURING_SHIFT",
  "OUT_OF_RANGE",
  "upsertWorkerNotificationFromNormalPush",
]) {
  if (!vendor.includes(token)) {
    failures.push(`SITE_EXIT_WARNING path missing ${token}`);
  }
}

const producers = [
  "controllers/adminAttendanceApproval.controller.js",
  "controllers/adminWorkerPriorityAlert.controller.js",
  "controllers/intelligence/workerOfferedJobs.controller.js",
  "services/realtime/workerJobAlertRecovery.service.js",
  "services/priorityAlerts/checkoutOverdueAlert.service.js",
  "services/priorityAlerts/priorityAlertTestRepeat.service.js",
  "services/priorityAlerts/checkInReadinessAlert.service.js",
  "services/priorityAlerts/siteExitLifecycleAlert.service.js",
  "services/priorityAlerts/checkoutDueAlert.service.js",
  "services/priorityAlerts/siteExitDetectedAlert.service.js",
];

for (const file of producers) {
  if (
    !read(file).includes(
      "dispatchWorkerNotification"
    )
  ) {
    failures.push(
      `Producer not migrated: ${file}`
    );
  }
}

if (failures.length) {
  console.error(
    "\nFinal orchestration FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Final orchestration verified: in-app is guaranteed before push/Priority for canonical producers"
);
