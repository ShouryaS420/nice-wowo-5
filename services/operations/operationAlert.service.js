import mongoose from "mongoose";
import OperationAlert from "../../models/operations/OperationAlert.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import SupervisorDailyReport from "../../models/operations/SupervisorDailyReport.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import { applyAlertScope } from "./operationRbac.service.js";

const DEFAULT_CONFIG = {
    siteReadinessGraceMinutes: 30,
    stationReadyGraceMinutes: 5,
    walkingDispatchGraceMinutes: 5,
    transportBoardingGraceMinutes: 5,
    transportStartGraceMinutes: 5,
    transportDropGraceMinutes: 10,
    supervisorSiteScanGraceMinutes: 10,
    workerCheckInGraceMinutes: 10,
    checkoutGraceMinutes: 30,
    eveningReportGraceMinutes: 45,
    lookbackHours: 36,
};

function objectIdOrNull(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function minutes(value) {
    return Number(value || 0) * 60 * 1000;
}

function isPastWithGrace(date, graceMinutes, now) {
    if (!date) return false;
    const ts = new Date(date).getTime();
    if (Number.isNaN(ts)) return false;
    return now.getTime() >= ts + minutes(graceMinutes);
}

function workerName(worker = {}) {
    return (
        worker.workerSnapshot?.fullName ||
        worker.workerSnapshot?.name ||
        worker.name ||
        worker.mobile ||
        "Worker"
    );
}

function snapshotRecipient(member = {}, role = "") {
    if (!member?.staffId && !member?.mobile && !member?.name) return null;
    return {
        staffId: member.staffId || null,
        role: member.role || role,
        name: member.name || "",
        mobile: member.mobile || "",
        channel: "APP",
    };
}

function uniqRecipients(recipients = []) {
    const map = new Map();
    for (const item of recipients) {
        if (!item) continue;
        const key = item.staffId ? `staff:${item.staffId}` : `mobile:${item.mobile}:${item.role}`;
        if (!map.has(key)) map.set(key, item);
    }
    return Array.from(map.values());
}

function baseAlertPayload(source = {}) {
    return {
        workOrderId: source.workOrderId || null,
        poolId: source.poolId || null,
        executionPlanId: source.executionPlanId || null,
        stationGroupId: source.stationGroupId || null,
        dispatchPlanId: source.dispatchPlanId || null,
        readinessTaskId: source.readinessTaskId || source._id || null,
        stationId: source.stationId || null,
        stationName: source.stationName || "",
    };
}

async function upsertAlert(payload) {
    const now = new Date();

    /**
     * Important:
     * Do not put the full payload in $setOnInsert and also update the same keys in $set.
     * MongoDB rejects that pattern with:
     * "Updating the path 'severity' would create a conflict at 'severity'".
     *
     * Keep insert-only fields in $setOnInsert and put alert content/scope fields in $set.
     */
    const doc = await OperationAlert.findOneAndUpdate(
        { dedupeKey: payload.dedupeKey },
        {
            $setOnInsert: {
                dedupeKey: payload.dedupeKey,
                detectedAt: payload.detectedAt || now,
                status: "OPEN",
                isActive: true,
            },
            $set: {
                workOrderId: payload.workOrderId || null,
                poolId: payload.poolId || null,
                executionPlanId: payload.executionPlanId || null,
                stationGroupId: payload.stationGroupId || null,
                dispatchPlanId: payload.dispatchPlanId || null,
                readinessTaskId: payload.readinessTaskId || null,
                transportTripId: payload.transportTripId || null,
                supervisorDailyReportId: payload.supervisorDailyReportId || null,
                stationId: payload.stationId || null,
                stationName: payload.stationName || "",
                category: payload.category,
                title: payload.title,
                message: payload.message || "",
                severity: payload.severity || "WARNING",
                expectedAt: payload.expectedAt || null,
                recipients: payload.recipients || [],
                "meta.source": payload.meta?.source || "OPS11_DELAY_ALERT_CRON",
                "meta.lastEvaluatedAt": now,
                "meta.payload": payload.meta?.payload || {},
            },
        },
        { upsert: true, new: true }
    ).lean();

    return doc;
}

async function resolveAlertByKey(dedupeKey, note = "Condition recovered automatically") {
    const doc = await OperationAlert.findOneAndUpdate(
        { dedupeKey, status: { $in: ["OPEN", "ACKNOWLEDGED"] } },
        {
            $set: {
                status: "RESOLVED",
                resolvedAt: new Date(),
                resolveNote: note,
                "meta.lastEvaluatedAt": new Date(),
            },
        },
        { new: true }
    ).lean();
    return doc;
}

function readinessRecipients(task) {
    return uniqRecipients([
        snapshotRecipient(task.assignedLabourIncharge, "LABOUR_INCHARGE"),
        snapshotRecipient(task.assignedStationManager, "WORKER_STATION_MANAGER"),
    ]);
}

function transportRecipients(trip) {
    return uniqRecipients([
        snapshotRecipient(trip.assignedDriver, "TRANSPORT_DRIVER"),
        snapshotRecipient(trip.assignedLabourIncharge, "LABOUR_INCHARGE"),
        snapshotRecipient(trip.assignedStationManager, "WORKER_STATION_MANAGER"),
    ]);
}

function supervisorRecipients(report) {
    return uniqRecipients([
        snapshotRecipient(report.supervisor, "SITE_SUPERVISOR"),
    ]);
}

async function evaluateLabourReadinessTasks(now, config) {
    const since = new Date(now.getTime() - minutes(config.lookbackHours * 60));
    const tasks = await LabourReadinessTask.find({
        isActive: true,
        createdAt: { $gte: since },
        status: { $nin: ["CANCELLED"] },
    }).lean();

    const alerts = [];

    for (const task of tasks) {
        const total = Number(task.summary?.totalWorkers || task.workers?.length || 0);
        const verified = Number(task.summary?.verifiedCount || 0);
        const left = Number(task.summary?.leftStationCount || 0);
        const readyAt = task.schedule?.targetReadyAt;
        const leaveAt = task.schedule?.targetLeaveAt;

        const scanKey = `LABOUR_SCAN_DELAY:${task._id}`;
        if (total > 0 && verified < total && isPastWithGrace(readyAt, config.stationReadyGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(task),
                dedupeKey: scanKey,
                category: "LABOUR_SCAN_DELAY",
                severity: verified === 0 ? "CRITICAL" : "WARNING",
                title: "Station worker scan pending",
                message: `${verified}/${total} workers verified at ${task.stationName || "station"}.`,
                expectedAt: readyAt,
                recipients: readinessRecipients(task),
                meta: { payload: { total, verified, pending: total - verified } },
            }));
        } else {
            await resolveAlertByKey(scanKey);
        }

        const walkingKey = `WALKING_DISPATCH_DELAY:${task._id}`;
        if (task.dispatchMode === "WALKING" && total > 0 && left < Math.max(verified, total) && isPastWithGrace(leaveAt, config.walkingDispatchGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(task),
                dedupeKey: walkingKey,
                category: "WALKING_DISPATCH_DELAY",
                severity: left === 0 ? "CRITICAL" : "WARNING",
                title: "Walking dispatch delayed",
                message: `${left}/${total} workers marked left station for ${task.stationName || "station"}.`,
                expectedAt: leaveAt,
                recipients: readinessRecipients(task),
                meta: { payload: { total, verified, left } },
            }));
        } else {
            await resolveAlertByKey(walkingKey);
        }

        const attentionKey = `ATTENTION_REQUIRED:LABOUR:${task._id}`;
        if (task.status === "ATTENTION_REQUIRED" || Number(task.summary?.missingCount || 0) > 0) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(task),
                dedupeKey: attentionKey,
                category: "ATTENTION_REQUIRED",
                severity: "CRITICAL",
                title: "Labour readiness needs attention",
                message: `${task.summary?.missingCount || 0} missing workers at ${task.stationName || "station"}.`,
                expectedAt: readyAt || leaveAt || null,
                recipients: readinessRecipients(task),
                meta: { payload: { status: task.status, summary: task.summary || {} } },
            }));
        } else {
            await resolveAlertByKey(attentionKey);
        }
    }

    return alerts.filter(Boolean);
}

