import {
    lockExecutionSlot,
} from "../../services/intelligence/slotLock.service.js";

function getClientId(req) {
    return (
        req.client?._id ||
        req.user?._id ||
        null
    );
}

export async function lockExecutionSlotController(
    req,
    res
) {
    try {
        const clientId =
            getClientId(req);

        const lock =
            await lockExecutionSlot({
                workOrderId:
                    req.body.workOrderId,

                clientId,

                paymentId:
                    req.body.paymentId,

                slot:
                    req.body.slot,
            });

        return res.json({
            success: true,
            message:
                "Execution slot locked.",
            data: lock,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message:
                error.message,
        });
    }
}