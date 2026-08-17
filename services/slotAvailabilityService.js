import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorAvailabilityRule from "../models/workOrder/SupervisorAvailabilityRule.js";

function pad2(value) {
    return String(value).padStart(2, "0");
}

function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
        date.getDate()
    )}`;
}

function addDays(date, days) {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + days);
    return copy;
}

function parseHHMM(value) {
    const [h, m] = String(value || "00:00")
        .split(":")
        .map(Number);

    return h * 60 + m;
}

function minutesToHHMM(total) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${pad2(h)}:${pad2(m)}`;
}

function formatSlotDisplay(start, end) {
    return `${to12Hour(start)} - ${to12Hour(end)}`;
}

function to12Hour(hhmm) {
    const [hRaw, m] = hhmm.split(":").map(Number);
    const suffix = hRaw >= 12 ? "PM" : "AM";
    const h = hRaw % 12 || 12;
    return `${h}:${pad2(m)} ${suffix}`;
}

function dateLabel(date) {
    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
    });
}

function haversineKm(lat1, lon1, lat2, lon2) {
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return 0;

    const R = 6371;
    const toRad = (v) => (v * Math.PI) / 180;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isDateBlocked(rule, dateKey) {
    return (rule.blockedDates || []).some((item) => item.date === dateKey);
}

function isDateInLeave(rule, dateKey) {
    return (rule.leaveRanges || []).some(
        (range) => dateKey >= range.from && dateKey <= range.to
    );
}

function isWorkingDay(rule, date) {
    const day = date.getDay();
    return (rule.workingDays || []).includes(day);
}

function supportsCategory(rule, categoryId) {
    if (!categoryId) return true;

    if (!rule.serviceCategoryIds?.length) return true;

    return rule.serviceCategoryIds.some(
        (id) => String(id) === String(categoryId)
    );
}

function isWithinRadius(rule, siteLat, siteLng) {
    if (!Number.isFinite(siteLat) || !Number.isFinite(siteLng)) return true;

    const baseLat = Number(rule.baseLocation?.latitude);
    const baseLng = Number(rule.baseLocation?.longitude);

    if (!Number.isFinite(baseLat) || !Number.isFinite(baseLng)) return true;

    const distanceKm = haversineKm(baseLat, baseLng, siteLat, siteLng);

    return distanceKm <= Number(rule.maxTravelRadiusKm || 20);
}

function generateSlotsForRule(rule) {
    const start = parseHHMM(rule.workingHours?.start || "09:00");
    const end = parseHHMM(rule.workingHours?.end || "18:00");

    const duration = Number(rule.slotDurationMinutes || 120);
    const buffer = Number(rule.bufferMinutes || 30);

    const slots = [];

    let cursor = start;

    while (cursor + duration <= end) {
        const slotStart = minutesToHHMM(cursor);
        const slotEnd = minutesToHHMM(cursor + duration);

        slots.push({
            slotKey: `${slotStart}-${slotEnd}`,
            startTime: slotStart,
            endTime: slotEnd,
            display: formatSlotDisplay(slotStart, slotEnd),
        });

        cursor += duration + buffer;
    }

    return slots;
}

function buildTaskCountMap(tasks = []) {
    const map = new Map();

    tasks.forEach((task) => {
        const date = task.slot?.date;
        const slotKey = task.slot?.slotKey;

        if (!date || !slotKey) return;

        const dayKey = `${task.supervisorId}:${date}`;
        const slotCountKey = `${task.supervisorId}:${date}:${slotKey}`;

        map.set(dayKey, (map.get(dayKey) || 0) + 1);
        map.set(slotCountKey, (map.get(slotCountKey) || 0) + 1);
    });

    return map;
}

function getSupervisorDisplay(rule) {
    const staff = rule.supervisorId;

    if (typeof staff === "object") {
        return {
            supervisorId: staff._id,
            name: staff.name || staff.fullName || staff.displayName || "Supervisor",
            mobile: staff.mobile || staff.phone || "",
        };
    }

    return {
        supervisorId: rule.supervisorId,
        name: "Supervisor",
        mobile: "",
    };
}

export async function getAutomaticAvailableSlots({
    categoryId,
    workTypeId,
    siteLat,
    siteLng,
    preferredSupervisorId,
    days = 7,
}) {
    const siteLatitude = Number(siteLat);
    const siteLongitude = Number(siteLng);

    const query = {
        isActive: true,
    };

    if (preferredSupervisorId) {
        query.supervisorId = preferredSupervisorId;
    }

    const rules = await SupervisorAvailabilityRule.find(query)
        .populate("supervisorId", "name fullName displayName mobile phone role")
        .sort({ priority: -1, createdAt: 1 })
        .lean();

    const candidateRules = rules.filter(
        (rule) =>
            supportsCategory(rule, categoryId) &&
            isWithinRadius(rule, siteLatitude, siteLongitude)
    );

    const dateKeys = Array.from({ length: Number(days || 7) }).map((_, index) => {
        const date = addDays(new Date(), index);
        return {
            date,
            dateKey: toDateKey(date),
        };
    });

    const tasks = await SupervisorTask.find({
        supervisorId: {
            $in: candidateRules.map((rule) => rule.supervisorId?._id || rule.supervisorId),
        },
        "slot.date": {
            $in: dateKeys.map((item) => item.dateKey),
        },
        status: {
            $nin: ["CANCELLED", "COMPLETED"],
        },
        isActive: true,
    })
        .select("supervisorId slot status")
        .lean();

    const countMap = buildTaskCountMap(tasks);

    const result = dateKeys.map(({ date, dateKey }) => {
        const slotBucket = new Map();

        candidateRules.forEach((rule) => {
            if (!isWorkingDay(rule, date)) return;
            if (isDateBlocked(rule, dateKey)) return;
            if (isDateInLeave(rule, dateKey)) return;

            const supervisor = getSupervisorDisplay(rule);
            const dayKey = `${supervisor.supervisorId}:${dateKey}`;
            const dayCount = countMap.get(dayKey) || 0;

            if (dayCount >= Number(rule.maxTasksPerDay || 4)) return;

            const generatedSlots = generateSlotsForRule(rule);

            generatedSlots.forEach((slot) => {
                const slotCountKey = `${supervisor.supervisorId}:${dateKey}:${slot.slotKey}`;
                const slotCount = countMap.get(slotCountKey) || 0;

                if (slotCount >= Number(rule.maxTasksPerSlot || 1)) return;

                const existing = slotBucket.get(slot.slotKey) || {
                    slotId: `${dateKey}_${slot.slotKey}`,
                    slotKey: slot.slotKey,
                    date: dateKey,
                    startTime: slot.startTime,
                    endTime: slot.endTime,
                    display: slot.display,
                    available: true,
                    availableSupervisors: 0,
                    remainingCapacity: 0,
                    supervisors: [],
                };

                existing.availableSupervisors += 1;
                existing.remainingCapacity +=
                    Number(rule.maxTasksPerSlot || 1) - slotCount;

                existing.supervisors.push({
                    supervisorId: supervisor.supervisorId,
                    name: supervisor.name,
                    mobile: supervisor.mobile,
                    remainingDayCapacity:
                        Number(rule.maxTasksPerDay || 4) - dayCount,
                    remainingSlotCapacity:
                        Number(rule.maxTasksPerSlot || 1) - slotCount,
                });

                slotBucket.set(slot.slotKey, existing);
            });
        });

        return {
            date: dateKey,
            dateLabel: dateLabel(date),
            slots: Array.from(slotBucket.values()).sort((a, b) =>
                a.startTime.localeCompare(b.startTime)
            ),
        };
    });

    return result.filter((day) => day.slots.length > 0);
}