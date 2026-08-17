import CapacityReservation from "../../models/intelligence/CapacityReservation.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

export async function reserveCapacityForWorkOrder({
    workOrderId,
    dateKey,
    cityKey = "PUNE",
    stationKey = "",
    paymentId = "",
    session = null,
}) {
    const plan = await WorkerRequirementPlan.findOne({
        workOrderId,
        isActive: true,
    }).session(session);

    if (!plan) {
        throw new Error("Worker requirement plan not found. Cannot reserve capacity.");
    }

    const roles = (plan.roles || []).map((role) => ({
        tradeKey: normalizeKey(role.tradeKey),
        roleKey: normalizeKey(role.roleKey),
        roleName: role.roleName || "",
        reservedWorkers: Number(role.requiredWorkers || 0),
    }));

    const totalReservedWorkers = roles.reduce(
        (sum, role) => sum + Number(role.reservedWorkers || 0),
        0
    );

    await CapacityReservation.updateMany(
        {
            workOrderId,
            status: "RESERVED",
        },
        {
            $set: {
                status: "RELEASED",
                releasedAt: new Date(),
            },
        },
        { session }
    );

    return CapacityReservation.create(
        [
            {
                workOrderId,
                dateKey,
                cityKey: normalizeKey(cityKey),
                stationKey: normalizeKey(stationKey),
                roles,
                totalReservedWorkers,
                paymentId,
                status: "RESERVED",
                reservedAt: new Date(),
            },
        ],
        { session }
    ).then((docs) => docs[0]);
}