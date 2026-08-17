import cron from "node-cron";
import { runWorkerPoolAutoCrewLockJob } from "../services/intelligence/workerPoolAutoCrewLock.service.js";

let initialized = false;
let running = false;

export function initWorkerPoolAutoCrewLockCron() {
    if (initialized) {
        console.log("[worker-pool-auto-lock] Cron already initialized");
        return;
    }

    initialized = true;

    async function runOnce(source = "schedule") {
        if (running) return;

        running = true;

        try {
            const result = await runWorkerPoolAutoCrewLockJob({ limit: 25 });

            if (result.locked || result.failed) {
                console.log(
                    `[worker-pool-auto-lock] source=${source} checked=${result.checked} locked=${result.locked} skipped=${result.skipped} failed=${result.failed}`
                );
            }
        } catch (err) {
            console.error("[worker-pool-auto-lock] error:", err?.message || err);
        } finally {
            running = false;
        }
    }

    cron.schedule("*/30 * * * * *", () => runOnce("schedule"));

    setTimeout(() => runOnce("boot"), 5000);

    console.log("[worker-pool-auto-lock] Cron scheduled every 30 seconds");
}
