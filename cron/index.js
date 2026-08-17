import cron from "node-cron";
import {
    assignReadyByCreationDelay,
    resetVendorDailyCounters,
} from "../services/assignmentService.js";
import {
    processSiteVisitNotifications,
    processSiteVisitStepReminders,
    processSiteVisitExpiry,
    processSiteVisitRecoverySends,
} from "../services/siteVisitNotificationService.js";
import { initAttendanceNotificationCron } from "./attendanceNotificationCron.js";
import { initCheckInReminderCron } from "./checkInReminderCron.js";
import { initCheckOutReminderCron } from "./checkOutReminderCron.js";
import { initWorkerPoolAutoCrewLockCron } from "./workerPoolAutoCrewLockCron.js";
import { initWorkerLunchReminderCron } from "./workerLunchReminderCron.js";
import { initWorkerJobAttendanceLocationBackfillCron } from "./workerJobAttendanceLocationBackfillCron.js";
import { initOperationExecutionPlanCron } from "./operationExecutionPlanCron.js";
import { initWorkerPriorityAlertCron } from "./workerPriorityAlertCron.js";

let initialized = false;

export function initCron() {
    if (initialized) {
        console.log("[cron] Schedulers already initialized");
        return;
    }

    initialized = true;

    cron.schedule("*/15 * * * * *", async () => {
        try {
            const r = await processSiteVisitNotifications();
            if (r.welcomeSent || r.reconSent || r.welcomeFailed || r.reconFailed) {
                console.log(
                    `[cron] WhatsApp initial: welcome=${r.welcomeSent}, recon=${r.reconSent}, wFail=${r.welcomeFailed}, rFail=${r.reconFailed}`
                );
            }

            const rr = await processSiteVisitStepReminders();
            if (rr.sent || rr.skipped) {
                console.log(`[cron] WhatsApp reminders: sent=${rr.sent}, skipped=${rr.skipped}`);
            }

            const rec = await processSiteVisitRecoverySends();
            if (rec.sent || rec.fixed) {
                console.log(`[cron] WhatsApp recovery: sent=${rec.sent}, fixed=${rec.fixed}`);
            }

            const n = await assignReadyByCreationDelay();
            if (n > 0) {
                console.log(`[cron] Assigned ${n} site visit(s) via round-robin`);
            }
        } catch (err) {
            console.error("[cron] error:", err?.message || err);
        }
    });

    cron.schedule("30 18 * * *", async () => {
        try {
            await resetVendorDailyCounters();
            console.log("[cron] Vendor assignedToday reset");
        } catch (err) {
            console.error("[cron] resetVendorDailyCounters error:", err?.message || err);
        }
    });

    cron.schedule("0 */2 * * *", async () => {
        try {
            const ex = await processSiteVisitExpiry();
            if (ex.expired) console.log(`[cron] SiteVisit expired: ${ex.expired}`);
        } catch (err) {
            console.error("[cron] processSiteVisitExpiry error:", err?.message || err);
        }
    });

    initAttendanceNotificationCron();
    initCheckInReminderCron();
    initCheckOutReminderCron();
    initWorkerPoolAutoCrewLockCron();
    initWorkerLunchReminderCron();
    initWorkerJobAttendanceLocationBackfillCron();
    initOperationExecutionPlanCron();
    initWorkerPriorityAlertCron();

    console.log("[cron] Schedulers initialized");
}