import WorkEstimate from "../models/workOrder/WorkEstimate.js";
import WorkOrder from "../models/workOrder/WorkOrder.js";
import { buildExecutionSnapshotsFromEstimate, buildWorkItemExecutionSnapshot } from "../services/workOrderSnapshot.service.js";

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

function pad(num, size = 5) {
    return String(num).padStart(size, "0");
}

async function generateWorkOrderNo() {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, "0");
    const d = String(today.getDate()).padStart(2, "0");

    const prefix = `WO-${y}${m}${d}`;

    const count = await WorkOrder.countDocuments({
        workOrderNo: { $regex: `^${prefix}` },
    });

    return `${prefix}-${pad(count + 1)}`;
}

function normalizeAddress(address = {}) {
    return {
        label: String(address.label || "").trim(),
        fullAddress: String(address.fullAddress || address.address || "").trim(),
        landmark: String(address.landmark || "").trim(),
        city: String(address.city || "").trim(),
        pincode: String(address.pincode || "").trim(),
        latitude:
            address.latitude === undefined || address.latitude === null
                ? null
                : Number(address.latitude),
        longitude:
            address.longitude === undefined || address.longitude === null
                ? null
                : Number(address.longitude),
    };
}

function normalizeSlot(slot = {}) {
    if (!slot || Object.keys(slot).length === 0) return null;

    return {
        date: slot.date ? new Date(slot.date) : null,
        dateLabel: String(slot.dateLabel || "").trim(),
        startTime: String(slot.startTime || "").trim(),
        endTime: String(slot.endTime || "").trim(),
        display: String(slot.display || "").trim(),
    };
}

function validateSlot(slot) {
    if (!slot) return;

    if (!slot?.date || Number.isNaN(new Date(slot.date).getTime())) {
        const error = new Error("Valid slot date is required");
        error.statusCode = 400;
        throw error;
    }

    if (!slot.startTime || !slot.endTime) {
        const error = new Error("Slot start time and end time are required");
        error.statusCode = 400;
        throw error;
    }
}

function validateAddress(address) {
    if (!address?.fullAddress) {
        const error = new Error("Site address is required");
        error.statusCode = 400;
        throw error;
    }

    if (address.latitude === null || address.longitude === null) {
        const error = new Error("Site latitude and longitude are required");
        error.statusCode = 400;
        throw error;
    }
}

/**
 * POST /api/client/work-orders
 */
