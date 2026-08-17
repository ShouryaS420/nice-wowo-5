import cron from "node-cron";
import { runTodayExecutionTaskGuaranteeJob } from "../services/operations/executionTaskGuarantee.service.js";

const IST_TIMEZONE = "Asia/Kolkata";

let executionTaskGuaranteeCronRegistered = false;
let executionTaskGuaranteeBootRunStarted = false;

async function runExecutionTaskGuaranteeSafely({ source, limit = 50 } = {}) {
    const startedAt = new Date();

    try {
        console.log(`[OPS-13C] execution task guarantee started`, {
            source,
            limit,
            startedAt,
        });

        const result = await runTodayExecutionTaskGuaranteeJob({
            source,
            limit,
        });

        console.log(`[OPS-13C] execution task guarantee completed`, {
            source,
            checked: result?.checked || 0,
            ready: result?.ready || 0,
            attention: result?.attention || 0,
            failed: result?.failed || 0,
        });

        return result;
    } catch (error) {
        console.error(`[OPS-13C] execution task guarantee failed`, {
            source,
            message: error?.message,
            stack: error?.stack,
        });
        return null;
    }
}

function shouldDisableCron() {
    return String(process.env.DISABLE_OPS_13C_CRON || "")
        .trim()
        .toLowerCase() === "true";
}

export function registerExecutionTaskGuaranteeCronJobs() {
    if (executionTaskGuaranteeCronRegistered) return;
    executionTaskGuaranteeCronRegistered = true;

    if (shouldDisableCron()) {
        console.log("[OPS-13C] execution task guarantee cron disabled by DISABLE_OPS_13C_CRON=true");
        return;
    }

    /**
     * Main morning creation/repair job.
     * Runs every day before station workers usually start getting ready.
     */
    cron.schedule(
        "15 5 * * *",
        () => runExecutionTaskGuaranteeSafely({
            source: "daily-5-15-ist-cron",
            limit: 100,
        }),
        { timezone: IST_TIMEZONE }
    );

    /**
     * Morning recovery job.
     * If remaining payment, station grouping, transport trip creation, or supervisor report creation
     * happened late or failed once, this repairs missing role tasks repeatedly during morning ops.
     */
    cron.schedule(
        "*/30 6-12 * * *",
        () => runExecutionTaskGuaranteeSafely({
            source: "morning-6-to-12-recovery-cron",
            limit: 100,
        }),
        { timezone: IST_TIMEZONE }
    );

    console.log("[OPS-13C] execution task guarantee cron registered", {
        timezone: IST_TIMEZONE,
        daily: "15 5 * * *",
        recovery: "*/30 6-12 * * *",
    });
}

/**
 * Run once shortly after server boot.
 * This helps same-day recovery when the backend is restarted after morning time
 * or when tasks were missing before cron time.
 */
export function runExecutionTaskGuaranteeOnBoot({ delayMs = 15000, limit = 100 } = {}) {
    if (executionTaskGuaranteeBootRunStarted || shouldDisableCron()) return;
    executionTaskGuaranteeBootRunStarted = true;

    setTimeout(() => {
        runExecutionTaskGuaranteeSafely({
            source: "server-boot-recovery",
            limit,
        });
    }, Math.max(0, Number(delayMs || 0)));
}

export { runExecutionTaskGuaranteeSafely };
