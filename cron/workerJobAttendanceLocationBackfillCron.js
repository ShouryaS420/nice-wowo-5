import cron from "node-cron";
import { runWorkerJobAttendanceLocationBackfill } from "../services/intelligence/workerJobAttendance.service.js";

let initialized = false;
let running = false;

function logBackfillDetails(result, source) {
    const details = Array.isArray(result?.details) ? result.details : [];
    const important = details.filter((item) => {
        if (!item) return false;
        if (item.error) return true;
        if (item.success === false) return true;
        if (item.repaired) return true;
        return false;
    });

    if (!important.length) return;

    console.log(
        `[worker-job-location-backfill] source=${source} details=${important.length}`
    );

    for (const item of important.slice(0, 20)) {
        const status = item.error ? "failed" : item.repaired ? "repaired" : "skipped";
        console.log(
            `[worker-job-location-backfill][detail] status=${status} workerJobId=${item.workerJobId || ""} poolId=${item.poolId || ""} locationId=${item.locationId || ""} reason=${item.error || item.reason || ""} coordinateSource=${item.coordinateSource || ""}`
        );
        if (item.stack) console.error(item.stack);
    }
}

export function initWorkerJobAttendanceLocationBackfillCron() {
    if (initialized) {
        console.log("[worker-job-location-backfill] Cron already initialized");
        return;
    }

    initialized = true;

    async function runOnce(source = "schedule") {
        if (running) return;

        running = true;

        try {
            const result = await runWorkerJobAttendanceLocationBackfill({ limit: 100 });

            console.log(
                `[worker-job-location-backfill] source=${source} checked=${result.checked} repaired=${result.repaired} createdLocations=${result.createdLocations} skipped=${result.skipped} failed=${result.failed} cleanupDisabled=${result.cleanup?.disabledLocations || 0} cleanupUnlinked=${result.cleanup?.unlinkedWorkerJobs || 0}`
            );
            logBackfillDetails(result, source);
        } catch (err) {
            console.error("[worker-job-location-backfill] error:", err?.message || err);
            if (err?.stack) console.error(err.stack);
        } finally {
            running = false;
        }
    }

    cron.schedule("*/60 * * * * *", () => runOnce("schedule"));

    setTimeout(() => runOnce("boot"), 8000);

    console.log("[worker-job-location-backfill] Cron scheduled every 60 seconds");
}
