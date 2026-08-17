import cron from "node-cron";
import { processCheckInReadinessAlerts } from "../services/priorityAlerts/checkInReadinessAlert.service.js";
import { processCheckoutDueAlerts } from "../services/priorityAlerts/checkoutDueAlert.service.js";
import { processCheckoutOverdueAlerts } from "../services/priorityAlerts/checkoutOverdueAlert.service.js";
import { getWorkerPriorityAlertSettings } from "../services/priorityAlerts/workerPriorityAlertSettings.service.js";
import { reconcileWorkerJobAlerts } from "../services/realtime/workerJobAlertRecovery.service.js";
import { processSiteExitIncidentEscalations } from "../services/sitePresence/workerSiteExitIncident.service.js";
import { reconcileSiteExitRuntime } from "../services/sitePresence/workerSiteExitRecovery.service.js";

let started = false;
let running = false;

export async function runWorkerPriorityAlertSchedulerOnce(reason = "manual") {
  if (running) return { skipped: true, reason: "ALREADY_RUNNING" };
  running = true;
  try {
    const settings = await getWorkerPriorityAlertSettings();
    if (!settings.enabled) return { skipped: true, reason: "DISABLED_BY_ADMIN" };
    const readiness = settings.events?.CHECKIN_READINESS_DUE?.enabled === false ? {sent:0,failed:0,skipped:1,reason:"DISABLED"} : await processCheckInReadinessAlerts();
    const checkoutDue = settings.events?.CHECKOUT_DUE?.enabled === false ? {sent:0,failed:0,skipped:1,reason:"DISABLED"} : await processCheckoutDueAlerts();
    const checkoutOverdue = settings.events?.CHECKOUT_OVERDUE?.enabled === false ? {sent:0,failed:0,skipped:1,exhausted:0,reason:"DISABLED"} : await processCheckoutOverdueAlerts();
    const jobRecovery = await reconcileWorkerJobAlerts();
    const siteExitEscalations = await processSiteExitIncidentEscalations();
    const siteExitRecovery = await reconcileSiteExitRuntime();
    if (
      readiness.sent || readiness.failed ||
      checkoutDue.sent || checkoutDue.failed ||
      checkoutOverdue.sent || checkoutOverdue.failed
    ) {
      console.log(
        `[Worker Alert Scheduler] reason=${reason} ` +
        `checkin-readiness sent=${readiness.sent} failed=${readiness.failed} skipped=${readiness.skipped}; ` +
        `checkout-due sent=${checkoutDue.sent} failed=${checkoutDue.failed} skipped=${checkoutDue.skipped}; ` +
        `checkout-overdue sent=${checkoutOverdue.sent} failed=${checkoutOverdue.failed} ` +
        `skipped=${checkoutOverdue.skipped} exhausted=${checkoutOverdue.exhausted}`
      );
    }
    return { skipped: false, readiness, checkoutDue, checkoutOverdue, jobRecovery, siteExitEscalations, siteExitRecovery };
  } finally {
    running = false;
  }
}

export function initWorkerPriorityAlertCron() {
  if (started) return;
  started = true;
  if (String(process.env.WORKER_ALERT_SCHEDULER_ENABLED || "true").toLowerCase() === "false") {
    console.log("[Worker Alert Scheduler] disabled");
    return;
  }
  const expression = process.env.WORKER_ALERT_SCHEDULER_CRON || "*/30 * * * * *";
  cron.schedule(expression, () => {
    runWorkerPriorityAlertSchedulerOnce("schedule").catch((error) => {
      console.error("[Worker Alert Scheduler] failed:", error?.message || error);
    });
  });
  console.log(`[Worker Alert Scheduler] initialized (${expression})`);
}
