import mongoose from "mongoose";
import WorkOrder from "../models/workOrder/WorkOrder.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";
import WorkOrderAssignmentLog from "../models/WorkOrderAssignmentLog.js";
import { detectZoneByLocation } from "./zoneDetectionService.js";
import { findBestSupervisorForZone } from "./workOrderAssignmentScoringService.js";
import { getNextAssignmentRetryAt } from "../utils/assignmentRetryUtils.js";
import ClientSite from "../models/ClientSite.js";
import { assignSupervisorToWorkOrder } from "./supervisorAssignmentService.js";

const toFiniteNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const getWorkOrderSiteLocation = async (workOrder) => {
    const address = workOrder?.addressSnapshot || {};

    let latitude = toFiniteNumber(address.latitude);
    let longitude = toFiniteNumber(address.longitude);

    let siteDoc = null;

    if ((latitude === null || longitude === null) && workOrder?.siteId) {
        siteDoc = await ClientSite.findById(workOrder.siteId).lean();

        latitude = toFiniteNumber(siteDoc?.location?.latitude);
        longitude = toFiniteNumber(siteDoc?.location?.longitude);

        if (
            (latitude === null || longitude === null) &&
            Array.isArray(siteDoc?.geo?.coordinates)
        ) {
            longitude = toFiniteNumber(siteDoc.geo.coordinates[0]);
            latitude = toFiniteNumber(siteDoc.geo.coordinates[1]);
        }
    }

    return {
        siteId: workOrder?.siteId || null,

        siteName:
            address.siteName ||
            address.label ||
            siteDoc?.siteName ||
            "Client Site",

        address:
            address.fullAddress ||
            address.formattedAddress ||
            siteDoc?.location?.formattedAddress ||
            "",

        area:
            address.area ||
            siteDoc?.location?.area ||
            "",

        city:
            address.city ||
            siteDoc?.location?.city ||
            "Pune",

        state:
            address.state ||
            siteDoc?.location?.state ||
            "Maharashtra",

        pincode:
            address.pincode ||
            siteDoc?.location?.pincode ||
            "",

        latitude,
        longitude,
    };
};

const buildServiceSummary = (workOrder) => {
    const items =
        workOrder?.workItems ||
        workOrder?.items ||
        workOrder?.services ||
        workOrder?.estimateSnapshot?.workItems ||
        [];

    if (!Array.isArray(items) || !items.length) return "";

    const names = items
        .map((item) => item?.title || item?.name || item?.workTypeTitle || item?.serviceName)
        .filter(Boolean);

    const visible = names.slice(0, 2).join(" • ");
    const remaining = names.length - 2;

    return remaining > 0 ? `${visible} • +${remaining} services` : visible;
};

const serializeCandidate = (candidate, selectedId = null) => {
    const staff = candidate?.staff;
    const staffId = staff?._id || null;

    return {
        staffId,
        staffName: staff?.name || "",
        role: staff?.role || "",
        assignmentType: candidate?.assignmentType || "",
        priorityRank: candidate?.priorityRank || 1,
        activeTaskCount: candidate?.activeTaskCount || 0,
        todayTaskCount: candidate?.todayTaskCount || 0,
        maxActiveTasks: candidate?.maxActiveTasks || 0,
        maxDailyVerificationTasks: candidate?.maxDailyVerificationTasks || 0,
        score: candidate?.score || 0,
        selected: selectedId && String(staffId) === String(selectedId),
        rejected: false,
        rejectionReason: "",
    };
};

const serializeRejected = (item) => ({
    staffId: item?.staffId || null,
    staffName: item?.staffName || "",
    role: "",
    assignmentType: "",
    priorityRank: 1,
    activeTaskCount: item?.activeTaskCount || 0,
    todayTaskCount: item?.todayTaskCount || 0,
    maxActiveTasks: item?.maxActiveTasks || 0,
    maxDailyVerificationTasks: item?.maxDailyVerificationTasks || 0,
    score: 0,
    selected: false,
    rejected: true,
    rejectionReason: item?.reason || "Rejected.",
});

const createAssignmentLog = async ({
    workOrder,
    zone,
    selected,
    candidates = [],
    rejected = [],
    eventType,
    assignmentStatus,
    triggerSource,
    failureReason = "",
    verificationTaskId = null,
}) => {
    const selectedStaff = selected?.staff || null;
    const selectedStaffId = selectedStaff?._id || null;

    return WorkOrderAssignmentLog.create({
        workOrderId: workOrder._id,
        verificationTaskId,
        clientId: workOrder.clientId || workOrder.client || null,
        siteId: workOrder.siteId || workOrder.clientSiteId || null,
        detectedZoneId: zone?._id || null,
        selectedSupervisorId: selectedStaffId,
        eventType,
        assignmentStatus,
        triggerSource,
        attempt: workOrder.assignment?.attempts || 1,
        zoneSnapshot: {
            name: zone?.name || "",
            code: zone?.code || "",
            city: zone?.city || "Pune",
            areaTags: zone?.areaTags || [],
        },
        selectedSupervisorSnapshot: {
            name: selectedStaff?.name || "",
            mobile: selectedStaff?.mobile || "",
            role: selectedStaff?.role || "",
            assignmentType: selected?.assignmentType || "",
            priorityRank: selected?.priorityRank || 1,
            score: selected?.score || 0,
        },
        candidates: [
            ...candidates.map((item) => serializeCandidate(item, selectedStaffId)),
            ...rejected.map(serializeRejected),
        ],
        failureReason,
    });
};

