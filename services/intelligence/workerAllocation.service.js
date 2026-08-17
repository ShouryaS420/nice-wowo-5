import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerAllocation from "../../models/intelligence/WorkerAllocation.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import {
    createWorkerJobFromAllocation,
}
    from "./workerJob.service.js";

export async function allocateWorker({
    participationId,
}) {
    const participation =
        await WorkerPoolParticipation.findById(
            participationId
        );

    if (!participation) {
        throw new Error("Participation not found");
    }

    if (participation.status === "ALLOCATED") {
        return participation;
    }

    if (!["SHORTLISTED", "JOINED"].includes(participation.status)) {
        const error = new Error("Only joined or shortlisted workers can be allocated.");
        error.statusCode = 400;
        throw error;
    }

    const allocation =
        await WorkerAllocation.findOneAndUpdate(
            {
                participationId,
            },
            {
                $setOnInsert: {
                    workOrderId:
                        participation.workOrderId,

                    poolId:
                        participation.poolId,

                    participationId,

                    workerId:
                        participation.workerId,

                    roleKey:
                        participation.roleKey,
                },
            },
            {
                upsert: true,
                new: true,
            }
        );

    participation.status = "ALLOCATED";
    await participation.save();

    await WorkerAvailability.updateOne(
        {
            workerId:
                participation.workerId,
        },
        {
            $inc: {
                activeAssignmentCount: 1,
            },

            $set: {
                currentStatus: "BOOKED",
            },
        }
    );

    await WorkerRequirementPlan.updateOne(
        {
            workOrderId:
                participation.workOrderId,

            "roles.roleKey":
                participation.roleKey,
        },
        {
            $inc: {
                "roles.$.filledWorkers": 1,
            },
            $set: {
                "roles.$.status":
                    "FILLED",
            },
        }
    );

    await createWorkerJobFromAllocation(
        allocation._id
    );

    return allocation;
}