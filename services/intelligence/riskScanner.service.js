import WorkOrder from "../../models/workOrder/WorkOrder.js";

import {
    detectWorkerShortageRisk,
    detectPackageDelayRisk,
    detectSupervisorRisk,
    detectDemandSurgeRisk,
} from "./riskEngine.service.js";

export async function scanAllRisks() {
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

    for (const order of workOrders) {
        await detectWorkerShortageRisk(
            order._id
        );

        await detectPackageDelayRisk(
            order._id
        );

        await detectSupervisorRisk(
            order._id
        );
    }

    await detectDemandSurgeRisk(
        "PUNE"
    );

    await detectDemandSurgeRisk(
        "PCMC"
    );

    await detectDemandSurgeRisk(
        "MUMBAI"
    );
}