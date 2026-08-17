import WorkerRequirementPlan from "../models/intelligence/WorkerRequirementPlan.js";
import {
    generateWorkerRequirementPlan,
} from "../services/intelligence/workerRequirementEngine.js";

export async function createWorkerRequirementPlan(req, res) {
    try {
        const { workOrderId } = req.params;

        const plan = await generateWorkerRequirementPlan({ workOrderId });

        return res.json({
            success: true,
            message: "Worker requirement plan generated.",
            data: plan,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to generate worker requirement plan.",
        });
    }
}

export async function getWorkerRequirementPlan(req, res) {
    try {
        const { workOrderId } = req.params;

        const plan = await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        }).lean();

        return res.json({
            success: true,
            data: plan || null,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch worker requirement plan.",
        });
    }
}