import WorkerSkillProfile from "../../models/intelligence/WorkerSkillProfile.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerPerformanceProfile from "../../models/intelligence/WorkerPerformanceProfile.js";
import WorkerBaseLocation from "../../models/intelligence/WorkerBaseLocation.js";

function scoreWorker({ skillProfile, availability, performance }) {
    const skillScore = Number(skillProfile?.skillScore || 40);
    const reliabilityScore = Number(performance?.reliabilityScore || 70);
    const productivityScore = Number(performance?.productivityScore || 60);

    const availabilityScore =
        availability?.currentStatus === "AVAILABLE" ? 100 : 40;

    return Math.round(
        skillScore * 0.35 +
        availabilityScore * 0.25 +
        reliabilityScore * 0.25 +
        productivityScore * 0.15
    );
}

export async function findMatchingWorkersForRole({
    tradeKey,
    roleKey,
    limit = 30,
}) {
    const skillProfiles = await WorkerSkillProfile.find({
        isActive: true,
        "trades.tradeKey": tradeKey,
    })
        .limit(limit * 3)
        .lean();

    const workerIds = skillProfiles.map((item) => item.workerId);

    const [availabilityDocs, performanceDocs, locationDocs] = await Promise.all([
        WorkerAvailability.find({
            workerId: { $in: workerIds },
            isActive: true,
            currentStatus: "AVAILABLE",
        }).lean(),

        WorkerPerformanceProfile.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),

        WorkerBaseLocation.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),
    ]);

    const availabilityMap = new Map(availabilityDocs.map((item) => [String(item.workerId), item]));
    const performanceMap = new Map(performanceDocs.map((item) => [String(item.workerId), item]));
    const locationMap = new Map(locationDocs.map((item) => [String(item.workerId), item]));

    return skillProfiles
        .filter((skillProfile) => availabilityMap.has(String(skillProfile.workerId)))
        .map((skillProfile) => {
            const availability = availabilityMap.get(String(skillProfile.workerId));
            const performance = performanceMap.get(String(skillProfile.workerId));
            const location = locationMap.get(String(skillProfile.workerId));

            return {
                workerId: skillProfile.workerId,
                tradeKey,
                roleKey,
                matchScore: scoreWorker({
                    skillProfile,
                    availability,
                    performance,
                    location,
                }),
            };
        })
        .sort((a, b) => b.matchScore - a.matchScore)
        .slice(0, limit);
}