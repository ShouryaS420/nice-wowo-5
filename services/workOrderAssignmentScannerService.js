import WorkOrder from "../models/workOrder/WorkOrder.js";
import { assignSupervisorAndCreateVerificationTask } from "./workOrderAutoAssignmentService.js";

const ASSIGNMENT_BATCH_LIMIT = 10;

export const scanAndAssignPendingWorkOrders = async () => {
    const now = new Date();
    const staleAssigningBefore = new Date(Date.now() - 5 * 60 * 1000);

    // Recover stuck ASSIGNING records
    await WorkOrder.updateMany(
        {
            "assignment.status": "ASSIGNING",
            "assignment.lastAttemptAt": { $lte: staleAssigningBefore },
        },
        {
            $set: {
                "assignment.status": "RETRY_PENDING",
                "assignment.failureReason": "Recovered from stale ASSIGNING lock.",
                "assignment.nextRetryAt": now,
            },
        }
    );

    const workOrders = await WorkOrder.find({
        status: "PLACED",
        paymentStatus: "TOKEN_PAID",
        "assignment.status": { $in: ["PENDING", "RETRY_PENDING"] },
        $or: [
            { "assignment.nextRetryAt": { $lte: now } },
            { "assignment.nextRetryAt": null },
            { "assignment.nextRetryAt": { $exists: false } },
        ],
    })
        .sort({ "assignment.nextRetryAt": 1, createdAt: 1 })
        .limit(ASSIGNMENT_BATCH_LIMIT)
        .select("_id assignment status paymentStatus");

    const results = [];

    for (const workOrder of workOrders) {
        const result = await assignSupervisorAndCreateVerificationTask({
            workOrderId: workOrder._id,
            triggerSource: "SYSTEM_RETRY",
        });

        results.push({
            workOrderId: workOrder._id,
            success: result.success,
            message: result.message,
        });
    }

    return {
        success: true,
        picked: workOrders.length,
        results,
    };
};