import mongoose from "mongoose";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerStationAssignment from "../../models/station/WorkerStationAssignment.js";
import WarkrStation from "../../models/station/WarkrStation.js";
import VendorUser from "../../models/VendorUsers.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";

const ACTIVE_JOB_STATUSES = [
    "ASSIGNED",
    "ACCEPTED",
    "REACHED_SITE",
    "CHECKED_IN",
    "WORK_STARTED",
];

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function idString(value) {
    return value ? String(value) : "";
}

function cleanText(value) {
    return String(value || "").trim();
}

function makeLocationSnapshot(source = {}, fallbackName = "") {
    return {
        name: cleanText(source.name) || fallbackName || "",
        address: cleanText(source.address),
        area: cleanText(source.area),
        city: cleanText(source.city),
        latitude: Number.isFinite(Number(source.latitude)) ? Number(source.latitude) : null,
        longitude: Number.isFinite(Number(source.longitude)) ? Number(source.longitude) : null,
        radiusMeters: Number.isFinite(Number(source.radiusMeters || source.radiusM))
            ? Number(source.radiusMeters || source.radiusM)
            : 100,
    };
}

function pickPrimaryMember(items = [], expectedRole = "") {
    const active = Array.isArray(items) ? items.filter((item) => item?.isActive !== false) : [];
    const member = active.find((item) => item?.isPrimary) || active[0] || null;

    if (!member) {
        return {
            staffId: null,
            name: "",
            mobile: "",
            role: expectedRole,
            isPrimary: false,
        };
    }

    return {
        staffId: member.staffId || null,
        name: cleanText(member.name),
        mobile: cleanText(member.mobile),
        role: cleanText(member.role) || expectedRole,
        isPrimary: Boolean(member.isPrimary),
    };
}

function getJobSiteSnapshot(job) {
    const assignedSite = job.assignedSite || {};
    const siteSnapshot = job.siteSnapshot || {};

    return makeLocationSnapshot(
        {
            ...siteSnapshot,
            ...Object.fromEntries(
                Object.entries(assignedSite).filter(([, value]) => value !== null && value !== undefined && value !== "")
            ),
        },
        job.title || "Assigned Site"
    );
}

function getJobShiftWindow(jobs = []) {
    const firstWithWindow = jobs.find((job) => job?.workWindow?.startAt || job?.workWindow?.reportAt);
    const startAt = firstWithWindow?.workWindow?.startAt || null;
    const endAt = firstWithWindow?.workWindow?.endAt || null;
    const reportAt = firstWithWindow?.workWindow?.reportAt || null;

    return {
        executionDate: startAt || reportAt || null,
        shiftStartAt: startAt || null,
        shiftEndAt: endAt || null,
        targetReportAt: reportAt || null,
    };
}

function countRoles(workers = []) {
    return workers.reduce((acc, worker) => {
        const key = worker.roleKey || "UNKNOWN";
        acc[key] = (acc[key] || 0) + 1;
        return acc;
    }, {});
}

async function loadJobs({ workOrderId, poolId }) {
    const query = {
        isActive: true,
        status: { $in: ACTIVE_JOB_STATUSES },
    };

    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);

    if (!workOrderObjectId && !poolObjectId) {
        throw new Error("workOrderId or poolId is required for station grouping.");
    }

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;

    return WorkerJob.find(query).sort({ roleKey: 1, assignedAt: 1 }).lean();
}

