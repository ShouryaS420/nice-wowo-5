import VendorUsers from "../../models/VendorUsers.js";
import WorkerSkillProfile from "../../models/intelligence/WorkerSkillProfile.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerBaseLocation from "../../models/intelligence/WorkerBaseLocation.js";
import WorkerPerformanceProfile from "../../models/intelligence/WorkerPerformanceProfile.js";

function normalizeTradeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function getWorkerName(worker) {
    return worker?.fullName || worker?.profile?.fullName || worker?.username || "";
}

function buildTradesFromVendor(worker) {
    const trades = [];

    if (Array.isArray(worker.skills)) {
        worker.skills.forEach((skill) => {
            const tradeKey = normalizeTradeKey(skill);
            if (!tradeKey) return;

            trades.push({
                tradeKey,
                tradeName: String(skill),
                skillLevel: Number(worker.skillLevel || 1) * 2,
                experienceMonths: 0,
                isPrimary: trades.length === 0,
                isVerified: worker.approvalStatus === "APPROVED",
                source: "ONBOARDING",
            });
        });
    }

    const construction = worker.skillsV2?.construction;

    if (construction && typeof construction.forEach === "function") {
        construction.forEach((_subSkills, mainKey) => {
            const tradeKey = normalizeTradeKey(mainKey);
            if (!tradeKey) return;

            if (!trades.some((item) => item.tradeKey === tradeKey)) {
                trades.push({
                    tradeKey,
                    tradeName: String(mainKey),
                    skillLevel: Number(worker.skillLevel || 1) * 2,
                    experienceMonths: 0,
                    isPrimary: trades.length === 0,
                    isVerified: worker.approvalStatus === "APPROVED",
                    source: "ONBOARDING",
                });
            }
        });
    }

    return trades;
}

export async function ensureWorkerIntelligenceProfile(workerId) {
    const worker = await VendorUsers.findById(workerId).lean();

    if (!worker) {
        const error = new Error("Worker not found");
        error.statusCode = 404;
        throw error;
    }

    const now = new Date();
    const trades = buildTradesFromVendor(worker);
    const primaryTrade = trades.find((item) => item.isPrimary) || trades[0] || null;

    const skillCategory =
        worker.skillCategory === "SKILLED"
            ? "SKILLED"
            : worker.skillCategory === "SEMISKILLED"
                ? "SEMISKILLED"
                : "HELPER";

    const skillScore = Math.min(
        100,
        Math.max(25, Number(worker.skillLevel || 1) * 20)
    );

    const [skillProfile, availability, baseLocation, performanceProfile] =
        await Promise.all([
            WorkerSkillProfile.findOneAndUpdate(
                { workerId: worker._id },
                {
                    $set: {
                        primaryTrade: {
                            tradeKey: primaryTrade?.tradeKey || "",
                            tradeName: primaryTrade?.tradeName || "",
                        },
                        trades,
                        skillCategory,
                        skillScore,
                        verificationStatus:
                            worker.approvalStatus === "APPROVED"
                                ? "VERIFIED"
                                : "UNVERIFIED",
                        lastSyncedFromVendorAt: now,
                        isActive: worker.isActive !== false,
                    },
                },
                { new: true, upsert: true, runValidators: true }
            ),

            WorkerAvailability.findOneAndUpdate(
                { workerId: worker._id },
                {
                    $setOnInsert: {
                        currentStatus:
                            worker.approvalStatus === "APPROVED"
                                ? "AVAILABLE"
                                : "INACTIVE",
                        availableFrom: now,
                    },
                    $set: {
                        isActive:
                            worker.isActive !== false &&
                            worker.approvalStatus === "APPROVED",
                    },
                },
                { new: true, upsert: true, runValidators: true }
            ),

            WorkerBaseLocation.findOneAndUpdate(
                { workerId: worker._id },
                {
                    $set: {
                        city: worker.city || "Pune",
                        area: Array.isArray(worker.serviceAreas)
                            ? worker.serviceAreas[0] || ""
                            : "",
                        serviceAreas: worker.serviceAreas || [],
                        isActive: worker.isActive !== false,
                    },
                },
                { new: true, upsert: true, runValidators: true }
            ),

            WorkerPerformanceProfile.findOneAndUpdate(
                { workerId: worker._id },
                {
                    $setOnInsert: {
                        attendanceScore: 70,
                        productivityScore: 60,
                        qualityScore: 70,
                        reliabilityScore: 70,
                        overallScore: 67,
                    },
                    $set: {
                        isActive: worker.isActive !== false,
                    },
                },
                { new: true, upsert: true, runValidators: true }
            ),
        ]);

    return {
        worker,
        skillProfile,
        availability,
        baseLocation,
        performanceProfile,
    };
}

export async function syncApprovedWorkersIntelligence({ limit = 200 } = {}) {
    const workers = await VendorUsers.find({
        approvalStatus: "APPROVED",
        isActive: true,
    })
        .select("_id")
        .limit(limit)
        .lean();

    const results = [];

    for (const worker of workers) {
        try {
            const result = await ensureWorkerIntelligenceProfile(worker._id);
            results.push({
                workerId: worker._id,
                success: true,
                skillProfileId: result.skillProfile?._id,
            });
        } catch (error) {
            results.push({
                workerId: worker._id,
                success: false,
                message: error.message,
            });
        }
    }

    return {
        success: true,
        total: workers.length,
        results,
    };
}