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

const admin = read(
  "controllers/adminAttendanceApproval.controller.js"
);
const service = read(
  "services/notifications/workerInAppNotificationDispatch.service.js"
);
const dispatcher = read(
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"
);

for (const token of [
  "ATTENDANCE_ADMIN_APPROVED",
  "ATTENDANCE_ADMIN_REJECTED",
  "dispatchWorkerInAppNotification",
]) {
  if (!admin.includes(token)) {
    failures.push(`Admin independent in-app trigger missing ${token}`);
  }
}

for (const token of [
  "IN_APP_INDEPENDENT_V1",
  "upsertWorkerNotificationFromPriorityEvent",
  "emitWorkerNotificationRealtime",
]) {
  if (!service.includes(token)) {
    failures.push(`Independent in-app service missing ${token}`);
  }
}

if (
  dispatcher.includes(
    'return { skipped: true, reason: "ALERT_TYPE_DISABLED"'
  )
) {
  failures.push("Priority policy still suppresses durable notification delivery");
}

if (failures.length) {
  console.error(
    "\\nV3 backend verification FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "V3 backend verified: attendance in-app trigger is independent from priority/FCM"
);
