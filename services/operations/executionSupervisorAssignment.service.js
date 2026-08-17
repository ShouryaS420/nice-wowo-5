import mongoose from "mongoose";
import Staff from "../../models/Staff.js";
import WorkOrder from "../../models/workOrder/WorkOrder.js";
import SupervisorTask from "../../models/workOrder/SupervisorTask.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
import { ensureSupervisorDailyReportsForExecutionSupervisor } from "./supervisorDailyReport.service.js";
import { normalizeOpsRole } from "./operationRbac.service.js";

const SUPERVISOR_ROLES = ["SITE_SUPERVISOR", "SITE_ENGINEER"];
const ACTIVE_EXECUTION_STATUSES = ["ASSIGNED", "ACCEPTED", "REACHED_SITE", "SITE_READY", "WORKERS_VERIFIED", "MORNING_BRIEFED"];

function objectIdOrNull(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function toDateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return "";
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
}

function toNumberOrNull(value) {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function haversineMeters(a = {}, b = {}) {
    const lat1 = toNumberOrNull(a.latitude);
    const lon1 = toNumberOrNull(a.longitude);
    const lat2 = toNumberOrNull(b.latitude);
    const lon2 = toNumberOrNull(b.longitude);
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;

    const earth = 6371000;
    const toRad = (degree) => (degree * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const x =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(earth * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)));
}

function staffBaseLocation(staff = {}) {
    const base = staff.operationProfile?.baseLocation || {};
    return {
        address: cleanText(base.address),
        area: cleanText(base.area),
        city: cleanText(base.city),
        latitude: toNumberOrNull(base.latitude),
        longitude: toNumberOrNull(base.longitude),
    };
}

function staffSnapshot(staff = {}, siteSnapshot = {}) {
    if (!staff?._id) return { staffId: null, name: "", mobile: "", role: "", distanceMeters: null };
    return {
        staffId: staff._id,
        name: cleanText(staff.name || staff.fullName),
        mobile: cleanText(staff.mobile),
        role: cleanText(staff.role || "SITE_SUPERVISOR"),
        distanceMeters: haversineMeters(staffBaseLocation(staff), siteSnapshot),
    };
}

function buildSiteSnapshot(workOrder = {}, plan = {}) {
    const planSite = plan.siteSnapshot || {};
    const address = workOrder.addressSnapshot || workOrder.siteAddress || {};
    const location = workOrder.location || {};
    return {
        siteId: workOrder.siteId || null,
        name: cleanText(planSite.name || workOrder.workTitle || workOrder.workOrderNo || "Execution Site"),
        address: cleanText(planSite.address || address.fullAddress || address.address || workOrder.address || ""),
        area: cleanText(planSite.area || address.area || address.label || address.landmark || ""),
        city: cleanText(planSite.city || address.city || location.city || ""),
        latitude: toNumberOrNull(planSite.latitude ?? address.latitude ?? location.latitude),
        longitude: toNumberOrNull(planSite.longitude ?? address.longitude ?? location.longitude),
        radiusMeters: Number(planSite.radiusMeters || address.radiusMeters || 100),
    };
}

function buildSchedule(plan = {}, workOrder = {}) {
    const dateKey = cleanText(plan.selectedSlot?.dateKey || workOrder.remainingPayment?.selectedSlot?.dateKey || toDateKey());
    const baseDate = dateKey ? new Date(`${dateKey}T03:00:00.000Z`) : new Date();
    const expectedReachAt = new Date(baseDate);
    expectedReachAt.setUTCHours(3, 0, 0, 0); // 08:30 IST
    const workersExpectedAt = new Date(baseDate);
    workersExpectedAt.setUTCHours(3, 30, 0, 0); // 09:00 IST
    return { executionDateKey: dateKey, expectedReachAt, workersExpectedAt };
}

