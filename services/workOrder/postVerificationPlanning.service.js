import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkPackage from "../../models/intelligence/WorkPackage.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";

import { generateWorkPackages } from "../intelligence/workPackageEngine.js";
import { generateWorkerRequirementPlan } from "../intelligence/workerRequirementEngine.js";

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function getWorkTypeKey(workOrder) {
    const categoryKey = normalizeKey(
        workOrder?.categorySnapshot?.slug || workOrder?.categorySnapshot?.name || ""
    );

    const workTypeKey = normalizeKey(
        workOrder?.workTypeSnapshot?.slug || workOrder?.workTypeSnapshot?.title || ""
    );

    if (categoryKey && workTypeKey && !workTypeKey.includes(categoryKey)) {
        return `${categoryKey}_${workTypeKey}`;
    }

    return workTypeKey || categoryKey;
}

function getQuantity(workOrder) {
    const directQuantity = Number(workOrder?.pricingSnapshot?.quantity || 0);
    if (directQuantity > 0) return directQuantity;

    const measurementQuantity = (workOrder?.measurements || [])
        .map((item) => Number(item?.value || 0))
        .find((value) => value > 0);

    if (measurementQuantity > 0) return measurementQuantity;

    const workItemQuantity = (workOrder?.workItems || [])
        .map((item) =>
            Number(item?.pricingSnapshot?.quantity || item?.measurementSummary?.quantity || 0)
        )
        .find((value) => value > 0);

    if (workItemQuantity > 0) return workItemQuantity;

    return 1;
}

function getSelectedServiceKeysFromWorkOrder(workOrder) {
    const values = [];

    const pushValue = (value) => {
        if (!value) return;

        if (Array.isArray(value)) {
            value.forEach(pushValue);
            return;
        }

        if (typeof value === "object") {
            Object.values(value).forEach(pushValue);
            return;
        }

        values.push(normalizeKey(value));
    };

    for (const option of workOrder?.selectedOptions || []) {
        if (option?.groupKey === "services") {
            pushValue(option.optionValue);
        }
    }

    for (const item of workOrder?.workItems || []) {
        pushValue(item?.selectedOptions?.services);
        pushValue(item?.selectedOptionValues?.services);
        pushValue(item?.services);
    }

    return [...new Set(values.filter(Boolean))];
}

export async function ensurePostVerificationPlanningReady({
    workOrderId,
    supervisorTaskId = null,
    supervisorId = null,
    forceRegenerate = false,
} = {}) {
    const workOrder = await WorkOrder.findById(workOrderId);

    if (!workOrder) {
        const error = new Error("Work order not found for post-verification planning.");
        error.statusCode = 404;
        throw error;
    }

    const existingPlan = await WorkerRequirementPlan.findOne({
        workOrderId,
        isActive: true,
    });

    if (existingPlan && !forceRegenerate) {
        return {
            created: false,
            packages: await WorkPackage.find({ workOrderId, isActive: true }).sort({ sequenceNo: 1 }),
            plan: existingPlan,
        };
    }

    const workTypeKey = getWorkTypeKey(workOrder);
    const quantity = getQuantity(workOrder);
    const selectedServiceKeys = getSelectedServiceKeysFromWorkOrder(workOrder);

    if (!workTypeKey) {
        const error = new Error("Work type key missing. Cannot generate work packages.");
        error.statusCode = 400;
        throw error;
    }

    const packages = await generateWorkPackages({
        workOrder,
        workTypeKey,
        quantity,
        selectedServiceKeys,
    });

    const plan = await generateWorkerRequirementPlan({ workOrderId });

    workOrder.workerPlanning = {
        isGenerated: true,
        generatedAt: new Date(),
        supervisorTaskId,
        supervisorId,
        workerRequirementPlanId: plan._id,
    };

    workOrder.status = "REMAINING_PAYMENT_PENDING";
    await workOrder.save();

    return {
        created: true,
        workTypeKey,
        quantity,
        selectedServiceKeys,
        packages,
        plan,
    };
}