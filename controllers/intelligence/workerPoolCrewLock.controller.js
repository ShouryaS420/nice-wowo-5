import {
    dryRunCrewLock,
    lockWorkerPoolCrew,
} from "../../services/intelligence/workerPoolCrewLock.service.js";

export const dryRunCrewLockController = async (req, res) => {
    try {
        const { poolId } = req.params;
        const { force } = req.query;

        const result = await dryRunCrewLock({
            poolId,
            force: force === "true",
        });

        return res.json({
            success: true,
            message: "Crew lock dry run completed",
            result,
        });
    } catch (error) {
        console.error("[CREW_LOCK][DRY_RUN]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run crew lock dry run",
            shortages: error.shortages || [],
        });
    }
};

export const lockCrewController = async (req, res) => {
    try {
        const { poolId } = req.params;
        const { force = false, runOptimization = true } = req.body || {};

        const result = await lockWorkerPoolCrew({
            poolId,
            force: Boolean(force),
            runOptimization: runOptimization !== false,
        });

        return res.json({
            success: true,
            message: "Crew locked successfully",
            result,
        });
    } catch (error) {
        console.error("[CREW_LOCK][LOCK]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to lock crew",
            shortages: error.shortages || [],
        });
    }
};