async function evaluateTransportTrips(now, config) {
    const since = new Date(now.getTime() - minutes(config.lookbackHours * 60));
    const trips = await TransportTrip.find({
        isActive: true,
        createdAt: { $gte: since },
        status: { $nin: ["CANCELLED", "DRIVER_RETURNED_STATION"] },
    }).lean();

    const alerts = [];

    for (const trip of trips) {
        const total = Number(trip.summary?.totalWorkers || trip.workers?.length || 0);
        const boarded = Number(trip.summary?.boardedCount || 0);
        const dropped = Number(trip.summary?.droppedCount || 0);
        const pickupAt = trip.schedule?.targetPickupAt || trip.schedule?.targetReadyAt;
        const dropAt = trip.schedule?.targetDropAt || trip.schedule?.targetArrivalAt;

        const boardingKey = `TRANSPORT_BOARDING_DELAY:${trip._id}`;
        if (total > 0 && boarded < total && isPastWithGrace(pickupAt, config.transportBoardingGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(trip),
                readinessTaskId: trip.readinessTaskId || null,
                transportTripId: trip._id,
                dedupeKey: boardingKey,
                category: "TRANSPORT_BOARDING_DELAY",
                severity: boarded === 0 ? "CRITICAL" : "WARNING",
                title: "Vehicle boarding pending",
                message: `${boarded}/${total} workers boarded for ${trip.stationName || "station"}.`,
                expectedAt: pickupAt,
                recipients: transportRecipients(trip),
                meta: { payload: { total, boarded, pending: total - boarded } },
            }));
        } else {
            await resolveAlertByKey(boardingKey);
        }

        const startKey = `TRANSPORT_START_DELAY:${trip._id}`;
        if (["BOARDING_PENDING", "PARTIAL_BOARDED", "READY_TO_START"].includes(trip.status) && isPastWithGrace(pickupAt, config.transportStartGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(trip),
                readinessTaskId: trip.readinessTaskId || null,
                transportTripId: trip._id,
                dedupeKey: startKey,
                category: "TRANSPORT_START_DELAY",
                severity: "WARNING",
                title: "Transport trip not started",
                message: `Vehicle has not started from ${trip.stationName || "station"}.`,
                expectedAt: pickupAt,
                recipients: transportRecipients(trip),
                meta: { payload: { status: trip.status } },
            }));
        } else {
            await resolveAlertByKey(startKey);
        }

        const dropKey = `TRANSPORT_DROP_DELAY:${trip._id}`;
        if (total > 0 && dropped < total && isPastWithGrace(dropAt, config.transportDropGraceMinutes, now) && ["IN_TRANSIT", "PARTIAL_DROPPED"].includes(trip.status)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(trip),
                readinessTaskId: trip.readinessTaskId || null,
                transportTripId: trip._id,
                dedupeKey: dropKey,
                category: "TRANSPORT_DROP_DELAY",
                severity: dropped === 0 ? "CRITICAL" : "WARNING",
                title: "Site drop pending",
                message: `${dropped}/${total} workers dropped at site.`,
                expectedAt: dropAt,
                recipients: transportRecipients(trip),
                meta: { payload: { total, dropped, pending: total - dropped } },
            }));
        } else {
            await resolveAlertByKey(dropKey);
        }
    }

    return alerts.filter(Boolean);
}

