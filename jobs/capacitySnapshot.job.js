import cron from "node-cron";
import { rebuildFullCapacitySnapshot } from "../services/intelligence/capacityEngine.service.js";

let isRunning = false;

export async function runCapacitySnapshotJob() {
    if (isRunning) {
        return {
            success: false,
            skipped: true,
            message: "Capacity snapshot job already running.",
        };
    }

    try {
        isRunning = true;

        const result = await rebuildFullCapacitySnapshot();

        console.log("[capacity] snapshot rebuilt:", {
            workers: result?.workerResult?.snapshotsCreated || 0,
            zones: result?.zoneResult?.zonesUpdated || 0,
        });

        return result;
    } catch (error) {
        console.log("[capacity] snapshot job error:", error.message);

        return {
            success: false,
            message: error.message,
        };
    } finally {
        isRunning = false;
    }
}

export function startCapacitySnapshotJob() {
    cron.schedule("*/10 * * * *", async () => {
        await runCapacitySnapshotJob();
    });

    console.log("[capacity] snapshot job scheduled every 10 minutes");
}