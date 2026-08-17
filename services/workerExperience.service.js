import WorkerSkillProfile from "../models/intelligence/WorkerSkillProfile.js";

function cleanString(value) {
    return String(value || "").trim();
}

function cleanUpper(value) {
    return cleanString(value).toUpperCase();
}

function cleanStringArray(value) {
    if (!Array.isArray(value)) return [];
    return Array.from(
        new Set(
            value
                .map((item) => cleanString(item))
                .filter(Boolean)
        )
    );
}

function cleanProofArray(value) {
    if (!Array.isArray(value)) return [];

    return value
        .map((item) => ({
            url: cleanString(item?.url),
            type: ["PHOTO", "VIDEO", "DOCUMENT", "OTHER"].includes(item?.type)
                ? item.type
                : "PHOTO",
            label: cleanString(item?.label),
            uploadedAt: item?.uploadedAt ? new Date(item.uploadedAt) : new Date(),
        }))
        .filter((item) => item.url);
}

function normalizePreviousRole(value) {
    const role = cleanUpper(value);

    const allowed = new Set([
        "",
        "HELPER",
        "WORKER",
        "LEAD_WORKER",
        "MUKADAM",
        "SUPERVISOR",
        "CONTRACTOR_TEAM_MEMBER",
    ]);

    return allowed.has(role) ? role : "";
}

function calculateSkillBand(years = 0, previousRole = "") {
    const exp = Number(years || 0);
    const role = cleanUpper(previousRole);

    if (role === "MUKADAM" || role === "SUPERVISOR") return "MASTER";
    if (role === "LEAD_WORKER" && exp >= 8) return "MASTER";
    if (exp >= 8 || role === "LEAD_WORKER") return "SENIOR";
    if (exp >= 4) return "SKILLED";
    if (exp >= 2) return "SEMI_SKILLED";
    if (exp > 0) return "HELPER";

    return "UNKNOWN";
}

function calculateExperienceScreenScore({
    claimedExperienceYears = 0,
    previousWorkTypes = [],
    previousRole = "",
    toolsKnowledge = [],
    pastWorkProof = [],
    referenceContact = {},
}) {
    let score = 0;

    const years = Number(claimedExperienceYears || 0);

    if (years >= 10) score += 35;
    else if (years >= 7) score += 30;
    else if (years >= 4) score += 24;
    else if (years >= 2) score += 16;
    else if (years > 0) score += 8;

    const role = cleanUpper(previousRole);
    if (role === "MUKADAM" || role === "SUPERVISOR") score += 18;
    else if (role === "LEAD_WORKER") score += 15;
    else if (role === "WORKER") score += 8;
    else if (role === "HELPER") score += 4;

    score += Math.min(previousWorkTypes.length * 4, 16);
    score += Math.min(toolsKnowledge.length * 3, 15);

    if (pastWorkProof.length >= 3) score += 10;
    else if (pastWorkProof.length >= 1) score += 6;

    if (cleanString(referenceContact?.mobile)) score += 6;
    if (cleanString(referenceContact?.siteName)) score += 4;

    return Math.max(0, Math.min(100, score));
}

function calculateSkillConfidence(score, proofCount, hasReference) {
    if (score >= 80 && proofCount >= 1 && hasReference) return "HIGH";
    if (score >= 60) return "MEDIUM";
    if (score >= 35) return "LOW";
    return "UNKNOWN";
}

function mapSkillBandToCategory(skillBand) {
    switch (skillBand) {
        case "MASTER":
            return "MASTER";
        case "SENIOR":
        case "SKILLED":
            return "SKILLED";
        case "SEMI_SKILLED":
            return "SEMISKILLED";
        case "HELPER":
        default:
            return "HELPER";
    }
}

function mapSkillBandToLevel(skillBand) {
    switch (skillBand) {
        case "MASTER":
            return 10;
        case "SENIOR":
            return 8;
        case "SKILLED":
            return 6;
        case "SEMI_SKILLED":
            return 4;
        case "HELPER":
            return 2;
        default:
            return 1;
    }
}

