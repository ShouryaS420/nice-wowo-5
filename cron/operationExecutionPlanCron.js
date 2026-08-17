import cron from "node-cron";
import { runPendingExecutionPlanJob } from "../services/operations/operationExecutionPlan.service.js";

let started = false;
let running = false;

async function run(source = "schedule") {
    if (running) return;
    running = true;
    try {
        const summary = await runPendingExecutionPlanJob({ source, limit: 25 });
        if (summary.checked || summary.ready || summary.failed) {
            console.log(
                `[operation-execution-plan] source=${source} checked=${summary.checked} ready=${summary.ready} waiting=${summary.waiting} failed=${summary.failed}`
            );
            for (const detail of summary.details || []) {
                if (detail.error) {
                    console.log(
                        `[operation-execution-plan][detail] workOrderId=${detail.workOrderId} poolId=${detail.poolId || ""} status=${detail.status} error=${detail.error}`
                    );
                }
            }
        }
    } catch (error) {
        console.error("[operation-execution-plan] error:", error?.stack || error?.message || error);
    } finally {
        running = false;
    }
}

export function initOperationExecutionPlanCron() {
    if (started) return;
    started = true;

    setTimeout(() => run("boot"), 5000);
    cron.schedule("*/60 * * * * *", () => run("schedule"));

    console.log("[operation-execution-plan] cron initialized");
}
