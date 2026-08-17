import cron from "node-cron";

import {
    scanExecutionHealthScores,
} from "../services/intelligence/executionHealthScanner.service.js";

export function startExecutionHealthJob() {
    cron.schedule(
        "*/15 * * * *",
        async () => {
            try {
                await scanExecutionHealthScores();

                console.log(
                    "[execution-health] updated"
                );
            } catch (error) {
                console.log(
                    error.message
                );
            }
        }
    );
}