function buildBriefingContext(workOrder = {}, supervisorTask = null) {
    const workerPlan = workOrder.workerPlanning || workOrder.workerRequirement || {};
    const verification = workOrder.verification || {};
    const material = workOrder.materialAction || {};
    return {
        previousSiteVisitNotes: cleanText(supervisorTask?.notes || verification?.remarks || verification?.siteNotes || ""),
        materialNotes: cleanText(supervisorTask?.materialNotes || material?.remark || material?.notes || ""),
        feasibilityNotes: cleanText(supervisorTask?.decisionNotes || verification?.feasibilityNotes || verification?.decisionRemark || ""),
        workerRequirementSummary: cleanText(workerPlan.summary || workerPlan.remark || workerPlan.notes || ""),
        clientQuestions: cleanText(supervisorTask?.clientQuestions || verification?.clientQuestions || ""),
    };
}

async function countSupervisorAssignments(staffId, executionDateKey, excludeAssignmentId = null) {
    const query = {
        isActive: true,
        "assignedSupervisor.staffId": staffId,
        "schedule.executionDateKey": executionDateKey,
        status: { $in: ACTIVE_EXECUTION_STATUSES },
    };
    if (excludeAssignmentId) query._id = { $ne: excludeAssignmentId };
    return ExecutionSupervisorAssignment.countDocuments(query);
}

async function isSupervisorAvailable(staff, executionDateKey, excludeAssignmentId = null) {
    if (!staff?._id) return { ok: false, reason: "SUPERVISOR_NOT_FOUND" };
    if (!SUPERVISOR_ROLES.includes(String(staff.role || "").toUpperCase())) {
        return { ok: false, reason: "STAFF_ROLE_NOT_SUPERVISOR" };
    }
    if (staff.isActive === false) return { ok: false, reason: "SUPERVISOR_INACTIVE" };
    if (staff.operationProfile?.isAvailableForAssignment === false) {
        return { ok: false, reason: "SUPERVISOR_NOT_AVAILABLE_FOR_ASSIGNMENT" };
    }
    if (["PAUSED", "ON_LEAVE", "INACTIVE"].includes(String(staff.operationProfile?.assignmentStatus || "ACTIVE").toUpperCase())) {
        return { ok: false, reason: `SUPERVISOR_${staff.operationProfile.assignmentStatus}` };
    }
    const activeCount = await countSupervisorAssignments(staff._id, executionDateKey, excludeAssignmentId);
    const maxDaily = Number(staff.operationProfile?.maxDailyVerificationTasks || staff.operationProfile?.maxActiveTasks || 4);
    if (maxDaily > 0 && activeCount >= maxDaily) {
        return { ok: false, reason: "SUPERVISOR_DAILY_QUOTA_FULL", activeCount, maxDaily };
    }
    return { ok: true, reason: "AVAILABLE", activeCount, maxDaily };
}

async function findNearestAvailableSupervisor({ siteSnapshot, executionDateKey, excludeStaffId = null }) {
    const query = {
        role: { $in: SUPERVISOR_ROLES },
        isActive: true,
        "operationProfile.isAvailableForAssignment": { $ne: false },
        "operationProfile.assignmentStatus": { $nin: ["PAUSED", "ON_LEAVE", "INACTIVE"] },
    };
    if (excludeStaffId) query._id = { $ne: excludeStaffId };

    const candidates = await Staff.find(query).lean();
    const ranked = [];

    for (const candidate of candidates) {
        const availability = await isSupervisorAvailable(candidate, executionDateKey);
        if (!availability.ok) continue;
        ranked.push({
            staff: candidate,
            distanceMeters: haversineMeters(staffBaseLocation(candidate), siteSnapshot),
            activeCount: availability.activeCount || 0,
        });
    }

    ranked.sort((a, b) => {
        const distanceA = Number.isFinite(a.distanceMeters) ? a.distanceMeters : Number.MAX_SAFE_INTEGER;
        const distanceB = Number.isFinite(b.distanceMeters) ? b.distanceMeters : Number.MAX_SAFE_INTEGER;
        if (distanceA !== distanceB) return distanceA - distanceB;
        return a.activeCount - b.activeCount;
    });

    return { selected: ranked[0]?.staff || null, candidateCount: ranked.length };
}

