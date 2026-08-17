import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const failures = [];

function read(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) {
    failures.push(`Missing ${rel}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

const controller = read(
  "controllers/intelligence/workerOfferedJobs.controller.js"
);
const routes = read(
  "routes/intelligence/workerOfferedJobs.routes.js"
);
const app = read("app.js");

for (const token of [
  "dispatchWorkerNotification",
  "workerNotificationOrchestrator.service.js",
  'isActive: { $ne: false }',
  "hiddenBecausePoolMissing",
]) {
  if (!controller.includes(token)) {
    failures.push(`Offered controller missing ${token}`);
  }
}

for (const token of [
  'router.get("/offered"',
  'router.get("/offered/:offerId"',
]) {
  if (!routes.includes(token)) {
    failures.push(`Offered route missing ${token}`);
  }
}

if (
  !app.includes(
    '"/api/intelligence/worker-offers"'
  )
) {
  failures.push(
    "worker-offers router is not mounted"
  );
}

if (failures.length) {
  console.error(
    "\\nBackend offered jobs fix FAILED:\\n- " +
      failures.join("\\n- ")
  );
  process.exit(1);
}

console.log(
  "Backend offered jobs fix verified: active legacy pools/offers + orchestrator import + route mount"
);
