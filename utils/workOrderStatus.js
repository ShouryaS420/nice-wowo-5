export const WORK_ORDER_STATUS = {
    DRAFT: "DRAFT",
    PAYMENT_PENDING: "PAYMENT_PENDING",
    PLACED: "PLACED",

    SUPERVISOR_ASSIGNED: "SUPERVISOR_ASSIGNED",
    SUPERVISOR_VERIFICATION_IN_PROGRESS: "SUPERVISOR_VERIFICATION_IN_PROGRESS",

    CLIENT_MATERIAL_ACTION_REQUIRED: "CLIENT_MATERIAL_ACTION_REQUIRED",
    REMAINING_PAYMENT_PENDING: "REMAINING_PAYMENT_PENDING",

    READY_FOR_WORKER_ASSIGNMENT: "READY_FOR_WORKER_ASSIGNMENT",
    WORKER_POOL_LIVE: "WORKER_POOL_LIVE",

    IN_PROGRESS: "IN_PROGRESS",
    COMPLETED: "COMPLETED",
    CANCELLED: "CANCELLED",
};

export function normalizeWorkOrderStatus(status) {
    return String(status || "").toUpperCase();
}

export function getWorkOrderStatusLabel(status) {
    const key = normalizeWorkOrderStatus(status);

    const map = {
        DRAFT: "Draft",
        PAYMENT_PENDING: "Payment Pending",
        PLACED: "Order Placed",

        SUPERVISOR_ASSIGNED: "Supervisor Assigned",
        SUPERVISOR_VERIFICATION_IN_PROGRESS: "Verification In Progress",

        CLIENT_MATERIAL_ACTION_REQUIRED: "Material Action Required",
        REMAINING_PAYMENT_PENDING: "Payment Required",

        READY_FOR_WORKER_ASSIGNMENT: "Worker Planning",
        WORKER_POOL_LIVE: "Workers Joining",

        IN_PROGRESS: "Work In Progress",
        COMPLETED: "Completed",
        CANCELLED: "Cancelled",
        CANCELED: "Cancelled",
    };

    return map[key] || "In Progress";
}

export function getWorkOrderStatusTone(status) {
    const key = normalizeWorkOrderStatus(status);

    if (["COMPLETED"].includes(key)) return "success";

    if (["CANCELLED", "CANCELED"].includes(key)) return "danger";

    if (
        [
            "PAYMENT_PENDING",
            "CLIENT_MATERIAL_ACTION_REQUIRED",
            "REMAINING_PAYMENT_PENDING",
        ].includes(key)
    ) {
        return "warning";
    }

    if (
        [
            "SUPERVISOR_ASSIGNED",
            "SUPERVISOR_VERIFICATION_IN_PROGRESS",
            "READY_FOR_WORKER_ASSIGNMENT",
            "WORKER_POOL_LIVE",
            "IN_PROGRESS",
        ].includes(key)
    ) {
        return "info";
    }

    return "neutral";
}

export function getWorkOrderPrimaryAction(status) {
    const key = normalizeWorkOrderStatus(status);

    if (key === "CLIENT_MATERIAL_ACTION_REQUIRED") {
        return {
            label: "Submit Material Proof",
            action: "MATERIAL_PROOF",
        };
    }

    if (key === "REMAINING_PAYMENT_PENDING") {
        return {
            label: "Pay Remaining",
            action: "PAY_REMAINING",
        };
    }

    if (key === "WORKER_POOL_LIVE") {
        return {
            label: "View Workers",
            action: "VIEW_WORKERS",
        };
    }

    return {
        label: "View Details",
        action: "VIEW_DETAILS",
    };
}