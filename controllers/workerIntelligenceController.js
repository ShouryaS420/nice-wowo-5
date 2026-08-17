import {
    ensureWorkerIntelligenceProfile,
    syncApprovedWorkersIntelligence,
} from "../services/intelligence/workerIntelligenceBootstrapService.js";

export async function syncOneWorkerIntelligence(req, res) {
    try {
        const { workerId } = req.params;

        const data = await ensureWorkerIntelligenceProfile(workerId);

        return res.json({
            success: true,
            message: "Worker intelligence profile synced.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to sync worker intelligence.",
        });
    }
}

export async function syncApprovedWorkers(req, res) {
    try {
        const limit = Number(req.query.limit || 200);

        const data = await syncApprovedWorkersIntelligence({ limit });

        return res.json({
            success: true,
            message: "Approved workers intelligence sync completed.",
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to sync workers intelligence.",
        });
    }
}