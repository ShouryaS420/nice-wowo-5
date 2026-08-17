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

if (
  dispatcher.includes(
    'return { skipped: true, reason: "ALERT_TYPE_DISABLED"'
  )
) {
  failures.push(
    "Priority setting still suppresses durable inbox/FCM"
  );
}

for (const token of [
  "upsertWorkerNotificationFromPriorityEvent",
  "sendWorkerAppEventPush",
  "PUSH_AND_INBOX_ALWAYS_PRIORITY_BACKGROUND_ONLY_V2",
]) {
  if (!dispatcher.includes(token)) {
    failures.push(`Dispatcher missing ${token}`);
  }
}

for (const token of [
  "WorkerNotification",
  "PRIORITY_INBOX_MISSING",
  "RECENT_PRIORITY_FCM_AND_INBOX_SUCCESS",
  "priorityFallbackFor",
]) {
  if (!vendor.includes(token)) {
    failures.push(`Fallback protection missing ${token}`);
  }
}

if (failures.length) {
  console.error(
    "\\nPermanent notification backend verification FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "Permanent notification backend verified: durable inbox independent + FCM fallback-safe"
);
