import { getAutomaticAvailableSlots } from "../services/slotAvailabilityService.js";

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

/**
 * GET /api/client/slots/available
 */
export async function getAvailableWorkSlots(req, res) {
    try {
        const {
            categoryId,
            workTypeId,
            siteLat,
            siteLng,
            preferredSupervisorId,
            days = 7,
        } = req.query;

        if (!categoryId) {
            return res.status(400).json({
                success: false,
                message: "categoryId is required",
            });
        }

        const data = await getAutomaticAvailableSlots({
            categoryId,
            workTypeId,
            siteLat,
            siteLng,
            preferredSupervisorId,
            days,
        });

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch available slots");
    }
}