export const assignSupervisorAndCreateVerificationTask = async ({
    workOrderId,
    triggerSource = "WORK_ORDER_PLACED",
} = {}) => {
    if (!mongoose.Types.ObjectId.isValid(workOrderId)) {
        return { success: false, message: "Valid workOrderId is required." };
    }

    const lockedWorkOrder = await WorkOrder.findOneAndUpdate(
        {
            _id: workOrderId,
            status: "PLACED",
            paymentStatus: "TOKEN_PAID",
            "assignment.status": { $in: ["PENDING", "RETRY_PENDING"] },
        },
        {
            $set: {
                "assignment.status": "ASSIGNING",
                "assignment.lastAttemptAt": new Date(),
                "assignment.failureReason": "",
            },
            $inc: {
                "assignment.attempts": 1,
            },
        },
        { new: true }
    );

    if (!lockedWorkOrder) {
        return {
            success: false,
            message: "Work order was not eligible for assignment lock. Check status/paymentStatus/assignment.status.",
        };
    }

    await createAssignmentLog({
        workOrder: lockedWorkOrder,
        eventType: "WORK_ORDER_ASSIGNMENT_STARTED",
        assignmentStatus: "STARTED",
        triggerSource,
    });

    try {
        const site = await getWorkOrderSiteLocation(lockedWorkOrder);

        if (site.latitude === null || site.longitude === null) {
            console.log("ASSIGNMENT LOCATION DEBUG", {
                workOrderId: lockedWorkOrder._id,
                siteId: lockedWorkOrder.siteId,
                addressSnapshot: lockedWorkOrder.addressSnapshot,
                resolvedSite: site,
            });

            throw new Error("Work order site latitude/longitude is missing.");
        }

        const zoneResult = await detectZoneByLocation({
            latitude: site.latitude,
            longitude: site.longitude,
            city: site.city || "Pune",
        });

        if (!zoneResult.success || !zoneResult.zone) {
            throw new Error(zoneResult.message || "Operating zone not detected.");
        }

        const zone = zoneResult.zone;

        const supervisorResult = await findBestSupervisorForZone({
            zoneId: zone._id,
        });

        if (!supervisorResult.success || !supervisorResult.selected) {
            await createAssignmentLog({
                workOrder: lockedWorkOrder,
                zone,
                candidates: supervisorResult.candidates || [],
                rejected: supervisorResult.rejected || [],
                eventType: "ASSIGNMENT_FAILED",
                assignmentStatus: "FAILED",
                triggerSource,
                failureReason: supervisorResult.message || "No eligible supervisor found.",
            });

            const attempts = lockedWorkOrder.assignment?.attempts || 1;
            const maxAttempts = lockedWorkOrder.assignment?.maxAttempts || 8;
            const finalFailed = attempts >= maxAttempts;

            await WorkOrder.findByIdAndUpdate(lockedWorkOrder._id, {
                $set: {
                    "assignment.status": finalFailed ? "FAILED_NEEDS_ADMIN" : "RETRY_PENDING",
                    "assignment.assignedZoneId": zone._id,
                    "assignment.failureReason":
                        supervisorResult.message || "No eligible supervisor found.",
                    "assignment.nextRetryAt": finalFailed ? null : getNextAssignmentRetryAt(attempts),
                },
            });
            return {
                success: false,
                message: supervisorResult.message || "No eligible supervisor found.",
                zone,
            };
        }

        const selected = supervisorResult.selected;
        const supervisor = selected.staff;

        const serviceSummary = buildServiceSummary(lockedWorkOrder);

        const verificationTask = await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: lockedWorkOrder._id,
                taskType: "WORK_ORDER_VERIFICATION",
            },
            {
                $setOnInsert: {
                    workOrderId: lockedWorkOrder._id,
                    clientId: lockedWorkOrder.clientId || lockedWorkOrder.client,
                    siteId: site.siteId,
                    assignedSupervisorId: supervisor._id,
                    assignedZoneId: zone._id,
                    taskType: "WORK_ORDER_VERIFICATION",
                    status: "ASSIGNED",
                    activeStep: "details",
                    priority: "NORMAL",
                    siteSnapshot: {
                        siteName: site.siteName,
                        title: site.siteName,
                        address: site.address,
                        area: site.area,
                        city: site.city,
                        state: site.state,
                        pincode: site.pincode,
                        latitude: site.latitude,
                        longitude: site.longitude,
                    },
                    clientSnapshot: {
                        name: lockedWorkOrder.clientSnapshot?.name || lockedWorkOrder.clientName || "",
                        mobile:
                            lockedWorkOrder.clientSnapshot?.mobile ||
                            lockedWorkOrder.clientMobile ||
                            "",
                        phone:
                            lockedWorkOrder.clientSnapshot?.phone ||
                            lockedWorkOrder.clientMobile ||
                            "",
                    },
                    workOrderSnapshot: {
                        orderNumber:
                            lockedWorkOrder.orderNumber ||
                            lockedWorkOrder.workOrderNumber ||
                            String(lockedWorkOrder._id),
                        workOrderIdText:
                            lockedWorkOrder.workOrderIdText ||
                            lockedWorkOrder.orderNumber ||
                            String(lockedWorkOrder._id),
                        title: lockedWorkOrder.title || serviceSummary || "Work Order Verification",
                        categoryName:
                            lockedWorkOrder.categoryName ||
                            lockedWorkOrder.estimateSnapshot?.categoryName ||
                            "",
                        categoryKey:
                            lockedWorkOrder.categoryKey ||
                            lockedWorkOrder.estimateSnapshot?.categoryKey ||
                            "",
                        workTypeKey:
                            lockedWorkOrder.workTypeKey ||
                            lockedWorkOrder.estimateSnapshot?.workTypeKey ||
                            "",
                        serviceSummary,
                        tokenAmount:
                            lockedWorkOrder.payment?.tokenAmount ||
                            lockedWorkOrder.tokenAmount ||
                            0,
                        totalAmount:
                            lockedWorkOrder.pricing?.totalPayable ||
                            lockedWorkOrder.totalAmount ||
                            0,
                        status: lockedWorkOrder.status || "",
                        workItems:
                            lockedWorkOrder.workItems ||
                            lockedWorkOrder.items ||
                            lockedWorkOrder.estimateSnapshot?.workItems ||
                            [],
                    },
                    routeVerification: {
                        reachedMarked: false,
                        reachedRadiusMeters: 150,
                        siteLocation: {
                            latitude: site.latitude,
                            longitude: site.longitude,
                        },
                    },
                    assignmentMeta: {
                        assignmentSource: "AUTO",
                        assignmentScore: selected.score,
                        assignmentReason: `Auto assigned from ${zone.name} with score ${selected.score}.`,
                        assignmentAttempt: lockedWorkOrder.assignment?.attempts || 1,
                    },
                    timing: {
                        assignedAt: new Date(),
                    },
                    isActive: true,
                },
            },
            { new: true, upsert: true }
        );

        const supervisorTask = await assignSupervisorToWorkOrder({
            workOrderId: lockedWorkOrder._id,
            supervisorId: supervisor._id,
            priority: "HIGH",
            notes: `Auto assigned from ${zone.name} with score ${selected.score}.`,
            assignmentSource: "AUTO_SYSTEM",
            assignedZoneId: zone._id,
        });

        console.log("[AUTO_ASSIGNMENT] SupervisorTask created:", {
            taskId: supervisorTask?._id,
            workOrderId: lockedWorkOrder._id,
            supervisorId: supervisor._id,
        });

        await WorkOrder.findByIdAndUpdate(lockedWorkOrder._id, {
            $set: {
                "assignment.status": "ASSIGNED",
                "assignment.assignedSupervisorId": supervisor._id,
                "assignment.assignedZoneId": zone._id,
                "assignment.assignedAt": new Date(),
                "assignment.assignmentSource": "AUTO",
                "assignment.failureReason": "",
            },
        });

        await createAssignmentLog({
            workOrder: lockedWorkOrder,
            zone,
            selected,
            candidates: supervisorResult.candidates || [],
            rejected: supervisorResult.rejected || [],
            eventType: "ASSIGNMENT_COMPLETED",
            assignmentStatus: "SUCCESS",
            triggerSource,
            verificationTaskId: verificationTask._id,
        });

        return {
            success: true,
            message: "Supervisor assigned, verification task and supervisor task created successfully.",
            workOrderId: lockedWorkOrder._id,
            zone,
            supervisor,
            verificationTask,
            supervisorTask,
            selected,
        };
    } catch (error) {
        const attempts = lockedWorkOrder.assignment?.attempts || 1;
        const maxAttempts = lockedWorkOrder.assignment?.maxAttempts || 8;
        const finalFailed = attempts >= maxAttempts;

        await WorkOrder.findByIdAndUpdate(lockedWorkOrder._id, {
            $set: {
                "assignment.status": finalFailed ? "FAILED_NEEDS_ADMIN" : "RETRY_PENDING",
                "assignment.failureReason": error.message,
                "assignment.nextRetryAt": finalFailed ? null : getNextAssignmentRetryAt(attempts),
            },
        });

        await createAssignmentLog({
            workOrder: lockedWorkOrder,
            eventType: "ASSIGNMENT_FAILED",
            assignmentStatus: "FAILED",
            triggerSource,
            failureReason: error.message,
        });

        return {
            success: false,
            message: error.message,
        };
    }
};