export function buildExperienceProfilePayload(payload = {}) {
    const claimedTrade = cleanUpper(payload.claimedTrade);
    const claimedSkills = cleanStringArray(payload.claimedSkills);
    const previousWorkTypes = cleanStringArray(payload.previousWorkTypes).map((v) => v.toUpperCase());
    const toolsKnowledge = cleanStringArray(payload.toolsKnowledge).map((v) => v.toUpperCase());
    const pastWorkProof = cleanProofArray(payload.pastWorkProof);

    const claimedExperienceYears = Math.max(
        0,
        Math.min(60, Number(payload.claimedExperienceYears || 0))
    );

    const previousRole = normalizePreviousRole(payload.previousRole);

    const referenceContact = {
        name: cleanString(payload.referenceContact?.name),
        mobile: cleanString(payload.referenceContact?.mobile),
        relationship: cleanString(payload.referenceContact?.relationship),
        siteName: cleanString(payload.referenceContact?.siteName),
    };

    const skillBand = calculateSkillBand(claimedExperienceYears, previousRole);

    const experienceScreenScore = calculateExperienceScreenScore({
        claimedExperienceYears,
        previousWorkTypes,
        previousRole,
        toolsKnowledge,
        pastWorkProof,
        referenceContact,
    });

    const skillConfidence = calculateSkillConfidence(
        experienceScreenScore,
        pastWorkProof.length,
        Boolean(referenceContact.mobile)
    );

    return {
        claimedTrade,
        claimedSkills,
        claimedExperienceYears,
        previousWorkTypes,
        previousRole,
        toolsKnowledge,
        pastWorkProof,
        referenceContact,
        skillBand,
        skillConfidence,
        experienceScreenScore,
        screeningStatus: claimedTrade ? "DECLARED" : "NOT_STARTED",
        lastUpdatedAt: new Date(),
    };
}

export function buildExperienceSummary(user) {
    const externalExperience = user?.externalExperience || {};
    const warkrTrust = user?.warkrTrust || {};
    const trialWork = user?.trialWork || {};

    return {
        claimedTrade: externalExperience.claimedTrade || "",
        claimedExperienceYears: externalExperience.claimedExperienceYears || 0,
        previousRole: externalExperience.previousRole || "",
        skillBand: externalExperience.skillBand || "UNKNOWN",
        skillConfidence: externalExperience.skillConfidence || "UNKNOWN",
        experienceScreenScore: externalExperience.experienceScreenScore || 0,
        screeningStatus: externalExperience.screeningStatus || "NOT_STARTED",

        warkrTrustLevel: warkrTrust.trustLevel || "UNKNOWN",
        warkrTrustScore: warkrTrust.trustScore ?? 50,
        platformHistoryStatus: warkrTrust.platformHistoryStatus || "NO_DATA",
        onboardingTrustStatus: warkrTrust.onboardingTrustStatus || "NEW_UNKNOWN",

        trialStatus: trialWork.currentTrialStatus || "NOT_STARTED",
        requiredTrialJobs: trialWork.requiredTrialJobs ?? 3,
        completedTrialJobs: trialWork.completedTrialJobs || 0,
        passedTrialJobs: trialWork.passedTrialJobs || 0,
        failedTrialJobs: trialWork.failedTrialJobs || 0,
        fastTrackEligible: Boolean(trialWork.fastTrackEligible),
    };
}

