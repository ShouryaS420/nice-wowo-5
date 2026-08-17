import {
    getAdminIntelligenceOverview,
} from "../../services/intelligence/adminIntelligenceDashboard.service.js";

export async function getAdminIntelligenceOverviewController(req, res) {
    try {
        const data = await getAdminIntelligenceOverview();

        return res.json({
            success: true,
            message: "Admin intelligence dashboard fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to fetch intelligence dashboard.",
        });
    }
}