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

const reconcile = read(
  "services/notifications/workerNotificationReconcile.service.js"
);
const independent = read(
  "services/notifications/workerInAppNotificationDispatch.service.js"
);
const controller = read(
  "controllers/workerNotification.controller.js"
);
const admin = read(
  "controllers/adminAttendanceApproval.controller.js"
);

for (const token of [
  "WorkerAppEvent",
  "upsertWorkerNotificationFromPriorityEvent",
  "reconcileWorkerNotificationsFromAppEvents",
  "DEFAULT_RECONCILE_LIMIT",
]) {
  if (!reconcile.includes(token)) {
    failures.push(`Reconcile service missing ${token}`);
  }
}

for (const token of [
  "IN_APP_INDEPENDENT_V2",
  "emitWorkerNotificationRealtime",
]) {
  if (!independent.includes(token)) {
    failures.push(`Independent dispatch missing ${token}`);
  }
}

if (
  (
    controller.match(
      /reconcileWorkerNotificationsFromAppEvents/g
    ) || []
  ).length < 3
) {
  failures.push(
    "List/unread endpoints are not wired to self-heal reconciliation"
  );
}

for (const token of [
  "ATTENDANCE_ADMIN_APPROVED",
  "ATTENDANCE_ADMIN_REJECTED",
]) {
  if (!admin.includes(token)) {
    failures.push(`Admin direct in-app trigger missing ${token}`);
  }
}

if (failures.length) {
  console.error(
    "\\nWarkr in-app self-heal backend FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "Warkr in-app backend verified: direct trigger + WorkerAppEvent self-heal ready"
);
