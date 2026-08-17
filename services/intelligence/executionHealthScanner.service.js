import WorkOrder from "../../models/workOrder/WorkOrder.js";

import {
    calculateExecutionHealthScore,
} from "./executionHealthEngine.service.js";

export async function scanExecutionHealthScores() {
    const workOrders =
        await WorkOrder.find({
            status: {
                $in: [
                    "READY_FOR_WORKER_ASSIGNMENT",
                    "WORKER_ASSIGNMENT_IN_PROGRESS",
                    "IN_PROGRESS",
                ],
            },
        }).lean();

    for (const workOrder of workOrders) {
        await calculateExecutionHealthScore(
            workOrder._id
        );
    }
}