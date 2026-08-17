import {
    buildExecutionStationGroups,
    getExecutionStationGroups,
} from "../../services/operations/executionStationGrouping.service.js";

function boolFromQuery(value) {
    return String(value || "").toLowerCase() === "true" || String(value || "") === "1";
}

export async function previewExecutionStationGroups(req, res) {
    try {
        const result = await buildExecutionStationGroups({
            workOrderId: req.query.workOrderId || req.params.workOrderId,
            poolId: req.query.poolId || req.params.poolId,
            persist: false,
        });

        return res.json(result);
    } catch (error) {
        console.error("[OPS][STATION_GROUPS][PREVIEW]", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to preview station groups.",
        });
    }
}

export async function createExecutionStationGroups(req, res) {
    try {
        const result = await buildExecutionStationGroups({
            workOrderId: req.body.workOrderId || req.query.workOrderId || req.params.workOrderId,
            poolId: req.body.poolId || req.query.poolId || req.params.poolId,
            persist: true,
        });

        return res.json(result);
    } catch (error) {
        console.error("[OPS][STATION_GROUPS][CREATE]", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to create station groups.",
        });
    }
}

export async function listExecutionStationGroups(req, res) {
    try {
        const rebuild = boolFromQuery(req.query.rebuild);

        if (rebuild) {
            const result = await buildExecutionStationGroups({
                workOrderId: req.query.workOrderId || req.params.workOrderId,
                poolId: req.query.poolId || req.params.poolId,
                persist: true,
            });
            return res.json(result);
        }

        const result = await getExecutionStationGroups({
            workOrderId: req.query.workOrderId || req.params.workOrderId,
            poolId: req.query.poolId || req.params.poolId,
        });

        return res.json(result);
    } catch (error) {
        console.error("[OPS][STATION_GROUPS][LIST]", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to load station groups.",
        });
    }
}
