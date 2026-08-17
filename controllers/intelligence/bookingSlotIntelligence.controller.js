import {
    checkBookingSlotIntelligence,
} from "../../services/intelligence/bookingSlotIntelligence.service.js";

export async function checkBookingSlotController(req, res) {
    try {
        const { cityKey, dateKey } = req.query;

        if (!dateKey) {
            return res.status(400).json({
                success: false,
                message: "dateKey is required.",
            });
        }

        const data = await checkBookingSlotIntelligence({
            cityKey,
            dateKey,
        });

        return res.json({
            success: true,
            message: "Booking slot intelligence fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to check slot intelligence.",
        });
    }
}