async function evaluateSupervisorReports(now, config) {
    const since = new Date(now.getTime() - minutes(config.lookbackHours * 60));
    const reports = await SupervisorDailyReport.find({
        isActive: true,
        createdAt: { $gte: since },
        status: { $nin: ["DAY_COMPLETED"] },
    }).lean();

    const alerts = [];

    for (const report of reports) {
        const readinessTask = report.readinessTaskId
            ? await LabourReadinessTask.findById(report.readinessTaskId).lean()
            : null;
        const shiftStartAt = readinessTask?.schedule?.shiftStartAt || readinessTask?.schedule?.targetArrivalAt || null;
        const shiftEndAt = readinessTask?.schedule?.shiftEndAt || null;
        const targetArrivalAt = readinessTask?.schedule?.targetArrivalAt || shiftStartAt;

        const siteReadyKey = `SITE_READINESS_DELAY:${report._id}`;
        if (report.readiness?.status === "PENDING" && isPastWithGrace(shiftStartAt, -config.siteReadinessGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(readinessTask || report),
                readinessTaskId: report.readinessTaskId || null,
                supervisorDailyReportId: report._id,
                dedupeKey: siteReadyKey,
                category: "SITE_READINESS_DELAY",
                severity: "WARNING",
                title: "Site readiness not submitted",
                message: "Supervisor site readiness is pending.",
                expectedAt: shiftStartAt,
                recipients: supervisorRecipients(report),
                meta: { payload: { reportStatus: report.status } },
            }));
        } else {
            await resolveAlertByKey(siteReadyKey);
        }

        const siteScanKey = `SUPERVISOR_SITE_SCAN_DELAY:${report._id}`;
        const siteVerified = (report.workers || []).filter((worker) => String(worker.status || "").toUpperCase().includes("SITE_VERIFIED")).length;
        if ((report.workers || []).length > 0 && siteVerified === 0 && isPastWithGrace(targetArrivalAt, config.supervisorSiteScanGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(readinessTask || report),
                readinessTaskId: report.readinessTaskId || null,
                supervisorDailyReportId: report._id,
                dedupeKey: siteScanKey,
                category: "SUPERVISOR_SITE_SCAN_DELAY",
                severity: "CRITICAL",
                title: "Supervisor site scan pending",
                message: "No worker is site-verified by supervisor yet.",
                expectedAt: targetArrivalAt,
                recipients: supervisorRecipients(report),
                meta: { payload: { workerCount: report.workers?.length || 0, siteVerified } },
            }));
        } else {
            await resolveAlertByKey(siteScanKey);
        }

        const workerJobIds = (report.workers || []).map((worker) => objectIdOrNull(worker.workerJobId)).filter(Boolean);
        const jobs = workerJobIds.length
            ? await WorkerJob.find({ _id: { $in: workerJobIds } }).lean()
            : [];
        const checkedIn = jobs.filter((job) => ["CHECKED_IN", "WORK_STARTED", "CHECKED_OUT", "DAY_COMPLETED", "COMPLETED"].includes(String(job.status || "").toUpperCase())).length;
        const checkedOut = jobs.filter((job) => ["CHECKED_OUT", "DAY_COMPLETED", "COMPLETED", "WORK_COMPLETED"].includes(String(job.status || "").toUpperCase())).length;

        const checkInKey = `WORKER_CHECKIN_DELAY:${report._id}`;
        if (workerJobIds.length > 0 && checkedIn < workerJobIds.length && isPastWithGrace(shiftStartAt, config.workerCheckInGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(readinessTask || report),
                readinessTaskId: report.readinessTaskId || null,
                supervisorDailyReportId: report._id,
                dedupeKey: checkInKey,
                category: "WORKER_CHECKIN_DELAY",
                severity: checkedIn === 0 ? "CRITICAL" : "WARNING",
                title: "Worker check-in delayed",
                message: `${checkedIn}/${workerJobIds.length} workers checked in after site verification window.`,
                expectedAt: shiftStartAt,
                recipients: supervisorRecipients(report),
                meta: { payload: { checkedIn, total: workerJobIds.length } },
            }));
        } else {
            await resolveAlertByKey(checkInKey);
        }

        const checkoutKey = `WORKER_CHECKOUT_DELAY:${report._id}`;
        if (workerJobIds.length > 0 && checkedOut < workerJobIds.length && isPastWithGrace(shiftEndAt, config.checkoutGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(readinessTask || report),
                readinessTaskId: report.readinessTaskId || null,
                supervisorDailyReportId: report._id,
                dedupeKey: checkoutKey,
                category: "WORKER_CHECKOUT_DELAY",
                severity: "WARNING",
                title: "Worker checkout pending",
                message: `${checkedOut}/${workerJobIds.length} workers checked out.`,
                expectedAt: shiftEndAt,
                recipients: supervisorRecipients(report),
                meta: { payload: { checkedOut, total: workerJobIds.length } },
            }));
        } else {
            await resolveAlertByKey(checkoutKey);
        }

        const eveningKey = `EVENING_REPORT_DELAY:${report._id}`;
        if (report.evening?.status !== "SUBMITTED" && isPastWithGrace(shiftEndAt, config.eveningReportGraceMinutes, now)) {
            alerts.push(await upsertAlert({
                ...baseAlertPayload(readinessTask || report),
                readinessTaskId: report.readinessTaskId || null,
                supervisorDailyReportId: report._id,
                dedupeKey: eveningKey,
                category: "EVENING_REPORT_DELAY",
                severity: "WARNING",
                title: "Evening report pending",
                message: "Supervisor evening report is not submitted.",
                expectedAt: shiftEndAt,
                recipients: supervisorRecipients(report),
                meta: { payload: { reportStatus: report.status } },
            }));
        } else {
            await resolveAlertByKey(eveningKey);
        }
    }

    return alerts.filter(Boolean);
}

