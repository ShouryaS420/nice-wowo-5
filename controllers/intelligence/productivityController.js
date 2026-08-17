import {
    recalculateSupervisorProductivity,
    upsertWorkerProductivityLog,
} from "../../services/intelligence/productivityEngine.service.js";
import WorkerProductivityLog from "../../models/intelligence/WorkerProductivityLog.js";
import SupervisorProductivityLog from "../../models/intelligence/SupervisorProductivityLog.js";

export async function submitWorkerProductivityController(req, res) {
    try {
        const { workerJobId } = req.params;

        const data = await upsertWorkerProductivityLog({
            workerJobId,
            ...req.body,
        });

        await recalculateSupervisorProductivity({
            workOrderId: data.workOrderId,
            dateKey: data.dateKey,
        });

        return res.status(201).json({
            success: true,
            message: "Worker productivity saved.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to save worker productivity.",
        });
    }
}

export async function getWorkOrderProductivityController(req, res) {
    try {
        const { workOrderId } = req.params;

        const [workerLogs, supervisorLogs] = await Promise.all([
            WorkerProductivityLog.find({ workOrderId })
                .sort({ dateKey: -1, createdAt: -1 })
                .lean(),

            SupervisorProductivityLog.find({ workOrderId })
                .sort({ dateKey: -1 })
                .lean(),
        ]);

        return res.json({
            success: true,
            data: {
                workerLogs,
                supervisorLogs,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch productivity.",
        });
    }
}