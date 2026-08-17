import mongoose from "mongoose";
import StaffZoneAssignment from "../models/StaffZoneAssignment.js";
import {
    getSupervisorActiveTaskCount,
    getSupervisorLastAssignedTask,
    getSupervisorTodayAssignedCount,
} from "./supervisorWorkloadService.js";

const ACTIVE_ASSIGNMENT_STATUS = "ACTIVE";

const normalizeObjectId = (value) => {
    if (!value) return null;
    return mongoose.Types.ObjectId.isValid(value) ? value : null;
};

const getStaffName = (staff) => {
    return staff?.name || staff?.fullName || staff?.mobile || "Unnamed Staff";
};

const getHoursSinceLastAssignment = (lastTask) => {
    const date = lastTask?.timing?.assignedAt || lastTask?.createdAt;
    if (!date) return 999;

    const diffMs = Date.now() - new Date(date).getTime();
    return Math.max(diffMs / (1000 * 60 * 60), 0);
};

const isStaffEligible = (staff) => {
    if (!staff) {
        return { eligible: false, reason: "Staff record missing." };
    }

    if (staff.isActive === false) {
        return { eligible: false, reason: "Staff is inactive." };
    }

    const profile = staff.operationProfile || {};

    if (profile.isAvailableForAssignment === false) {
        return { eligible: false, reason: "Staff is not available for assignment." };
    }

    if (profile.assignmentStatus && profile.assignmentStatus !== ACTIVE_ASSIGNMENT_STATUS) {
        return {
            eligible: false,
            reason: `Staff assignment status is ${profile.assignmentStatus}.`,
        };
    }

    return { eligible: true, reason: "Eligible." };
};

export const calculateSupervisorAssignmentScore = ({
    assignmentType,
    priorityRank,
    activeTaskCount,
    todayTaskCount,
    maxActiveTasks,
    maxDailyVerificationTasks,
    hoursSinceLastAssignment,
}) => {
    const safePriority = Math.max(Number(priorityRank || 1), 1);
    const safeActiveTasks = Math.max(Number(activeTaskCount || 0), 0);
    const safeTodayTasks = Math.max(Number(todayTaskCount || 0), 0);
    const safeMaxActive = Math.max(Number(maxActiveTasks || 8), 1);
    const safeMaxDaily = Math.max(Number(maxDailyVerificationTasks || 4), 1);
    const safeHoursSinceLast = Math.max(Number(hoursSinceLastAssignment || 0), 0);

    const activeLoadRatio = safeActiveTasks / safeMaxActive;
    const dailyLoadRatio = safeTodayTasks / safeMaxDaily;

    const zoneTypeBonus = assignmentType === "PRIMARY" ? 25 : 10;
    const priorityPenalty = safePriority * 3;
    const activeLoadPenalty = activeLoadRatio * 45;
    const dailyLoadPenalty = dailyLoadRatio * 25;
    const roundRobinFairnessBonus = Math.min(safeHoursSinceLast * 1.4, 20);

    const score =
        100 +
        zoneTypeBonus +
        roundRobinFairnessBonus -
        priorityPenalty -
        activeLoadPenalty -
        dailyLoadPenalty;

    return Number(Math.max(score, 0).toFixed(2));
};

export const getScoredSupervisorsForZone = async ({ zoneId }) => {
    const validZoneId = normalizeObjectId(zoneId);

    if (!validZoneId) {
        return {
            success: false,
            message: "Valid zoneId is required.",
            candidates: [],
            rejected: [],
        };
    }

    const assignments = await StaffZoneAssignment.find({
        zoneId: validZoneId,
        isActive: true,
    })
        .populate("staffId")
        .populate("zoneId", "name code city areaTags center areaSqKm")
        .sort({
            assignmentType: 1,
            priorityRank: 1,
            createdAt: 1,
        });

    const candidates = [];
    const rejected = [];

    for (const assignment of assignments) {
        const staff = assignment.staffId;

        const eligibility = isStaffEligible(staff);

        if (!eligibility.eligible) {
            rejected.push({
                staffId: staff?._id || null,
                staffName: getStaffName(staff),
                assignmentId: assignment._id,
                reason: eligibility.reason,
            });
            continue;
        }

        const profile = staff.operationProfile || {};

        const maxActiveTasks = Number(profile.maxActiveTasks || 8);
        const maxDailyVerificationTasks = Number(profile.maxDailyVerificationTasks || 4);

        const activeTaskCount = await getSupervisorActiveTaskCount(staff._id);
        const todayTaskCount = await getSupervisorTodayAssignedCount(staff._id);
        const lastTask = await getSupervisorLastAssignedTask(staff._id);

        if (activeTaskCount >= maxActiveTasks) {
            rejected.push({
                staffId: staff._id,
                staffName: getStaffName(staff),
                assignmentId: assignment._id,
                reason: "Maximum active task capacity reached.",
                activeTaskCount,
                maxActiveTasks,
            });
            continue;
        }

        if (todayTaskCount >= maxDailyVerificationTasks) {
            rejected.push({
                staffId: staff._id,
                staffName: getStaffName(staff),
                assignmentId: assignment._id,
                reason: "Maximum daily verification capacity reached.",
                todayTaskCount,
                maxDailyVerificationTasks,
            });
            continue;
        }

        const hoursSinceLastAssignment = getHoursSinceLastAssignment(lastTask);

        const score = calculateSupervisorAssignmentScore({
            assignmentType: assignment.assignmentType,
            priorityRank: assignment.priorityRank,
            activeTaskCount,
            todayTaskCount,
            maxActiveTasks,
            maxDailyVerificationTasks,
            hoursSinceLastAssignment,
        });

        candidates.push({
            staff,
            assignment,
            zone: assignment.zoneId,
            score,
            activeTaskCount,
            todayTaskCount,
            maxActiveTasks,
            maxDailyVerificationTasks,
            hoursSinceLastAssignment,
            assignmentType: assignment.assignmentType,
            priorityRank: assignment.priorityRank,
            fallbackAllowed: assignment.fallbackAllowed,
        });
    }

    candidates.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;

        if (a.assignmentType !== b.assignmentType) {
            return a.assignmentType === "PRIMARY" ? -1 : 1;
        }

        if (a.priorityRank !== b.priorityRank) {
            return a.priorityRank - b.priorityRank;
        }

        return a.activeTaskCount - b.activeTaskCount;
    });

    return {
        success: true,
        message: "Supervisor candidates scored successfully.",
        candidates,
        rejected,
    };
};

export const findBestSupervisorForZone = async ({ zoneId }) => {
    const result = await getScoredSupervisorsForZone({ zoneId });

    if (!result.success) {
        return {
            ...result,
            selected: null,
        };
    }

    const selected = result.candidates[0] || null;

    if (!selected) {
        return {
            success: false,
            message: "No eligible supervisor found for this zone.",
            selected: null,
            candidates: [],
            rejected: result.rejected,
        };
    }

    return {
        success: true,
        message: "Best supervisor selected successfully.",
        selected,
        candidates: result.candidates,
        rejected: result.rejected,
    };
};