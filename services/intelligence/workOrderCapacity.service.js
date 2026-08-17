import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkerCapacitySnapshot from "../../models/intelligence/WorkerCapacitySnapshot.js";
import CapacityZone from "../../models/intelligence/CapacityZone.js";

function normalizeZoneKey(value = "") {
    return String(value || "unknown")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function getWorkOrderArea(workOrder) {
    return (
        workOrder?.addressSnapshot?.area ||
        workOrder?.addressSnapshot?.city ||
        workOrder?.siteSnapshot?.area ||
        "unknown"
    );
}

function getConfidence({ requiredWorkers, availableWorkers, avgUtilization }) {
    if (!requiredWorkers) return 50;

    const capacityRatio = availableWorkers / requiredWorkers;
    const capacityScore = Math.min(100, Math.round(capacityRatio * 70));
    const utilizationScore = Math.max(0, 30 - Math.round(avgUtilization / 4));

    return Math.min(100, Math.max(0, capacityScore + utilizationScore));
}

function getFutureLoad(confidence, avgUtilization) {
    if (confidence >= 85 && avgUtilization < 70) return "NORMAL";
    if (confidence >= 65 && avgUtilization < 85) return "MEDIUM";
    if (confidence >= 45) return "HIGH";
    return "OVERLOADED";
}

export async function canAcceptWorkOrder({ workOrderId }) {
    const workOrder = await WorkOrder.findById(workOrderId).lean();

    if (!workOrder) {
        const error = new Error("Work order not found.");
        error.statusCode = 404;
        throw error;
    }

    const requirementPlan = await WorkerRequirementPlan.findOne({
        workOrderId,
        isActive: true,
    }).lean();

    if (!requirementPlan) {
        return {
            canAccept: false,
            confidence: 0,
            reason: "Worker requirement plan not generated.",
            requiredWorkers: 0,
            availableWorkers: 0,
            utilization: 0,
            futureLoad: "UNKNOWN",
            tradeBreakdown: [],
        };
    }

    const tradeRequirements = new Map();

    for (const role of requirementPlan.roles || []) {
        const tradeKey = role.tradeKey;
        const required = Number(role.requiredWorkers || 0);

        if (!tradeRequirements.has(tradeKey)) {
            tradeRequirements.set(tradeKey, 0);
        }

        tradeRequirements.set(tradeKey, tradeRequirements.get(tradeKey) + required);
    }

    const tradeBreakdown = [];
    let totalRequired = 0;
    let totalAvailable = 0;
    let utilizationSum = 0;
    let utilizationCount = 0;

    for (const [tradeKey, requiredWorkers] of tradeRequirements.entries()) {
        const snapshots = await WorkerCapacitySnapshot.find({
            tradeKey,
            isEligibleForAllocation: true,
            currentStatus: "AVAILABLE",
        }).lean();

        const availableWorkers = snapshots.length;

        const avgUtilization = snapshots.length
            ? Math.round(
                snapshots.reduce(
                    (sum, item) => sum + Number(item.utilizationPercent || 0),
                    0
                ) / snapshots.length
            )
            : 100;

        const shortage = Math.max(requiredWorkers - availableWorkers, 0);

        tradeBreakdown.push({
            tradeKey,
            requiredWorkers,
            availableWorkers,
            shortage,
            canFill: shortage === 0,
            avgUtilization,
        });

        totalRequired += requiredWorkers;
        totalAvailable += availableWorkers;
        utilizationSum += avgUtilization;
        utilizationCount += 1;
    }

    const avgUtilization = utilizationCount
        ? Math.round(utilizationSum / utilizationCount)
        : 0;

    const confidence = getConfidence({
        requiredWorkers: totalRequired,
        availableWorkers: totalAvailable,
        avgUtilization,
    });

    const shortage = tradeBreakdown.reduce(
        (sum, item) => sum + Number(item.shortage || 0),
        0
    );

    const area = getWorkOrderArea(workOrder);
    const zoneKey = normalizeZoneKey(area);

    const zone = await CapacityZone.findOne({ zoneKey }).lean();

    const zoneOverloaded = Number(zone?.overloadPercent || 0) > 0;

    const canAccept = shortage === 0 && confidence >= 65 && !zoneOverloaded;

    return {
        canAccept,
        confidence,
        reason: canAccept
            ? "Capacity available."
            : zoneOverloaded
                ? "Zone is overloaded."
                : shortage > 0
                    ? "Worker shortage detected."
                    : "Low confidence capacity.",
        requiredWorkers: totalRequired,
        availableWorkers: totalAvailable,
        utilization: avgUtilization,
        futureLoad: getFutureLoad(confidence, avgUtilization),
        zone: {
            zoneKey,
            zoneName: zone?.zoneName || area,
            utilizationPercent: zone?.utilizationPercent || 0,
            overloadPercent: zone?.overloadPercent || 0,
        },
        tradeBreakdown,
    };
}

export async function getWorkOrderCapacitySummary(workOrderId) {
    return canAcceptWorkOrder({ workOrderId });
}