export async function runOperationDelayAlertJob(options = {}) {
    const now = options.now ? new Date(options.now) : new Date();
    const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };

    const [labourAlerts, transportAlerts, supervisorAlerts] = await Promise.all([
        evaluateLabourReadinessTasks(now, config),
        evaluateTransportTrips(now, config),
        evaluateSupervisorReports(now, config),
    ]);

    return {
        evaluatedAt: now.toISOString(),
        createdOrUpdatedCount: labourAlerts.length + transportAlerts.length + supervisorAlerts.length,
        labourAlerts,
        transportAlerts,
        supervisorAlerts,
    };
}

export async function listOperationAlerts(filters = {}) {
    const query = { isActive: true };

    if (filters.status) query.status = String(filters.status).toUpperCase();
    if (filters.category) query.category = String(filters.category).toUpperCase();
    if (filters.severity) query.severity = String(filters.severity).toUpperCase();
    if (filters.workOrderId) query.workOrderId = objectIdOrNull(filters.workOrderId);
    if (filters.stationId) query.stationId = objectIdOrNull(filters.stationId);
    if (filters.staffContext) applyAlertScope(query, filters.staffContext);

    Object.keys(query).forEach((key) => query[key] === null && delete query[key]);

    const limit = Math.min(Number(filters.limit || 100), 250);
    const alerts = await OperationAlert.find(query).sort({ detectedAt: -1 }).limit(limit).lean();

    return { alerts };
}

