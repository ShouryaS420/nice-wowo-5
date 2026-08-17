import { WORKER_PRIORITY_ALERT_TYPES } from "../constants/workerPriorityAlerts.js";
import {
  SUPPORTED_WORKER_LANGUAGES,
  getWorkerPriorityAlertCopy,
} from "../services/priorityAlerts/workerAlertLocalization.service.js";

const REQUIRED = ["status", "title", "message", "dismiss", "primary", "notificationTitle", "notificationBody"];
const failures = [];

for (const language of SUPPORTED_WORKER_LANGUAGES) {
  for (const type of Object.values(WORKER_PRIORITY_ALERT_TYPES)) {
    const copy = getWorkerPriorityAlertCopy(language, type);
    for (const key of REQUIRED) {
      if (!String(copy?.[key] || "").trim()) {
        failures.push(`${language}:${type}:${key}`);
      }
    }
    if ((type === "SITE_EXIT_DETECTED" || type === "SITE_EXIT_ESCALATED") && !String(copy?.requestPermission || "").trim()) {
      failures.push(`${language}:${type}:requestPermission`);
    }
  }
}

if (failures.length) {
  console.error("[Priority Localization] Missing copy:");
  failures.forEach((item) => console.error(` - ${item}`));
  process.exit(1);
}

console.log(`[Priority Localization] OK — ${SUPPORTED_WORKER_LANGUAGES.length} languages × ${Object.values(WORKER_PRIORITY_ALERT_TYPES).length} event types.`);
