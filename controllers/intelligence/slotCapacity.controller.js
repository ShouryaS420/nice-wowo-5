import SlotCapacitySnapshot
    from "../../models/intelligence/SlotCapacitySnapshot.js";

import {
    recalculateSlotCapacity,
}
    from "../../services/intelligence/slotCapacityEngine.service.js";

export async function recalculateCapacityController(
    req,
    res
) {
    try {
        const data =
            await recalculateSlotCapacity(
                req.params.cityKey,
                req.params.dateKey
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

export async function getCapacityController(
    req,
    res
) {
    try {
        const data =
            await SlotCapacitySnapshot.findOne({
                cityKey:
                    req.params.cityKey,

                dateKey:
                    req.params.dateKey,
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