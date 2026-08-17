import mongoose from "mongoose";
import WorkOrder from "../../models/workOrder/WorkOrder.js";

export const OPS_STAFF_ROLES = Object.freeze({
    WORKER_STATION_MANAGER: "WORKER_STATION_MANAGER",
    LABOUR_INCHARGE: "LABOUR_INCHARGE",
    TRANSPORT_DRIVER: "TRANSPORT_DRIVER",
    SITE_SUPERVISOR: "SITE_SUPERVISOR",
    SITE_ENGINEER: "SITE_ENGINEER",
});

const ROLE_ALIASES = Object.freeze({
    STATION_MANAGER: OPS_STAFF_ROLES.WORKER_STATION_MANAGER,
    WORKER_STATION_MANAGER: OPS_STAFF_ROLES.WORKER_STATION_MANAGER,
    LABOUR_INCHARGE: OPS_STAFF_ROLES.LABOUR_INCHARGE,
    LABOR_INCHARGE: OPS_STAFF_ROLES.LABOUR_INCHARGE,
    TRANSPORT_DRIVER: OPS_STAFF_ROLES.TRANSPORT_DRIVER,
    BUS_DRIVER: OPS_STAFF_ROLES.TRANSPORT_DRIVER,
    DRIVER: OPS_STAFF_ROLES.TRANSPORT_DRIVER,
    SITE_SUPERVISOR: OPS_STAFF_ROLES.SITE_SUPERVISOR,
    SITE_ENGINEER: OPS_STAFF_ROLES.SITE_ENGINEER,
    SUPERVISOR: OPS_STAFF_ROLES.SITE_SUPERVISOR,
});

const PRIVILEGED_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "OPERATIONS_ADMIN", "OPS_ADMIN"]);
const SUPERVISOR_ROLES = new Set([OPS_STAFF_ROLES.SITE_SUPERVISOR, OPS_STAFF_ROLES.SITE_ENGINEER]);

export function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

export function normalizeOpsRole(role) {
    const key = String(role || "").trim().toUpperCase();
    return ROLE_ALIASES[key] || key || "";
}

export function getStaffContext(req = {}) {
    const staff = req.staff || req.user || req.auth || {};
    const staffId = staff._id || staff.id || staff.staffId || staff.userId || null;
    const role = normalizeOpsRole(staff.role || staff.staffRole || staff.operationRole || staff.type || staff.designation || staff.profile?.role || "");
    return {
        staff,
        staffId: staffId ? String(staffId) : null,
        staffObjectId: asObjectId(staffId),
        role,
        isStationManager: role === OPS_STAFF_ROLES.WORKER_STATION_MANAGER,
        isLabourIncharge: role === OPS_STAFF_ROLES.LABOUR_INCHARGE,
        isTransportDriver: role === OPS_STAFF_ROLES.TRANSPORT_DRIVER,
        isSupervisor: SUPERVISOR_ROLES.has(role),
        isPrivileged: PRIVILEGED_ROLES.has(role),
    };
}

export function requireOpsStaff(staffContext = {}) {
    if (!staffContext.staffObjectId) {
        const err = new Error("Staff authentication is required for this operation.");
        err.statusCode = 401;
        throw err;
    }
}

export function assertRole(staffContext = {}, allowedRoles = [], message = "This role is not allowed for this operation.") {
    requireOpsStaff(staffContext);
    if (staffContext.isPrivileged) return;
    const normalizedAllowed = allowedRoles.map(normalizeOpsRole);
    if (!normalizedAllowed.includes(staffContext.role)) {
        const err = new Error(message);
        err.statusCode = 403;
        err.details = { role: staffContext.role, allowedRoles: normalizedAllowed };
        throw err;
    }
}

export function applyReadinessTaskScope(query = {}, staffContext = {}) {
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return query;
    if (staffContext.isLabourIncharge) query["assignedLabourIncharge.staffId"] = staffContext.staffObjectId;
    else if (staffContext.isStationManager) query["assignedStationManager.staffId"] = staffContext.staffObjectId;
    else if (staffContext.isTransportDriver) query["assignedDriver.staffId"] = staffContext.staffObjectId;
    else {
        query._id = { $exists: false };
    }
    return query;
}

export function applyTransportTripScope(query = {}, staffContext = {}) {
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return query;
    if (staffContext.isTransportDriver) {
        query.$or = [
            { "assignedDriver.staffId": staffContext.staffObjectId },
            { "assignedVehicle.driverStaffId": staffContext.staffObjectId },
        ];
    } else if (staffContext.isLabourIncharge) query["assignedLabourIncharge.staffId"] = staffContext.staffObjectId;
    else if (staffContext.isStationManager) query["assignedStationManager.staffId"] = staffContext.staffObjectId;
    else {
        query._id = { $exists: false };
    }
    return query;
}

export function applySupervisorReportScope(query = {}, staffContext = {}) {
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return query;
    if (staffContext.isSupervisor) query["supervisor.staffId"] = staffContext.staffObjectId;
    else {
        query._id = { $exists: false };
    }
    return query;
}

export function applyAlertScope(query = {}, staffContext = {}) {
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return query;
    query["recipients.staffId"] = staffContext.staffObjectId;
    return query;
}

export async function getWorkOrderIdsAssignedToSupervisor(staffContext = {}) {
    if (!staffContext?.staffObjectId) return [];
    const orders = await WorkOrder.find({
        "assignment.assignedSupervisorId": staffContext.staffObjectId,
    }).select("_id").lean();
    return orders.map((item) => item._id);
}

export async function assertCanAccessReadinessTask(task, staffContext = {}) {
    requireOpsStaff(staffContext);
    if (staffContext.isPrivileged) return;
    const staffId = String(staffContext.staffObjectId);
    const isAssignedLabour = task?.assignedLabourIncharge?.staffId && String(task.assignedLabourIncharge.staffId) === staffId;
    const isAssignedManager = task?.assignedStationManager?.staffId && String(task.assignedStationManager.staffId) === staffId;
    if ((staffContext.isLabourIncharge && isAssignedLabour) || (staffContext.isStationManager && isAssignedManager)) return;
    const err = new Error("You are not assigned to this readiness task.");
    err.statusCode = 403;
    throw err;
}

export async function assertCanAccessTransportTrip(trip, staffContext = {}) {
    requireOpsStaff(staffContext);
    if (staffContext.isPrivileged) return;
    const staffId = String(staffContext.staffObjectId);
    const isDriver = [trip?.assignedDriver?.staffId, trip?.assignedVehicle?.driverStaffId].some((id) => id && String(id) === staffId);
    const isLabour = trip?.assignedLabourIncharge?.staffId && String(trip.assignedLabourIncharge.staffId) === staffId;
    const isManager = trip?.assignedStationManager?.staffId && String(trip.assignedStationManager.staffId) === staffId;
    if ((staffContext.isTransportDriver && isDriver) || (staffContext.isLabourIncharge && isLabour) || (staffContext.isStationManager && isManager)) return;
    const err = new Error("You are not assigned to this transport trip.");
    err.statusCode = 403;
    throw err;
}

export async function assertCanAccessSupervisorReport(report, staffContext = {}) {
    requireOpsStaff(staffContext);
    if (staffContext.isPrivileged) return;
    const staffId = String(staffContext.staffObjectId);
    if (staffContext.isSupervisor && report?.supervisor?.staffId && String(report.supervisor.staffId) === staffId) return;
    const err = new Error("You are not assigned to this supervisor report.");
    err.statusCode = 403;
    throw err;
}