export async function ensureExecutionSupervisorAssigned({ executionPlanId, workOrderId, poolId = null, source = "OPS13A" } = {}) {
    const planId = objectIdOrNull(executionPlanId);
    const orderId = objectIdOrNull(workOrderId);
    if (!planId && !orderId) {
        const err = new Error("executionPlanId or workOrderId is required.");
        err.statusCode = 400;
        throw err;
    }

    const plan = planId
        ? await OperationExecutionPlan.findById(planId)
        : await OperationExecutionPlan.findOne({ workOrderId: orderId, isActive: true }).sort({ createdAt: -1 });

    if (!plan) {
        const err = new Error("Operation execution plan not found.");
        err.statusCode = 404;
        throw err;
    }

    const workOrder = await WorkOrder.findById(plan.workOrderId).lean();
    if (!workOrder) {
        const err = new Error("WorkOrder not found for execution supervisor assignment.");
        err.statusCode = 404;
        throw err;
    }

    const existing = await ExecutionSupervisorAssignment.findOne({ executionPlanId: plan._id, isActive: true });
    const siteSnapshot = buildSiteSnapshot(workOrder, plan);
    const schedule = buildSchedule(plan, workOrder);
    const supervisorTask = await SupervisorTask.findOne({ workOrderId: workOrder._id, isActive: true }).sort({ updatedAt: -1 }).lean();
    const previousSupervisorId = objectIdOrNull(workOrder.assignment?.assignedSupervisorId || supervisorTask?.supervisorId);
    const warnings = [];

    let previousSupervisor = previousSupervisorId ? await Staff.findById(previousSupervisorId).lean() : null;
    let previousAvailability = previousSupervisor
        ? await isSupervisorAvailable(previousSupervisor, schedule.executionDateKey, existing?._id || null)
        : { ok: false, reason: "NO_PREVIOUS_SUPERVISOR" };

    let selectedSupervisor = null;
    let assignmentSource = "ATTENTION_REQUIRED";
    let candidateCount = 0;

    if (previousSupervisor && previousAvailability.ok) {
        selectedSupervisor = previousSupervisor;
        assignmentSource = "PREVIOUS_SUPERVISOR";
    } else {
        if (previousSupervisorId && !previousAvailability.ok) warnings.push(`Previous supervisor unavailable: ${previousAvailability.reason}`);
        const nearest = await findNearestAvailableSupervisor({
            siteSnapshot,
            executionDateKey: schedule.executionDateKey,
            excludeStaffId: previousSupervisorId,
        });
        selectedSupervisor = nearest.selected;
        candidateCount = nearest.candidateCount;
        assignmentSource = selectedSupervisor ? "AUTO_NEAREST" : "ATTENTION_REQUIRED";
    }

    const now = new Date();
    const assignment = await ExecutionSupervisorAssignment.findOneAndUpdate(
        { executionPlanId: plan._id, isActive: true },
        {
            $set: {
                executionPlanId: plan._id,
                workOrderId: workOrder._id,
                poolId: poolId || plan.poolId || null,
                clientId: workOrder.clientId || plan.clientId || null,
                previousSupervisor: staffSnapshot(previousSupervisor || {}, siteSnapshot),
                assignedSupervisor: staffSnapshot(selectedSupervisor || {}, siteSnapshot),
                assignmentSource,
                siteSnapshot,
                schedule,
                status: selectedSupervisor ? existing?.status || "ASSIGNED" : "ATTENTION_REQUIRED",
                availabilityCheck: {
                    previousSupervisorAvailable: Boolean(previousSupervisor && previousAvailability.ok),
                    previousSupervisorReason: previousAvailability.reason || "",
                    chosenDistanceMeters: selectedSupervisor ? haversineMeters(staffBaseLocation(selectedSupervisor), siteSnapshot) : null,
                    candidateCount,
                    reason: selectedSupervisor
                        ? assignmentSource === "PREVIOUS_SUPERVISOR"
                            ? "Previous supervisor reused for execution duty."
                            : "Nearest available supervisor assigned for execution duty."
                        : "No available execution supervisor found.",
                },
                briefingContext: buildBriefingContext(workOrder, supervisorTask),
                "meta.source": source,
                "meta.warnings": warnings,
                "meta.assignedAt": existing?.meta?.assignedAt || now,
                "meta.lastCalculatedAt": now,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    plan.executionSupervisor = {
        assignmentId: assignment._id,
        staffId: assignment.assignedSupervisor?.staffId || null,
        name: assignment.assignedSupervisor?.name || "",
        mobile: assignment.assignedSupervisor?.mobile || "",
        role: assignment.assignedSupervisor?.role || "",
        assignmentSource: assignment.assignmentSource,
        assignedAt: assignment.meta?.assignedAt || now,
        status: assignment.status,
    };
    if (!assignment.assignedSupervisor?.staffId) {
        plan.status = "ATTENTION_REQUIRED";
        plan.meta.lastError = "Execution supervisor assignment required before site execution.";
    }
    await plan.save();

    let dailyReports = [];
    if (assignment.assignedSupervisor?.staffId) {
        const ensured = await ensureSupervisorDailyReportsForExecutionSupervisor(assignment._id);
        dailyReports = ensured.reports || [];
    }

    return {
        success: Boolean(assignment.assignedSupervisor?.staffId),
        assignment,
        dailyReports,
        warnings,
    };
}

export async function listExecutionSupervisorAssignments(params = {}, actor = {}) {
    const query = { isActive: true };
    const id = objectIdOrNull(params.assignmentId);
    if (id) query._id = id;
    if (params.workOrderId && objectIdOrNull(params.workOrderId)) query.workOrderId = objectIdOrNull(params.workOrderId);
    if (params.executionPlanId && objectIdOrNull(params.executionPlanId)) query.executionPlanId = objectIdOrNull(params.executionPlanId);
    if (params.status) query.status = String(params.status).toUpperCase();

    const actorRole = normalizeOpsRole(actor.role || actor.staffRole || actor.operationRole || actor.type || actor.designation || actor.profile?.role || "");
    const actorStaffId = objectIdOrNull(actor.staffId || actor._id || actor.id || actor.userId);
    if (actorStaffId && SUPERVISOR_ROLES.includes(actorRole)) {
        query["assignedSupervisor.staffId"] = actorStaffId;
    }

    const assignments = await ExecutionSupervisorAssignment.find(query)
        .sort({ "schedule.executionDateKey": 1, createdAt: -1 })
        .limit(Number(params.limit) || 50)
        .lean();

    return assignments;
}

export async function markExecutionSupervisorReachedSite(assignmentId, payload = {}, actor = {}) {
    const id = objectIdOrNull(assignmentId);
    if (!id) {
        const err = new Error("Invalid execution supervisor assignment id.");
        err.statusCode = 400;
        throw err;
    }

    const assignment = await ExecutionSupervisorAssignment.findById(id);
    if (!assignment || !assignment.isActive) {
        const err = new Error("Execution supervisor assignment not found.");
        err.statusCode = 404;
        throw err;
    }

    const actorStaffId = objectIdOrNull(actor.staffId || actor._id || actor.id);
    if (actorStaffId && assignment.assignedSupervisor?.staffId && String(actorStaffId) !== String(assignment.assignedSupervisor.staffId)) {
        const err = new Error("You are not assigned to this execution supervisor duty.");
        err.statusCode = 403;
        throw err;
    }

    assignment.reachedSite = {
        at: new Date(),
        lat: toNumberOrNull(payload.lat ?? payload.latitude),
        lng: toNumberOrNull(payload.lng ?? payload.longitude),
        accuracyM: toNumberOrNull(payload.accuracyM ?? payload.accuracy),
        photoUrl: cleanText(payload.photoUrl || payload.photo?.url || payload.photo?.uri),
        remark: cleanText(payload.remark),
    };
    assignment.status = "REACHED_SITE";
    await assignment.save();
    return assignment;
}

export async function refreshExecutionSupervisorAssignment(assignmentId) {
    const assignment = await ExecutionSupervisorAssignment.findById(assignmentId).lean();
    if (!assignment) {
        const err = new Error("Execution supervisor assignment not found.");
        err.statusCode = 404;
        throw err;
    }
    return ensureExecutionSupervisorAssigned({
        executionPlanId: assignment.executionPlanId,
        workOrderId: assignment.workOrderId,
        poolId: assignment.poolId,
        source: "OPS13A_REFRESH",
    });
}
