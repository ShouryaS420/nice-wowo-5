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

const retention = read(
  "services/notifications/workerNotificationRetention.service.js"
);
const model = read("models/WorkerNotification.js");

for (const token of [
  "WORKER_NOTIFICATION_RETENTION_POLICY_VERSION",
  "activeReadRetentionDays",
  "expiredGraceDays",
  "hardDeleteEnabled: false",
  "previewWorkerNotificationRetention",
  "archiveWorkerNotificationsByRetention",
  "dryRun = true",
]) {
  if (!retention.includes(token)) failures.push(`Retention service missing ${token}`);
}

for (const token of [
  "isArchived: 1",
  "isRead: 1",
  "expiresAt: 1",
  "occurredAt: 1",
]) {
  if (!model.includes(token)) failures.push(`Retention index missing ${token}`);
}

if (
  retention.includes("deleteMany(") ||
  retention.includes("findOneAndDelete(")
) {
  failures.push("Phase 11 retention must not hard-delete notification history");
}

if (failures.length) {
  console.error(
    "\nWorker Notification Phase 11 backend verification FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Worker Notification Phase 11 backend verified: archive retention policy prepared without hard delete"
);