export async function acknowledgeOperationAlert(alertId, actorId = null, options = {}) {
    const id = objectIdOrNull(alertId);
    if (!id) throw new Error("Valid alert id is required.");

    const accessQuery = { _id: id };
    if (options.staffContext) applyAlertScope(accessQuery, options.staffContext);

    const alert = await OperationAlert.findOneAndUpdate(
        accessQuery,
        {
            $set: {
                status: "ACKNOWLEDGED",
                resolvedBy: actorId ? objectIdOrNull(actorId) : null,
            },
        },
        { new: true }
    ).lean();

    if (!alert) throw new Error("Alert not found.");
    return { alert };
}

export async function resolveOperationAlert(alertId, payload = {}, options = {}) {
    const id = objectIdOrNull(alertId);
    if (!id) throw new Error("Valid alert id is required.");

    const accessQuery = { _id: id };
    if (options.staffContext) applyAlertScope(accessQuery, options.staffContext);

    const alert = await OperationAlert.findOneAndUpdate(
        accessQuery,
        {
            $set: {
                status: "RESOLVED",
                resolvedAt: new Date(),
                resolvedBy: payload.actorId ? objectIdOrNull(payload.actorId) : null,
                resolveNote: payload.note || "Resolved manually.",
            },
        },
        { new: true }
    ).lean();

    if (!alert) throw new Error("Alert not found.");
    return { alert };
}
