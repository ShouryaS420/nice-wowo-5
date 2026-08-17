// services/assignmentEngineService.js

import mongoose from "mongoose";
import StaffZoneAssignment from "../models/StaffZoneAssignment.js";
import OperatingZone from "../models/OperatingZone.js";
import {
    getSupervisorActiveTaskCount,
    getSupervisorTodayTaskCount,
} from "./supervisorTaskCounterService.js";

const ACTIVE_ASSIGNMENT_STATUS = "ACTIVE";

const normalizeObjectId = (value) => {
    if (!value) return null;
    return mongoose.Types.ObjectId.isValid(value) ? value : null;
};

const getStaffId = (staff) => staff?._id || staff?.id;

const isStaffEligibleForAssignment = (staff) => {
    if (!staff) {
        return {
            eligible: false,
            reason: "Staff missing.",
        };
    }

    if (staff.isActive === false) {
        return {
            eligible: false,
            reason: "Staff is inactive.",
        };
    }

    const profile = staff.operationProfile || {};

    if (profile.isAvailableForAssignment === false) {
        return {
            eligible: false,
            reason: "Staff is not available for assignment.",
        };
    }

    if (
        profile.assignmentStatus &&
        profile.assignmentStatus !== ACTIVE_ASSIGNMENT_STATUS
    ) {
        return {
            eligible: false,
            reason: `Staff assignment status is ${profile.assignmentStatus}.`,
        };
    }

    return {
        eligible: true,
        reason: "Eligible.",
    };
};

export const calculateAssignmentScore = ({
    assignmentType,
    priorityRank,
    activeTaskCount,
    todayTaskCount,
    maxActiveTasks,
    maxDailyVerificationTasks,
}) => {
    const safePriority = Math.max(Number(priorityRank || 1), 1);
    const safeActiveTasks = Math.max(Number(activeTaskCount || 0), 0);
    const safeTodayTasks = Math.max(Number(todayTaskCount || 0), 0);

    const safeMaxActive = Math.max(Number(maxActiveTasks || 8), 1);
    const safeMaxDaily = Math.max(Number(maxDailyVerificationTasks || 4), 1);

    const activeLoadRatio = safeActiveTasks / safeMaxActive;
    const dailyLoadRatio = safeTodayTasks / safeMaxDaily;

    const typeBonus = assignmentType === "PRIMARY" ? 18 : 8;
    const priorityPenalty = safePriority * 3;
    const activeLoadPenalty = activeLoadRatio * 45;
    const dailyLoadPenalty = dailyLoadRatio * 25;

    const score =
        100 + typeBonus - priorityPenalty - activeLoadPenalty - dailyLoadPenalty;

    return Number(Math.max(score, 0).toFixed(2));
};

export const getEligibleSupervisorsForZone = async (zoneId) => {
    const validZoneId = normalizeObjectId(zoneId);

    if (!validZoneId) {
        return {
            success: false,
            message: "Valid zoneId is required.",
            zone: null,
            candidates: [],
            rejected: [],
        };
    }

    const zone = await OperatingZone.findById(validZoneId);

    if (!zone) {
        return {
            success: false,
            message: "Operating zone not found.",
            zone: null,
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
        const staffId = getStaffId(staff);

        const eligibility = isStaffEligibleForAssignment(staff);

        if (!eligibility.eligible) {
            rejected.push({
                staffId,
                staffName: staff?.name || "",
                assignmentId: assignment._id,
                reason: eligibility.reason,
            });
            continue;
        }

        const profile = staff.operationProfile || {};
        const maxActiveTasks = Number(profile.maxActiveTasks || 8);
        const maxDailyVerificationTasks = Number(
            profile.maxDailyVerificationTasks || 4
        );

        const activeTaskCount = await getSupervisorActiveTaskCount(staffId);
        const todayTaskCount = await getSupervisorTodayTaskCount(staffId);

        if (activeTaskCount >= maxActiveTasks) {
            rejected.push({
                staffId,
                staffName: staff?.name || "",
                assignmentId: assignment._id,
                reason: "Max active task capacity reached.",
                activeTaskCount,
                maxActiveTasks,
            });
            continue;
        }

        if (todayTaskCount >= maxDailyVerificationTasks) {
            rejected.push({
                staffId,
                staffName: staff?.name || "",
                assignmentId: assignment._id,
                reason: "Max daily verification capacity reached.",
                todayTaskCount,
                maxDailyVerificationTasks,
            });
            continue;
        }

        const score = calculateAssignmentScore({
            assignmentType: assignment.assignmentType,
            priorityRank: assignment.priorityRank,
            activeTaskCount,
            todayTaskCount,
            maxActiveTasks,
            maxDailyVerificationTasks,
        });

        candidates.push({
            staff,
            assignment,
            zone,
            score,
            activeTaskCount,
            todayTaskCount,
            maxActiveTasks,
            maxDailyVerificationTasks,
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
        message: "Eligible supervisors calculated successfully.",
        zone,
        candidates,
        rejected,
    };
};

export const findBestSupervisorForZone = async (zoneId) => {
    const result = await getEligibleSupervisorsForZone(zoneId);

    if (!result.success) {
        return {
            success: false,
            message: result.message,
            zone: result.zone,
            selected: null,
            candidates: [],
            rejected: result.rejected || [],
        };
    }

    const selected = result.candidates[0] || null;

    if (!selected) {
        return {
            success: false,
            message: "No eligible supervisor found for this zone.",
            zone: result.zone,
            selected: null,
            candidates: [],
            rejected: result.rejected,
        };
    }

    return {
        success: true,
        message: "Best supervisor selected successfully.",
        zone: result.zone,
        selected,
        candidates: result.candidates,
        rejected: result.rejected,
    };
};