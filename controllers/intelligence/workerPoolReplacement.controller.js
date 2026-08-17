import {
    optimizeWorkerPool,
    optimizeWorkerPoolRole,
} from "../../services/intelligence/workerPoolReplacement.service.js";

export const dryRunPoolOptimization = async (req, res) => {
    try {
        const { poolId } = req.params;

        const result = await optimizeWorkerPool({
            poolId,
            dryRun: true,
        });

        return res.json({
            success: true,
            message: "Pool optimization dry run completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_REPLACEMENT][DRY_RUN_POOL]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run pool optimization dry run",
        });
    }
};

export const runPoolOptimization = async (req, res) => {
    try {
        const { poolId } = req.params;

        const result = await optimizeWorkerPool({
            poolId,
            dryRun: false,
        });

        return res.json({
            success: true,
            message: "Pool optimization completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_REPLACEMENT][RUN_POOL]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run pool optimization",
        });
    }
};

export const dryRunRoleOptimization = async (req, res) => {
    try {
        const { poolId, roleKey } = req.params;

        const result = await optimizeWorkerPoolRole({
            poolId,
            roleKey,
            dryRun: true,
        });

        return res.json({
            success: true,
            message: "Role optimization dry run completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_REPLACEMENT][DRY_RUN_ROLE]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run role optimization dry run",
        });
    }
};

export const runRoleOptimization = async (req, res) => {
    try {
        const { poolId, roleKey } = req.params;

        const result = await optimizeWorkerPoolRole({
            poolId,
            roleKey,
            dryRun: false,
        });

        return res.json({
            success: true,
            message: "Role optimization completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_REPLACEMENT][RUN_ROLE]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run role optimization",
        });
    }
};