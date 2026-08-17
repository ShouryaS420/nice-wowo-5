import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const requiredFiles = [
  "models/WorkerNotification.js",
  "services/notifications/workerNotification.service.js",
  "services/notifications/workerNotificationTaxonomy.service.js",
  "services/priorityAlerts/workerPriorityAlertDispatcher.service.js",
];
const failures = [];
for (const relativePath of requiredFiles) if (!fs.existsSync(path.join(root, relativePath))) failures.push(`Missing: ${relativePath}`);
const model = fs.readFileSync(path.join(root, "models/WorkerNotification.js"), "utf8");
const service = fs.readFileSync(path.join(root, "services/notifications/workerNotification.service.js"), "utf8");
const dispatcher = fs.readFileSync(path.join(root, "services/priorityAlerts/workerPriorityAlertDispatcher.service.js"), "utf8");
for (const token of ["notificationId", "businessKey", "threadKey", "isRead", "isArchived", "occurredAt"]) if (!model.includes(token)) failures.push(`WorkerNotification model missing ${token}`);
if (!model.includes("{ workerId: 1, businessKey: 1 }")) failures.push("WorkerNotification is missing worker/business dedup index");
if (!service.includes("upsertWorkerNotificationFromPriorityEvent")) failures.push("Priority -> in-app notification upsert service is missing");
if (!dispatcher.includes("IN_APP_NOTIFICATION_PERSIST_FAILED")) failures.push("Priority dispatcher is missing non-blocking inbox failure isolation");
if (failures.length) { console.error("\\nWorker Notification Phase 1 verification FAILED:\\n- " + failures.join("\\n- ")); process.exit(1); }
console.log("Worker Notification Phase 1 verified: persistent model + dedup pipeline ready");
