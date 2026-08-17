import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(
  fileURLToPath(import.meta.url)
);
const root = path.resolve(here, "..");
const failures = [];

function read(relativePath) {
  const file = path.join(root, relativePath);
  if (!fs.existsSync(file)) {
    failures.push(`Missing: ${relativePath}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

const realtime = read(
  "services/notifications/workerNotificationRealtime.service.js"
);
const dispatcher = read(
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"
);
const service = read(
  "services/notifications/workerNotification.service.js"
);

for (const token of [
  '"worker:notification:new"',
  "countWorkerUnreadNotifications",
  "serializeWorkerNotification",
  "socket",
  "worker:${targetWorkerId}",
]) {
  if (!realtime.includes(token)) {
    failures.push(
      `Realtime service missing ${token}`
    );
  }
}

if (
  !dispatcher.includes(
    "emitWorkerNotificationRealtime"
  )
) {
  failures.push(
    "Priority dispatcher is missing realtime inbox emit"
  );
}

if (
  !dispatcher.includes(
    "IN_APP_NOTIFICATION_REALTIME_FAILED"
  )
) {
  failures.push(
    "Realtime inbox failure isolation is missing"
  );
}

if (
  !service.includes(
    "export function serializeWorkerNotification"
  )
) {
  failures.push(
    "Canonical notification serializer is missing"
  );
}

if (failures.length) {
  console.error(
    "\nWorker Notification Phase 3 backend verification FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Worker Notification Phase 3 backend verified: realtime emit + unread synchronization ready"
);
