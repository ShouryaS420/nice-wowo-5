import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkOrderProgress from "../../models/intelligence/WorkOrderProgress.js";
import WorkOrder from "../../models/workOrder/WorkOrder.js";

export async function recalculateWorkOrderProgress(
    workOrderId
) {
    const plan =
        await WorkerRequirementPlan.findOne({
            workOrderId,
            isActive: true,
        }).lean();

    if (!plan) {
        return null;
    }

    const jobs =
        await WorkerJob.find({
            workOrderId,
            isActive: true,
        }).lean();

    const totalWorkersRequired =
        plan.summary
            ?.totalWorkersRequired || 0;

    const totalWorkersAssigned =
        jobs.length;

    const totalWorkersCompleted =
        jobs.filter(
            (j) =>
                j.status ===
                "WORK_COMPLETED"
        ).length;

    let progressPercent = 0;

    if (
        totalWorkersRequired > 0
    ) {
        progressPercent =
            Math.round(
                (totalWorkersCompleted /
                    totalWorkersRequired) *
                100
            );
    }

    const status =
        progressPercent >= 100
            ? "COMPLETED"
            : totalWorkersAssigned > 0
                ? "IN_PROGRESS"
                : "NOT_STARTED";

    const progress =
        await WorkOrderProgress.findOneAndUpdate(
            {
                workOrderId,
            },
            {
                workOrderId,

                totalWorkersRequired,

                totalWorkersAssigned,

                totalWorkersCompleted,

                progressPercent,

                status,

                lastCalculatedAt:
                    new Date(),
            },
            {
                upsert: true,
                new: true,
            }
        );

    if (progressPercent >= 100) {
        await WorkOrder.updateOne(
            {
                _id: workOrderId,
            },
            {
                status: "COMPLETED",
            }
        );
    }
    else if (
        totalWorkersAssigned > 0
    ) {
        await WorkOrder.updateOne(
            {
                _id: workOrderId,
            },
            {
                status: "IN_PROGRESS",
            }
        );
    }

    return progress;
}