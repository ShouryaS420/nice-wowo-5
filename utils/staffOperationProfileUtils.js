export const toNumberOrNull = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

export const normalizeAssignmentStatus = (value) => {
    const status = String(value || "ACTIVE").toUpperCase();

    if (["ACTIVE", "PAUSED", "ON_LEAVE", "INACTIVE"].includes(status)) {
        return status;
    }

    return "ACTIVE";
};

export const buildOperationProfilePayload = (input = {}) => {
    const latitude = toNumberOrNull(input?.baseLocation?.latitude);
    const longitude = toNumberOrNull(input?.baseLocation?.longitude);

    const payload = {
        isAvailableForAssignment:
            typeof input.isAvailableForAssignment === "boolean"
                ? input.isAvailableForAssignment
                : true,

        assignmentStatus: normalizeAssignmentStatus(input.assignmentStatus),

        maxDailyVerificationTasks: Math.max(
            Number(input.maxDailyVerificationTasks || 4),
            0
        ),

        maxActiveTasks: Math.max(Number(input.maxActiveTasks || 8), 0),

        baseLocation: {
            address: String(input?.baseLocation?.address || "").trim(),
            area: String(input?.baseLocation?.area || "").trim(),
            city: String(input?.baseLocation?.city || "Pune").trim(),
            state: String(input?.baseLocation?.state || "Maharashtra").trim(),
            latitude,
            longitude,
        },

        notes: String(input.notes || "").trim(),
    };

    if (latitude !== null && longitude !== null) {
        payload.baseGeo = {
            type: "Point",
            coordinates: [longitude, latitude],
        };
    } else {
        payload.baseGeo = undefined;
    }

    return payload;
};