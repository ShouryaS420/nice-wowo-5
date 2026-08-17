import cron from "node-cron";
import {
    generateDefaultDemandForecasts,
} from "../services/intelligence/demandForecastEngine.service.js";

let isRunning = false;

export async function runDemandForecastJob() {
    if (isRunning) {
        return {
            success: false,
            skipped: true,
            message: "Demand forecast job already running.",
        };
    }

    try {
        isRunning = true;

        const results = await generateDefaultDemandForecasts();

        console.log("[demand-forecast] snapshots generated:", results.length);

        return {
            success: true,
            count: results.length,
        };
    } catch (error) {
        console.log("[demand-forecast] job error:", error.message);

        return {
            success: false,
            message: error.message,
        };
    } finally {
        isRunning = false;
    }
}

export function startDemandForecastJob() {
    cron.schedule("*/30 * * * *", async () => {
        await runDemandForecastJob();
    });

    console.log("[demand-forecast] job scheduled every 30 minutes");
}