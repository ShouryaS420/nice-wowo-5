import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const failures = [];

function read(relativePath) {
  const absolute = path.join(root, relativePath);
  if (!fs.existsSync(absolute)) {
    failures.push(`Missing: ${relativePath}`);
    return "";
  }
  return fs.readFileSync(absolute, "utf8");
}

const controller = read(
  "controllers/workerNotification.controller.js"
);
const routes = read(
  "routes/workerNotification.routes.js"
);
const app = read("app.js");
const model = read("models/WorkerNotification.js");

for (const token of [
  "listWorkerNotifications",
  "getWorkerNotificationUnreadCount",
  "markWorkerNotificationRead",
  "markAllWorkerNotificationsRead",
  "archiveWorkerNotification",
  "encodeCursor",
  "decodeCursor",
]) {
  if (!controller.includes(token)) {
    failures.push(`Controller missing ${token}`);
  }
}

if (
  !routes.includes("router.use(isVendorAuthenticated)")
) {
  failures.push(
    "Worker notification routes are not protected by vendor auth"
  );
}

for (const routeToken of [
  'router.get("/", listWorkerNotifications)',
  'router.get("/unread-count"',
  'router.patch("/read-all"',
  'router.patch("/:notificationId/read"',
]) {
  if (!routes.includes(routeToken)) {
    failures.push(`Route missing: ${routeToken}`);
  }
}

if (
  !app.includes(
    'app.use("/api/vendor/worker-notifications", workerNotificationRoutes)'
  )
) {
  failures.push(
    "Worker notification routes are not mounted in app.js"
  );
}

if (!controller.includes("workerId = req.vendor._id")) {
  failures.push(
    "Notification ownership is not scoped to authenticated worker"
  );
}

if (!controller.includes("workerId,")) {
  failures.push(
    "Worker-scoped query guard is missing"
  );
}

if (
  !model.includes("{ workerId: 1, businessKey: 1 }")
) {
  failures.push(
    "Phase 1 worker/business dedup index regressed"
  );
}

if (failures.length) {
  console.error(
    "\nWorker Notification Phase 2 verification FAILED:\n- " +
      failures.join("\n- ")
  );
  process.exit(1);
}

console.log(
  "Worker Notification Phase 2 verified: secure list + unread + read APIs ready"
);
