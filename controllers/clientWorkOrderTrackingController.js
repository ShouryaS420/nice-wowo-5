import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";
import Staff from "../models/Staff.js";

const toNumberOrNull = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const getWorkOrderId = (req) => {
    return req.params.workOrderId || req.params.id || null;
};

function buildSiteSnapshot(workOrder) {
    const address = workOrder?.addressSnapshot || {};

    return {
        siteId: workOrder?.siteId || null,
        label: address.label || "Work Site",
        address: address.fullAddress || "",
        area: address.area || address.city || "",
        city: address.city || "Pune",
        pincode: address.pincode || "",
        landmark: address.landmark || "",
        latitude: toNumberOrNull(address.latitude),
        longitude: toNumberOrNull(address.longitude),
    };
}

function buildSupervisorSnapshot(supervisor) {
    if (!supervisor) return null;

    return {
        id: supervisor._id,
        name: supervisor.name || "Supervisor",
        mobile: supervisor.mobile || "",
        role: supervisor.role || "SITE_SUPERVISOR",
    };
}

function buildVerificationStatus(verificationTask, supervisorTask) {
    return {
        status:
            verificationTask?.status ||
            supervisorTask?.status ||
            "ASSIGNED",

        activeStep:
            verificationTask?.activeStep ||
            supervisorTask?.activeStep ||
            "details",

        startedAt:
            verificationTask?.timing?.startedAt ||
            supervisorTask?.startedAt ||
            null,

        reachedAt:
            verificationTask?.timing?.reachedAt ||
            supervisorTask?.reachedAt ||
            null,

        materialStatus:
            verificationTask?.materialCheck?.status ||
            "",

        clientActionRequired:
            verificationTask?.status === "CLIENT_ACTION_REQUIRED" ||
            supervisorTask?.status === "CLIENT_ACTION_REQUIRED",
    };
}

export async function getClientWorkOrderTracking(req, res) {
    try {
        const workOrderId = getWorkOrderId(req);

        if (!workOrderId) {
            return res.status(400).json({
                success: false,
                message: "workOrderId is required.",
            });
        }

        const workOrder = await WorkOrder.findById(workOrderId).lean();

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found.",
            });
        }

        const [supervisorTask, verificationTask] = await Promise.all([
            SupervisorTask.findOne({
                workOrderId: workOrder._id,
                isActive: true,
            })
                .sort({ createdAt: -1 })
                .lean(),

            WorkOrderVerificationTask.findOne({
                workOrderId: workOrder._id,
                taskType: "WORK_ORDER_VERIFICATION",
                isActive: true,
            })
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        const supervisorId =
            supervisorTask?.supervisorId ||
            verificationTask?.assignedSupervisorId ||
            workOrder?.assignment?.assignedSupervisorId ||
            null;

        const supervisor = supervisorId
            ? await Staff.findById(supervisorId).lean()
            : null;

        const liveLocation =
            supervisorTask?.liveLocation ||
            verificationTask?.liveLocation ||
            null;

        return res.status(200).json({
            success: true,
            data: {
                workOrderId: workOrder._id,
                workOrderNo: workOrder.workOrderNo || "",
                status: workOrder.status || "",
                paymentStatus: workOrder.paymentStatus || "",

                category: {
                    id: workOrder.categoryId || null,
                    name: workOrder.categorySnapshot?.name || "",
                    slug: workOrder.categorySnapshot?.slug || "",
                },

                workType: {
                    id: workOrder.workTypeId || null,
                    title: workOrder.workTypeSnapshot?.title || "",
                    slug: workOrder.workTypeSnapshot?.slug || "",
                    unit: workOrder.workTypeSnapshot?.unit || "",
                },

                supervisor: buildSupervisorSnapshot(supervisor),

                site: buildSiteSnapshot(workOrder),

                liveLocation: liveLocation
                    ? {
                        latitude: toNumberOrNull(liveLocation.latitude),
                        longitude: toNumberOrNull(liveLocation.longitude),
                        accuracy: Number(liveLocation.accuracy || 0),
                        heading: Number(liveLocation.heading || 0),
                        speed: Number(liveLocation.speed || 0),
                        distanceMeters: Number(liveLocation.distanceMeters || 0),
                        recordedAt: liveLocation.recordedAt || null,
                    }
                    : null,

                verification: buildVerificationStatus(
                    verificationTask,
                    supervisorTask
                ),

                pricing: {
                    tokenAmount:
                        workOrder.tokenPayment?.amount ||
                        workOrder.payment?.tokenAmount ||
                        0,
                    totalPayable:
                        workOrder.pricingSnapshot?.totalPayable ||
                        workOrder.pricing?.totalPayable ||
                        0,
                },
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
}