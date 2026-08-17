import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import { checkBookingSlotIntelligence } from "./bookingSlotIntelligence.service.js";

function toDateKey(date) {
    return new Date(date).toISOString().slice(0, 10);
}

function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + Number(days || 0));
    return next;
}

function normalizeCityKey(value = "") {
    return String(value || "PUNE")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getCityKeyFromWorkOrder(workOrder) {
    return normalizeCityKey(
        workOrder?.addressSnapshot?.area ||
        workOrder?.addressSnapshot?.city ||
        "PUNE"
    );
}

function isPostVerificationStatus(status) {
    return [
        "VERIFICATION_COMPLETED",
        "REMAINING_PAYMENT_PENDING",
        "CLIENT_MATERIAL_ACTION_COMPLETED",
        "READY_FOR_WORKER_ASSIGNMENT",
        "SLOT_LOCKED",
    ].includes(String(status || "").toUpperCase());
}

function formatDateLabel(dateKey) {
    const date = new Date(`${dateKey}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateKey;

    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        weekday: "short",
    });
}

function getCustomerStatus({ decision, shortageWorkers, index }) {
    const decisionStatus = String(decision?.status || "").toUpperCase();

    if (!decision?.canBook || decisionStatus === "CLOSED") {
        return {
            status: "UNAVAILABLE",
            canSelect: false,
            badge: "Unavailable",
            title: "Not available",
            message: "Execution team is not available for this date.",
        };
    }

    if (shortageWorkers > 0 || decisionStatus === "LIMITED") {
        return {
            status: "LIMITED",
            canSelect: true,
            badge: "Limited",
            title: "Limited availability",
            message: "High demand date. Team allocation will be confirmed after payment.",
        };
    }

    if (index === 0) {
        return {
            status: "RECOMMENDED",
            canSelect: true,
            badge: "Recommended",
            title: "Fastest available start",
            message: "Recommended start date based on current execution capacity.",
        };
    }

    return {
        status: "AVAILABLE",
        canSelect: true,
        badge: "Available",
        title: "Available start date",
        message: "Execution capacity is available for this date.",
    };
}

function getRequirementSummary(plan) {
    const roles = Array.isArray(plan?.roles) ? plan.roles : [];

    return {
        totalWorkersRequired: Number(plan?.summary?.totalWorkersRequired || 0),
        serviceCount: new Set(roles.map((role) => role.tradeKey).filter(Boolean)).size,
        roleCount: roles.length,
        roles: roles.map((role) => ({
            tradeKey: role.tradeKey,
            roleKey: role.roleKey,
            roleName: role.roleName,
            requiredWorkers: Number(role.requiredWorkers || 0),
            filledWorkers: Number(role.filledWorkers || 0),
            status: role.status,
        })),
    };
}

export async function getVerifiedExecutionSlotOptions({ workOrderId }) {
    const workOrder = await WorkOrder.findById(workOrderId).lean();

    if (!workOrder) {
        const error = new Error("Work order not found.");
        error.statusCode = 404;
        throw error;
    }

    if (!isPostVerificationStatus(workOrder.status)) {
        const error = new Error(
            "Execution start dates are available only after supervisor verification is completed."
        );
        error.statusCode = 400;
        throw error;
    }

    const plan = await WorkerRequirementPlan.findOne({
        workOrderId,
        isActive: true,
    }).lean();

    if (!plan) {
        const error = new Error("Worker requirement plan not found for this work order.");
        error.statusCode = 400;
        throw error;
    }

    const cityKey = getCityKeyFromWorkOrder(workOrder);
    const requiredWorkers = Number(plan?.summary?.totalWorkersRequired || 0);

    const rawDates = [];

    for (let i = 1; i <= 10; i += 1) {
        const dateKey = toDateKey(addDays(new Date(), i));

        const intelligence = await checkBookingSlotIntelligence({
            cityKey,
            dateKey,
        });

        const availableWorkers = Number(
            intelligence?.capacity?.availableWorkers ??
            intelligence?.capacity?.totalWorkers ??
            0
        );

        const shortageWorkers = Math.max(requiredWorkers - availableWorkers, 0);

        rawDates.push({
            dateKey,
            cityKey,
            requiredWorkers,
            availableWorkers,
            shortageWorkers,
            intelligence,
        });
    }

    const selectableDates = rawDates.filter((row) => {
        const decisionStatus = String(row.intelligence?.decision?.status || "").toUpperCase();
        return row.intelligence?.decision?.canBook && decisionStatus !== "CLOSED";
    });

    const firstStrongDateIndex = rawDates.findIndex((row) => {
        const decisionStatus = String(row.intelligence?.decision?.status || "").toUpperCase();
        return row.shortageWorkers <= 0 && row.intelligence?.decision?.canBook && decisionStatus !== "LIMITED";
    });

    const dates = rawDates.map((row, index) => {
        const recommendedIndex = firstStrongDateIndex >= 0 ? firstStrongDateIndex : 0;

        const customerStatus = getCustomerStatus({
            decision: row.intelligence?.decision,
            shortageWorkers: row.shortageWorkers,
            index: index === recommendedIndex ? 0 : index + 1,
        });

        return {
            dateKey: row.dateKey,
            label: formatDateLabel(row.dateKey),
            cityKey: row.cityKey,

            // Customer-facing fields
            status: customerStatus.status,
            badge: customerStatus.badge,
            title: customerStatus.title,
            message: customerStatus.message,
            canSelect: customerStatus.canSelect,

            // Internal fields for backend/payment lock only
            slotKey: "START_DATE",
            startTime: "",
            endTime: "",
            display: formatDateLabel(row.dateKey),

            // Keep internal diagnostics for admin/debug, not client UI
            capacityMeta: {
                requiredWorkers: row.requiredWorkers,
                availableWorkers: row.availableWorkers,
                shortageWorkers: row.shortageWorkers,
                utilizationPercent: row.intelligence?.capacity?.utilizationPercent || 0,
                demandStatus: row.intelligence?.demand?.forecastStatus || "HEALTHY",
            },
        };
    });

    return {
        workOrder: {
            id: workOrder._id,
            workOrderNo: workOrder.workOrderNo,
            status: workOrder.status,
            cityKey,
            title:
                workOrder.workTypeSnapshot?.title ||
                workOrder.categorySnapshot?.name ||
                "Work Order",
        },
        requirement: getRequirementSummary(plan),
        dates,
        slots: dates, // backward compatible with current client screen
        hasSelectableDate: selectableDates.length > 0,
    };
}