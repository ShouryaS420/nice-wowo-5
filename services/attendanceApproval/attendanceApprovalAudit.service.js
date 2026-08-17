import AttendanceApprovalAudit from "../../models/attendanceApproval/AttendanceApprovalAudit.js";

export async function writeAttendanceApprovalAudit(payload) {
  return AttendanceApprovalAudit.create({
    requestId: payload.requestId,
    workerId: payload.workerId,
    action: payload.action,
    fromStatus: payload.fromStatus || "",
    toStatus: payload.toStatus || "",
    actorType: payload.actorType || "SYSTEM",
    actorId: payload.actorId || null,
    metadata: payload.metadata || {},
    occurredAt: payload.occurredAt || new Date(),
  });
}
