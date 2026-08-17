import {
    getVerifiedExecutionSlotOptions,
} from "../../services/intelligence/verifiedExecutionSlot.service.js";

export async function getVerifiedExecutionSlotsController(req, res) {
    try {
        const data = await getVerifiedExecutionSlotOptions({
            workOrderId: req.params.workOrderId,
        });

        return res.json({
            success: true,
            message: "Verified execution slots fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to fetch execution slots.",
        });
    }
}