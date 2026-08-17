import {
    getClientExecutionIntelligence,
} from "../../services/intelligence/clientExecutionIntelligence.service.js";

function getClientId(req) {
    return (
        req.client?._id ||
        req.client?.id ||
        req.user?._id ||
        req.user?.id ||
        null
    );
}

export async function getClientExecutionIntelligenceController(req, res) {
    try {
        const clientId = getClientId(req);

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required.",
            });
        }

        const data = await getClientExecutionIntelligence({
            workOrderId: req.params.workOrderId,
            clientId,
        });

        return res.json({
            success: true,
            message: "Client execution intelligence fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message:
                error.message || "Unable to fetch execution intelligence.",
        });
    }
}