export async function syncExperienceToWorkerSkillProfile(user) {
    if (!user?._id) return null;

    const external = user.externalExperience || {};
    const claimedTrade = external.claimedTrade || "";

    if (!claimedTrade) return null;

    const skillBand = external.skillBand || "UNKNOWN";
    const skillLevel = mapSkillBandToLevel(skillBand);
    const skillCategory = mapSkillBandToCategory(skillBand);
    const skillScore = Math.max(20, Math.min(100, external.experienceScreenScore || 40));

    const tradeEntry = {
        tradeKey: claimedTrade,
        tradeName: claimedTrade.replaceAll("_", " "),
        skillLevel,
        experienceMonths: Math.round((external.claimedExperienceYears || 0) * 12),
        isPrimary: true,
        isVerified: false,
        skillConfidence: external.skillConfidence || "UNKNOWN",
        source: "EXPERIENCE_PROFILE",
    };

    const profile = await WorkerSkillProfile.findOne({ workerId: user._id });

    if (!profile) {
        return WorkerSkillProfile.create({
            workerId: user._id,
            primaryTrade: {
                tradeKey: claimedTrade,
                tradeName: claimedTrade.replaceAll("_", " "),
            },
            trades: [tradeEntry],
            skillCategory,
            skillScore,
            skillConfidence: external.skillConfidence || "UNKNOWN",
            verificationStatus: "UNVERIFIED",
            externalExperienceSnapshot: {
                claimedTrade,
                claimedExperienceYears: external.claimedExperienceYears || 0,
                previousRole: external.previousRole || "",
                skillBand,
                skillConfidence: external.skillConfidence || "UNKNOWN",
                experienceScreenScore: external.experienceScreenScore || 0,
                screeningStatus: external.screeningStatus || "DECLARED",
                syncedAt: new Date(),
            },
            lastSyncedFromVendorAt: new Date(),
            isActive: true,
        });
    }

    const existingTrades = Array.isArray(profile.trades) ? profile.trades : [];
    const otherTrades = existingTrades.filter((t) => t.tradeKey !== claimedTrade);

    profile.primaryTrade = {
        tradeKey: claimedTrade,
        tradeName: claimedTrade.replaceAll("_", " "),
    };

    profile.trades = [tradeEntry, ...otherTrades.map((trade) => ({
        ...trade.toObject?.() || trade,
        isPrimary: false,
    }))];

    profile.skillCategory = skillCategory;
    profile.skillScore = skillScore;
    profile.skillConfidence = external.skillConfidence || "UNKNOWN";
    profile.externalExperienceSnapshot = {
        claimedTrade,
        claimedExperienceYears: external.claimedExperienceYears || 0,
        previousRole: external.previousRole || "",
        skillBand,
        skillConfidence: external.skillConfidence || "UNKNOWN",
        experienceScreenScore: external.experienceScreenScore || 0,
        screeningStatus: external.screeningStatus || "DECLARED",
        syncedAt: new Date(),
    };
    profile.lastSyncedFromVendorAt = new Date();

    return profile.save();
}

export async function updateWorkerExperienceProfile(user, payload) {
    const externalPayload = buildExperienceProfilePayload(payload);

    user.externalExperience = {
        ...(user.externalExperience?.toObject?.() || user.externalExperience || {}),
        ...externalPayload,
    };

    user.warkrTrust = {
        ...(user.warkrTrust?.toObject?.() || user.warkrTrust || {}),
        trustLevel: user.warkrTrust?.trustLevel && user.warkrTrust.trustLevel !== "UNKNOWN"
            ? user.warkrTrust.trustLevel
            : "TRIAL",
        trustScore: user.warkrTrust?.trustScore ?? 50,
        platformHistoryStatus: user.warkrTrust?.platformHistoryStatus || "NO_DATA",
        onboardingTrustStatus: "EXPERIENCE_DECLARED",
        lastEvaluatedAt: new Date(),
    };

    user.trialWork = {
        ...(user.trialWork?.toObject?.() || user.trialWork || {}),
        requiredTrialJobs: user.trialWork?.requiredTrialJobs ?? 3,
        completedTrialJobs: user.trialWork?.completedTrialJobs || 0,
        passedTrialJobs: user.trialWork?.passedTrialJobs || 0,
        failedTrialJobs: user.trialWork?.failedTrialJobs || 0,
        currentTrialStatus: user.trialWork?.currentTrialStatus || "NOT_STARTED",
        fastTrackEligible: false,
    };

    await user.save();
    await syncExperienceToWorkerSkillProfile(user);

    return buildExperienceSummary(user);
}