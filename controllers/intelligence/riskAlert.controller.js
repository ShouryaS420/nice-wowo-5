import RiskAlert
    from "../../models/intelligence/RiskAlert.js";

import {
    scanAllRisks,
}
    from "../../services/intelligence/riskScanner.service.js";

export async function scanRiskController(
    req,
    res
) {
    try {
        await scanAllRisks();

        return res.json({
            success: true,
            message:
                "Risk scan completed.",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}

export async function getRiskAlertsController(
    req,
    res
) {
    try {
        const alerts =
            await RiskAlert.find({
                isResolved: false,
            })
                .sort({
                    createdAt: -1,
                })
                .lean();

        return res.json({
            success: true,
            data: alerts,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message:
                error.message,
        });
    }
}