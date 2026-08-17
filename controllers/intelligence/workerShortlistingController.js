import {
    getShortlistedWorkersForPool,
    shortlistWorkersForPool,
} from "../../services/intelligence/workerShortlisting.service.js";

export async function shortlistWorkersController(req, res) {
    try {
        const { poolId } = req.params;

        const data = await shortlistWorkersForPool({
            poolId,
            mode: "SYSTEM",
        });

        const io = req.app.get("io");

        if (io) {
            io.emit("workerPool:shortlisted", {
                poolId,
                shortlistedCount: data.shortlistedCount,
                updatedAt: new Date(),
            });
        }

        return res.json({
            success: true,
            message: "Workers shortlisted successfully.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to shortlist workers.",
        });
    }
}

export async function getShortlistedWorkersController(req, res) {
    try {
        const { poolId } = req.params;

        const data = await getShortlistedWorkersForPool({ poolId });

        return res.json({
            success: true,
            message: "Shortlisted workers fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to fetch shortlisted workers.",
        });
    }
}