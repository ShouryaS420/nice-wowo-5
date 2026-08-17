import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";

export async function joinWorkOrderPool(
    req,
    res
) {
    try {
        const workerId =
            req.vendorUser._id;

        const {
            workOrderId,
            roleKey,
            tradeKey,
        } = req.body;

        const participation =
            await WorkerPoolParticipation.findOneAndUpdate(
                {
                    workOrderId,
                    workerId,
                },
                {
                    $setOnInsert: {
                        workOrderId,
                        workerId,
                        roleKey,
                        tradeKey,
                    },
                },
                {
                    upsert: true,
                    new: true,
                }
            );

        return res.json({
            success: true,
            data: participation,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}