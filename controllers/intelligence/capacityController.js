import {
    getCapacityOverview,
    rebuildFullCapacitySnapshot,
} from "../../services/intelligence/capacityEngine.service.js";

import {
    getWorkOrderCapacitySummary,
} from "../../services/intelligence/workOrderCapacity.service.js";

export async function getCapacityOverviewController(req, res) {
    try {
        const data = await getCapacityOverview();

        return res.json({
            success: true,
            message: "Capacity overview fetched.",
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch capacity overview.",
        });
    }
}

export async function rebuildCapacityController(req, res) {
    try {
        const data = await rebuildFullCapacitySnapshot();

        return res.json({
            success: true,
            message: "Capacity snapshot rebuilt.",
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to rebuild capacity snapshot.",
        });
    }
}

export async function checkWorkOrderCapacityController(req, res) {
    try {
        const { workOrderId } = req.params;

        const data = await getWorkOrderCapacitySummary(workOrderId);

        return res.json({
            success: true,
            message: "Work order capacity checked.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to check work order capacity.",
        });
    }
}