export async function createClientWorkOrder(req, res) {
    try {
        const clientId = getClientId(req);

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required",
            });
        }

        const {
            estimateId,
            siteId = null,
            address,
            slot,
            paymentMethod = "MOCK",
            paymentRef = "",
            tokenAmount,
            notes = "",
            workItems = [],
            pricing = {},
            customer = {},
        } = req.body;

        if (!estimateId) {
            return res.status(400).json({
                success: false,
                message: "estimateId is required",
            });
        }

        const estimate = await WorkEstimate.findOne({
            _id: estimateId,
            clientId,
        });

        if (!estimate) {
            return res.status(404).json({
                success: false,
                message: "Estimate not found",
            });
        }

        if (estimate.status !== "ACTIVE") {
            const existingDraft = await WorkOrder.findOne({
                estimateId: estimate._id,
                clientId,
                status: { $in: ["DRAFT", "PAYMENT_PENDING"] },
            });

            if (existingDraft) {
                return res.status(200).json({
                    success: true,
                    message: "Existing draft work order found",
                    data: {
                        workOrder: existingDraft,
                    },
                });
            }

            return res.status(400).json({
                success: false,
                message: `Estimate is not active. Current status: ${estimate.status}`,
            });
        }

        if (new Date(estimate.validUntil) < new Date()) {
            estimate.status = "EXPIRED";
            await estimate.save();

            return res.status(400).json({
                success: false,
                message: "Estimate expired. Please calculate a new estimate.",
            });
        }

        const normalizedAddress = normalizeAddress(address);
        const normalizedSlot = normalizeSlot(slot);

        validateAddress(normalizedAddress);
        validateSlot(normalizedSlot);

        const finalTokenAmount =
            tokenAmount !== undefined && tokenAmount !== null
                ? Number(tokenAmount)
                : Number(estimate.pricing?.totalPayable || 0);

        const executionSnapshots = buildExecutionSnapshotsFromEstimate(estimate);
        const surveyFee = Number(executionSnapshots?.surveySnapshot?.fee || 5000);
        const workOrderNo = await generateWorkOrderNo();

        const normalizedWorkItems = Array.isArray(workItems)
            ? workItems.map((item) => ({
                localId: item.localId || item.id || "",
                estimateId: item.estimateId || null,

                categoryId: item.categoryId || null,
                categoryName: item.categoryName || "",

                workTypeId: item.workTypeId || null,
                workTypeTitle:
                    item.workTypeTitle ||
                    item.title ||
                    item.serviceName ||
                    item?.selectedWorkType?.title ||
                    "",

                serviceMode: item.serviceMode || estimate.serviceMode || "LABOUR_ONLY",
                urgencyType: item.urgencyType || estimate.urgencyType || "NORMAL",

                measurements: item.measurements || [],
                measurementSummary: item.measurementSummary || null,
                selectedOptions: item.selectedOptions || {},
                selectedOptionValues: item.selectedOptionValues || {},
                pricingSnapshot: item.pricingSnapshot || null,
                ...buildWorkItemExecutionSnapshot(item, estimate),
            }))
            : [];

        const finalWorkItems = normalizedWorkItems.length
            ? normalizedWorkItems
            : [
                {
                    estimateId: estimate._id,
                    categoryId: estimate.categoryId,
                    categoryName: estimate.categorySnapshot?.name || "",
                    workTypeId: estimate.workTypeId,
                    workTypeTitle: estimate.workTypeSnapshot?.title || "",
                    serviceMode: estimate.serviceMode,
                    urgencyType: estimate.urgencyType,
                    measurements: estimate.measurements,
                    selectedOptions: estimate.selectedOptions,
                    pricingSnapshot: estimate.pricing,
                    ...buildWorkItemExecutionSnapshot({}, estimate),
                },
            ];

        const workOrder = await WorkOrder.create({
            workOrderNo,
            clientId,
            estimateId: estimate._id,
            categoryId: estimate.categoryId,
            workTypeId: estimate.workTypeId,
            siteId,

            serviceMode: estimate.serviceMode,

            categorySnapshot: estimate.categorySnapshot,
            workTypeSnapshot: estimate.workTypeSnapshot,

            measurements: estimate.measurements,
            selectedOptions: estimate.selectedOptions,
            pricingSnapshot: estimate.pricing,

            executionPlanSnapshot: executionSnapshots.executionPlanSnapshot,
            boqSnapshot: executionSnapshots.boqSnapshot,
            crewPlanSnapshot: executionSnapshots.crewPlanSnapshot,
            durationSnapshot: executionSnapshots.durationSnapshot,
            milestonesSnapshot: executionSnapshots.milestonesSnapshot,
            paymentScheduleSnapshot: executionSnapshots.paymentScheduleSnapshot,
            surveySnapshot: executionSnapshots.surveySnapshot,
            snapshotMeta: executionSnapshots.snapshotMeta,

            addressSnapshot: normalizedAddress,
            slotSnapshot: normalizedSlot || null,
            assignment: {
                status: "PENDING",
                assignedSupervisorId: null,
                assignedAt: null,
                assignmentMode: "AUTO",
            },

            payment: {
                method: "MOCK",
                paymentStatus: "PENDING",
                tokenAmount: surveyFee,
                paidAmount: 0,
                paymentRef: "",
                paidAt: null,
            },

            workItems: finalWorkItems,

            clientSnapshot: {
                name: customer?.name || "",
                phone: customer?.phone || "",
            },

            tokenPayment: {
                amount: surveyFee,
                currency: "INR",
                status: "NOT_STARTED",
            },

            paymentStatus: "UNPAID",
            status: "DRAFT",
            notes,
        });

        // estimate.status = "CONVERTED";
        // await estimate.save();

        return res.status(201).json({
            success: true,
            message: "Work order created",
            data: {
                workOrder,
            },
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to create work order");
    }
}

/**
 * GET /api/client/work-orders
 */
export async function listClientWorkOrders(req, res) {
    try {
        const clientId = getClientId(req);

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required",
            });
        }

        const orders = await WorkOrder.find({ clientId })
            .sort({ createdAt: -1 })
            .lean();

        const mappedOrders = orders.map((order) => ({
            ...order,
            workItems:
                Array.isArray(order.workItems) && order.workItems.length
                    ? order.workItems
                    : [
                        {
                            categoryName: order.categorySnapshot?.name || "",
                            workTypeTitle: order.workTypeSnapshot?.title || "",
                            measurements: order.measurements || [],
                            pricingSnapshot: order.pricingSnapshot || null,
                        },
                    ],
        }));

        return res.json({
            success: true,
            data: mappedOrders,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch work orders");
    }
}

/**
 * GET /api/client/work-orders/:workOrderId
 */
export async function getClientWorkOrder(req, res) {
    try {
        const clientId = getClientId(req);
        const { workOrderId } = req.params;

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required",
            });
        }

        const workOrder = await WorkOrder.findOne({
            _id: workOrderId,
            clientId,
        }).lean();

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        return res.json({
            success: true,
            data: workOrder,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch work order");
    }
}

/**
 * PATCH /api/client/work-orders/:workOrderId/cancel
 */
export async function cancelClientWorkOrder(req, res) {
    try {
        const clientId = getClientId(req);
        const { workOrderId } = req.params;
        const { reason = "" } = req.body;

        const workOrder = await WorkOrder.findOne({
            _id: workOrderId,
            clientId,
        });

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        if (
            ["IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(workOrder.status)
        ) {
            return res.status(400).json({
                success: false,
                message: `Cannot cancel work order with status ${workOrder.status}`,
            });
        }

        workOrder.status = "CANCELLED";
        workOrder.notes = reason || workOrder.notes;
        await workOrder.save();

        return res.json({
            success: true,
            message: "Work order cancelled",
            data: workOrder,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to cancel work order");
    }
}