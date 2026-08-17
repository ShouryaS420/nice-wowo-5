import cron from "node-cron";
import { sendWorkerJobLunchBreakReminders } from "../services/intelligence/workerLunchReminder.service.js";

let initialized = false;

export function initWorkerLunchReminderCron() {
    if (initialized) return;
    initialized = true;

    // IST lunch break ends at 14:00. Run a few times as a safety net.
    // NotificationLog cooldown/maxPerDay prevents duplicate reminders.
    cron.schedule(
        "0,5,10,15,20 14 * * *",
        async () => {
            try {
                const result = await sendWorkerJobLunchBreakReminders();
                if (result.sent || result.checked) {
                    console.log(
                        `[cron] Worker lunch reminders: checked=${result.checked}, sent=${result.sent}, skipped=${result.skipped}`
                    );
                }
            } catch (err) {
                console.error("[cron] Worker lunch reminder error:", err?.message || err);
            }
        },
        { timezone: "Asia/Kolkata" }
    );

    console.log("[cron] Worker lunch reminder scheduler initialized");
}
