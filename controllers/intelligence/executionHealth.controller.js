import ExecutionHealthScore
    from "../../models/intelligence/ExecutionHealthScore.js";

import {
    calculateExecutionHealthScore,
} from "../../services/intelligence/executionHealthEngine.service.js";

export async function recalculateHealthController(
    req,
    res
) {
    try {
        const data =
            await calculateExecutionHealthScore(
                req.params.workOrderId
            );

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}

export async function getHealthController(
    req,
    res
) {
    try {
        const data =
            await ExecutionHealthScore.findOne({
                workOrderId:
                    req.params.workOrderId,
            });

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}