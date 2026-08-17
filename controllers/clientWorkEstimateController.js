import WorkEstimate from "../models/workOrder/WorkEstimate.js";
import { calculateWorkEstimatePricing } from "../services/pricing/workPricingService.js";
import { generateExecutionPlan } from "../services/executionEngine/index.js";

function getClientId(req) {
    return req.client?._id || req.user?._id || req.body.clientId;
}

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

function buildValidUntil(minutes = 30) {
    const date = new Date();
    date.setMinutes(date.getMinutes() + minutes);
    return date;
}

function normalizeMeasurements(measurements = []) {
    if (!Array.isArray(measurements)) return [];

    return measurements.map((item) => ({
        key: String(item.key || "").trim(),
        label: String(item.label || item.key || "").trim(),
        value: item.value,
        unit: String(item.unit || "").trim(),
    }));
}

/**
 * POST /api/client/work-estimates
 */
export async function createClientWorkEstimate(req, res) {
    try {
        const clientId = getClientId(req);

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required",
            });
        }

        const {
            categoryId,
            workTypeId,
            serviceMode = "LABOUR_ONLY",
            urgencyType = "NORMAL",
            measurements = [],
            selectedOptionValues = {},
        } = req.body;

        if (!categoryId || !workTypeId) {
            return res.status(400).json({
                success: false,
                message: "categoryId and workTypeId are required",
            });
        }

        const normalizedMeasurements = normalizeMeasurements(measurements);

        const result = await calculateWorkEstimatePricing({
            categoryId,
            workTypeId,
            serviceMode,
            urgencyType,
            measurements: normalizedMeasurements,
            selectedOptionValues,
        });

        const executionPlan = generateExecutionPlan({
            category: result.category,
            workType: result.workType,
            pricing: result.pricing,
            selectedOptions: result.selectedOptions,
            measurements: normalizedMeasurements,
            serviceMode,
            urgencyType,
        });

        const validUntil = buildValidUntil(30);

        const estimate = await WorkEstimate.create({
            clientId,
            categoryId,
            workTypeId,
            rateCardId: result.rateCard?._id || null,
            serviceMode,
            urgencyType,

            categorySnapshot: {
                name: result.category.name,
                slug: result.category.slug,
            },

            workTypeSnapshot: {
                title: result.workType.title,
                slug: result.workType.slug,
                unit: result.workType.unit,
            },

            measurements: normalizedMeasurements,
            selectedOptions: result.selectedOptions,
            pricing: result.pricing,
            executionPlan,
            validUntil,
            status: "ACTIVE",
        });

        return res.status(201).json({
            success: true,
            message: "Estimate calculated",
            data: {
                estimateId: estimate._id,
                status: estimate.status,
                validUntil: estimate.validUntil,
                category: estimate.categorySnapshot,
                workType: estimate.workTypeSnapshot,
                measurements: estimate.measurements,
                selectedOptions: estimate.selectedOptions,
                pricing: estimate.pricing,
                executionPlan: estimate.executionPlan,
            },
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to calculate estimate");
    }
}

/**
 * GET /api/client/work-estimates/:estimateId
 */
export async function getClientWorkEstimate(req, res) {
    try {
        const clientId = getClientId(req);
        const { estimateId } = req.params;

        const estimate = await WorkEstimate.findOne({
            _id: estimateId,
            clientId,
        }).lean();

        if (!estimate) {
            return res.status(404).json({
                success: false,
                message: "Estimate not found",
            });
        }

        const now = new Date();
        const isExpired =
            estimate.status === "ACTIVE" && new Date(estimate.validUntil) < now;

        if (isExpired) {
            await WorkEstimate.findByIdAndUpdate(estimate._id, {
                status: "EXPIRED",
            });

            estimate.status = "EXPIRED";
        }

        return res.json({
            success: true,
            data: estimate,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch estimate");
    }
}

/**
 * GET /api/client/work-estimates
 */
export async function listClientWorkEstimates(req, res) {
    try {
        const clientId = getClientId(req);

        const estimates = await WorkEstimate.find({
            clientId,
        })
            .sort({ createdAt: -1 })
            .limit(20)
            .lean();

        return res.json({
            success: true,
            data: estimates,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch estimates");
    }
}