export async function buildExecutionStationGroups({ workOrderId, poolId, persist = false } = {}) {
    const jobs = await loadJobs({ workOrderId, poolId });

    if (!jobs.length) {
        return {
            success: true,
            persisted: false,
            count: 0,
            summary: {
                totalWorkers: 0,
                stationGroups: 0,
                missingStationAssignment: 0,
            },
            groups: [],
            message: "No active selected WorkerJobs found for grouping.",
        };
    }

    const workerIds = [...new Set(jobs.map((job) => idString(job.workerId)).filter(Boolean))];

    const [assignments, workers] = await Promise.all([
        WorkerStationAssignment.find({
            workerId: { $in: workerIds.map((id) => new mongoose.Types.ObjectId(id)) },
            isActive: true,
            status: "ACTIVE",
        }).lean(),
        VendorUser.find({ _id: { $in: workerIds.map((id) => new mongoose.Types.ObjectId(id)) } })
            .select("_id fullName mobile role skillCategory skills department")
            .lean(),
    ]);

    const assignmentByWorker = new Map(assignments.map((item) => [idString(item.workerId), item]));
    const workerById = new Map(workers.map((item) => [idString(item._id), item]));

    const stationIds = [...new Set(assignments.map((item) => idString(item.stationId)).filter(Boolean))];
    const stations = stationIds.length
        ? await WarkrStation.find({ _id: { $in: stationIds.map((id) => new mongoose.Types.ObjectId(id)) } }).lean()
        : [];
    const stationById = new Map(stations.map((station) => [idString(station._id), station]));

    const buckets = new Map();

    for (const job of jobs) {
        const workerId = idString(job.workerId);
        const assignment = assignmentByWorker.get(workerId) || null;
        const stationId = assignment?.stationId ? idString(assignment.stationId) : "UNASSIGNED";
        const station = assignment?.stationId ? stationById.get(stationId) : null;
        const bucketKey = station?._id ? idString(station._id) : "UNASSIGNED";

        if (!buckets.has(bucketKey)) {
            const stationLocation = station?.location || {};
            buckets.set(bucketKey, {
                workOrderId: job.workOrderId,
                poolId: job.poolId || poolId || null,
                stationId: station?._id || null,
                stationKey: station?.stationKey || "UNASSIGNED",
                stationName: station?.name || "Unassigned station",
                stationSnapshot: station
                    ? makeLocationSnapshot(
                          {
                              name: station.name,
                              address: stationLocation.address,
                              area: stationLocation.area,
                              city: stationLocation.city,
                              latitude: stationLocation.latitude,
                              longitude: stationLocation.longitude,
                          },
                          station.name
                      )
                    : makeLocationSnapshot({}, "Unassigned station"),
                siteSnapshot: getJobSiteSnapshot(job),
                assignedStationManager: pickPrimaryMember(station?.stationManagers, "WORKER_STATION_MANAGER"),
                assignedLabourIncharge: pickPrimaryMember(station?.labourIncharges, "LABOUR_INCHARGE"),
                groupedWorkers: [],
                warnings: [],
            });
        }

        const bucket = buckets.get(bucketKey);
        const worker = workerById.get(workerId) || {};

        if (!assignment) {
            bucket.warnings.push(`Worker ${worker.fullName || worker.mobile || workerId} has no active station assignment.`);
        }

        bucket.groupedWorkers.push({
            workerJobId: job._id,
            workerId: job.workerId,
            participationId: job.participationId || null,
            workerSnapshot: {
                fullName: worker.fullName || "",
                mobile: worker.mobile || "",
                role: worker.role || "",
                skillCategory: worker.skillCategory || "",
            },
            roleKey: job.roleKey || "",
            roleName: job.roleName || "",
            tradeKey: job.tradeKey || "",
            crewRole: job.crewRole || "WORKER",
            workerJobStatus: job.status || "",
            stationAssignmentId: assignment?._id || null,
            roomId: assignment?.roomId || null,
            roomCode: assignment?.roomCode || "",
            bedId: assignment?.bedId || null,
            bedCode: assignment?.bedCode || "",
            storageUnitId: assignment?.storageUnitId || null,
            storageCode: assignment?.storageCode || "",
            stationDispatchStatus: "GROUPED",
        });
    }

    const shiftWindow = getJobShiftWindow(jobs);
    const groups = [];

    for (const bucket of buckets.values()) {
        const missingStationAssignment = bucket.groupedWorkers.filter((worker) => !worker.stationAssignmentId).length;
        const warnings = [...new Set(bucket.warnings)];

        if (!bucket.stationId) warnings.push("This group has workers without active Warkr Station assignment.");
        if (bucket.stationId && !bucket.assignedLabourIncharge.staffId) warnings.push("No active labour incharge assigned to this station.");
        if (bucket.stationId && !bucket.assignedStationManager.staffId) warnings.push("No active station manager assigned to this station.");

        const payload = {
            workOrderId: bucket.workOrderId,
            poolId: bucket.poolId || null,
            stationId: bucket.stationId,
            stationKey: bucket.stationKey,
            stationName: bucket.stationName,
            stationSnapshot: bucket.stationSnapshot,
            siteSnapshot: bucket.siteSnapshot,
            assignedStationManager: bucket.assignedStationManager,
            assignedLabourIncharge: bucket.assignedLabourIncharge,
            ...shiftWindow,
            groupedWorkers: bucket.groupedWorkers,
            summary: {
                totalWorkers: bucket.groupedWorkers.length,
                assignedStationWorkers: bucket.groupedWorkers.length - missingStationAssignment,
                missingStationAssignment,
                roleCounts: countRoles(bucket.groupedWorkers),
            },
            status: missingStationAssignment > 0 ? "STATION_ASSIGNMENT_INCOMPLETE" : "READY_FOR_DISPATCH_PLAN",
            meta: {
                source: "OPS2_STATION_GROUPING",
                lastGroupedAt: new Date(),
                warnings,
            },
            isActive: true,
        };

        if (persist) {
            const saved = await ExecutionStationGroup.findOneAndUpdate(
                {
                    workOrderId: payload.workOrderId,
                    poolId: payload.poolId || null,
                    stationKey: payload.stationKey,
                    isActive: true,
                },
                { $set: payload },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            ).lean();
            groups.push(saved);
        } else {
            groups.push(payload);
        }
    }

    const missingStationAssignment = groups.reduce(
        (sum, group) => sum + Number(group.summary?.missingStationAssignment || 0),
        0
    );

    return {
        success: true,
        persisted: Boolean(persist),
        count: groups.length,
        summary: {
            totalWorkers: jobs.length,
            stationGroups: groups.length,
            missingStationAssignment,
        },
        groups,
    };
}

export async function getExecutionStationGroups({ workOrderId, poolId } = {}) {
    const query = { isActive: true };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;

    if (!workOrderObjectId && !poolObjectId) {
        throw new Error("workOrderId or poolId is required.");
    }

    const groups = await ExecutionStationGroup.find(query)
        .sort({ stationName: 1, createdAt: 1 })
        .lean();

    return {
        success: true,
        count: groups.length,
        groups,
    };
}
