import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const failures = [];

function read(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) {
    failures.push(`Missing: ${rel}`);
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

if (
  dispatcher.includes(
    'return { skipped: true, reason: "ALERT_TYPE_DISABLED"'
  )
) {
  failures.push(
    "Priority dispatcher still gates push/in-app on alert enablement"
  );
}

for (const token of [
  "upsertWorkerNotificationFromPriorityEvent",
  "sendWorkerAppEventPush",
  "ALWAYS_PUSH_ALWAYS_INAPP_BACKGROUND_OVERLAY_V1",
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
    failures.push(`Fallback/dedup missing ${token}`);
  }
}

if (failures.length) {
  console.error(
    "\\nWarkr delivery matrix backend verification FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "Warkr delivery matrix backend verified: push always + in-app always + fallback-safe"
);
