// controllers/assignmentEngineController.js

import {
    findBestSupervisorForZone,
    getEligibleSupervisorsForZone,
} from "../services/assignmentEngineService.js";

const serializeStaff = (staff) => {
    if (!staff) return null;

    return {
        _id: staff._id,
        name: staff.name,
        mobile: staff.mobile,
        role: staff.role,
        isActive: staff.isActive,
        operationProfile: staff.operationProfile,
    };
};

const serializeZone = (zone) => {
    if (!zone) return null;

    return {
        _id: zone._id,
        name: zone.name,
        code: zone.code,
        city: zone.city,
        areaTags: zone.areaTags,
        center: zone.center,
        areaSqKm: zone.areaSqKm,
    };
};

const serializeCandidate = (candidate) => {
    if (!candidate) return null;

    return {
        staff: serializeStaff(candidate.staff),
        zone: serializeZone(candidate.zone),
        assignment: {
            _id: candidate.assignment?._id,
            assignmentType: candidate.assignmentType,
            priorityRank: candidate.priorityRank,
            fallbackAllowed: candidate.fallbackAllowed,
        },
        score: candidate.score,
        activeTaskCount: candidate.activeTaskCount,
        todayTaskCount: candidate.todayTaskCount,
        maxActiveTasks: candidate.maxActiveTasks,
        maxDailyVerificationTasks: candidate.maxDailyVerificationTasks,
    };
};

export const testEligibleSupervisorsForZone = async (req, res) => {
    try {
        const { zoneId } = req.body;

        const result = await getEligibleSupervisorsForZone(zoneId);

        return res.status(result.success ? 200 : 400).json({
            success: result.success,
            message: result.message,
            zone: serializeZone(result.zone),
            candidates: (result.candidates || []).map(serializeCandidate),
            rejected: result.rejected || [],
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const testBestSupervisorForZone = async (req, res) => {
    try {
        const { zoneId } = req.body;

        const result = await findBestSupervisorForZone(zoneId);

        return res.status(result.success ? 200 : 404).json({
            success: result.success,
            message: result.message,
            zone: serializeZone(result.zone),
            selected: serializeCandidate(result.selected),
            candidates: (result.candidates || []).map(serializeCandidate),
            rejected: result.rejected || [],
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};