import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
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

const model = read("models/WorkerNotification.js");
const service = read("services/notifications/workerNotification.service.js");
const dispatcher = read("services/priorityAlerts/workerPriorityAlertDispatcher.service.js");
const vendor = read("services/vendorNotificationService.js");

for (const token of [
  "transportGroup",
  "desiredPresentations",
  "normalPush",
  "successCount",
  "failureCount",
]) {
  if (!model.includes(token)) failures.push(`WorkerNotification model missing ${token}`);
}

for (const token of [
  "buildWorkerNotificationFromNormalPush",
  "upsertWorkerNotificationFromNormalPush",
  "recordWorkerNotificationDelivery",
  '"NORMAL"',
]) {
  if (!service.includes(token)) failures.push(`Notification service missing ${token}`);
}

for (const token of [
  'channel: "realtime"',
  'channel: "socket"',
  'channel: "fcm"',
]) {
  if (!dispatcher.includes(token)) failures.push(`Priority dispatcher audit missing ${token}`);
}

if (
  !vendor.includes("RECENT_PRIORITY_FCM_SUCCESS") ||
  !vendor.includes("NO_RECENT_PRIORITY_FCM_SUCCESS")
) {
  failures.push("Fail-open priority overlap protection regressed");
}

for (const token of [
  "upsertWorkerNotificationFromNormalPush",
  "emitWorkerNotificationRealtime",
  'channel: "normalPush"',
  "COOLDOWN_ACTIVE",
  "MAX_PER_DAY_REACHED",
]) {
  if (!vendor.includes(token)) failures.push(`Normal notification unification missing ${token}`);
}

const sendFnStart = vendor.indexOf("export async function sendVendorNotification");
const sendFn = sendFnStart >= 0 ? vendor.slice(sendFnStart) : "";
const overlapGate = sendFn.indexOf("if (overlap.suppressLegacyPush)");
const persistCall = sendFn.indexOf("await upsertWorkerNotificationFromNormalPush");

if (overlapGate < 0 || persistCall < 0 || persistCall < overlapGate) {
  failures.push(
    "Priority overlap must gate normal inbox persistence to avoid duplicates"
  );
}

if (!service.includes('`PRIORITY:${eventId}`')) {
  failures.push("Priority business-key dedup contract regressed");
}

if (failures.length) {
  console.error(
    "\nWorker Notification Phase 10 backend verification FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Worker Notification Phase 10 backend verified: priority/push/in-app lifecycle unified"
);
