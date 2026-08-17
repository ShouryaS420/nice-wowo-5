import cron from "node-cron";
import { scanAndAssignPendingWorkOrders } from "../services/workOrderAssignmentScannerService.js";

let isRunning = false;

export const startWorkOrderAssignmentCron = () => {
    cron.schedule("* * * * *", async () => {
        if (isRunning) return;

        try {
            isRunning = true;

            const result = await scanAndAssignPendingWorkOrders();

            if (result.picked > 0) {
                console.log("Work order assignment cron:", result);
            }
        } catch (error) {
            console.error("Work order assignment cron error:", error.message);
        } finally {
            isRunning = false;
        }
    });

    console.log("Work order assignment cron started.");
};