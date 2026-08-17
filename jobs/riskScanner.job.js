import cron from "node-cron";

import {
    scanAllRisks,
} from "../services/intelligence/riskScanner.service.js";

export function startRiskScannerJob() {
    cron.schedule(
        "*/20 * * * *",
        async () => {
            try {
                await scanAllRisks();

                console.log(
                    "[risk-engine] scan completed"
                );
            } catch (error) {
                console.log(
                    "[risk-engine]",
                    error.message
                );
            }
        }
    );
}