function clamp(value, min = 0, max = 100) {
    const num = Number(value || 0);
    return Math.max(min, Math.min(max, num));
}

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
    const toRad = (value) => (value * Math.PI) / 180;
    const R = 6371;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

function calculateDistanceScore(worker, workOrder) {
    const workerLat =
        worker?.operationProfile?.baseLocation?.latitude ||
        worker?.baseLocation?.latitude ||
        worker?.currentLocation?.latitude;

    const workerLng =
        worker?.operationProfile?.baseLocation?.longitude ||
        worker?.baseLocation?.longitude ||
        worker?.currentLocation?.longitude;

    const siteLat =
        workOrder?.addressSnapshot?.latitude ||
        workOrder?.addressSnapshot?.lat;

    const siteLng =
        workOrder?.addressSnapshot?.longitude ||
        workOrder?.addressSnapshot?.lng;

    if (!workerLat || !workerLng || !siteLat || !siteLng) {
        return 45;
    }

    const distanceKm = haversineDistanceKm(
        Number(workerLat),
        Number(workerLng),
        Number(siteLat),
        Number(siteLng)
    );

    if (distanceKm <= 3) return 100;
    if (distanceKm <= 5) return 92;
    if (distanceKm <= 8) return 84;
    if (distanceKm <= 12) return 74;
    if (distanceKm <= 18) return 62;
    if (distanceKm <= 25) return 50;
    if (distanceKm <= 35) return 36;

    return 20;
}

function findTrade(skillProfile, tradeKey) {
    const normalizedTradeKey = normalizeKey(tradeKey);

    return (skillProfile?.trades || []).find(
        (trade) => normalizeKey(trade.tradeKey) === normalizedTradeKey
    );
}

function calculateSkillScore(skillProfile, tradeKey) {
    const trade = findTrade(skillProfile, tradeKey);

    if (!trade) {
        return clamp(Number(skillProfile?.skillScore || 0) * 0.4);
    }

    const tradeLevelScore = Number(trade.skillLevel || 1) * 10;
    const profileSkillScore = Number(skillProfile?.skillScore || 40);

    return clamp(Math.max(tradeLevelScore, profileSkillScore));
}

function calculatePerformanceScore(performance, field, fallback = 65) {
    return clamp(performance?.[field] ?? fallback);
}

function calculateNoShowPenalty(performance) {
    const count = Number(performance?.noShowCount || 0);

    if (count >= 5) return 35;
    if (count >= 3) return 25;
    if (count >= 2) return 15;
    if (count >= 1) return 8;

    return 0;
}

export function calculateMatchScore({
    worker,
    workOrder,
    tradeKey,
    skillProfile,
    performance,
}) {
    const skill = calculateSkillScore(skillProfile, tradeKey);
    const distance = calculateDistanceScore(worker, workOrder);
    const attendance = calculatePerformanceScore(performance, "attendanceScore", 65);
    const reliability = calculatePerformanceScore(performance, "reliabilityScore", 65);
    const productivity = calculatePerformanceScore(performance, "productivityScore", 60);
    const quality = calculatePerformanceScore(performance, "qualityScore", 65);
    const noShowPenalty = calculateNoShowPenalty(performance);

    const totalScore = Math.round(
        clamp(
            skill * 0.28 +
            distance * 0.18 +
            attendance * 0.16 +
            reliability * 0.18 +
            productivity * 0.1 +
            quality * 0.1 -
            noShowPenalty
        )
    );

    return {
        totalScore,
        breakdown: {
            skill: Math.round(skill),
            distance: Math.round(distance),
            attendance: Math.round(attendance),
            reliability: Math.round(reliability),
            productivity: Math.round(productivity),
            quality: Math.round(quality),
            noShowPenalty,
        },
    };
}