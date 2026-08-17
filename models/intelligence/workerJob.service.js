import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerAllocation from "../../models/intelligence/WorkerAllocation.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import AttendanceLocation from "../../models/AttendanceLocation.js";

function normalizeAssignedSite(pool, fallbackTitle = "Assigned Site") {
    const site = pool?.siteSnapshot || {};
    return {
        name: site.name || pool?.workTitle || fallbackTitle,
        area: site.area || "",
        city: site.city || pool?.cityKey || "",
        address: site.address || "",
        latitude: Number.isFinite(Number(site.latitude)) ? Number(site.latitude) : null,
        longitude: Number.isFinite(Number(site.longitude)) ? Number(site.longitude) : null,
        radiusMeters: Number.isFinite(Number(site.radiusMeters || site.radiusM))
            ? Number(site.radiusMeters || site.radiusM)
            : 100,
    };
}

function toFiniteNumber(value, fallback = null) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function buildAssignedAttendanceLocation(assignedSite, attendanceLocation = null) {
    return {
        locationId: attendanceLocation?._id || attendanceLocation?.id || null,
        name: attendanceLocation?.name || assignedSite.name || "Assigned Site",
        type: attendanceLocation?.type || "SITE",
        address: attendanceLocation?.address || assignedSite.address || "",
        lat: toFiniteNumber(attendanceLocation?.lat, assignedSite.latitude),
        lng: toFiniteNumber(attendanceLocation?.lng, assignedSite.longitude),
        radiusM: toFiniteNumber(attendanceLocation?.radiusM, assignedSite.radiusMeters || 100),
    };
}

function hasValidAssignedSiteGeo(assignedSite) {
    return (
        Number.isFinite(Number(assignedSite?.latitude)) &&
        Number.isFinite(Number(assignedSite?.longitude))
    );
}

function buildAttendanceLocationName({ pool, assignedSite }) {
    return (
        assignedSite?.name ||
        pool?.workTitle ||
        assignedSite?.area ||
        "Assigned Work Site"
    );
}

/**
 * Ensures a real AttendanceLocation exists for a WorkerJob assigned site.
 * This is required because main attendance check-in/check-out validates against
 * AttendanceLocation._id, not just raw lat/lng copied into WorkerJob.
 */
export async function findOrCreateAttendanceLocationForWorkerJobSite({
    pool,
    assignedSite,
    source = "WORKER_JOB_CREW_LOCK",
} = {}) {
    if (!hasValidAssignedSiteGeo(assignedSite)) {
        return null;
    }

    const lat = toFiniteNumber(assignedSite.latitude);
    const lng = toFiniteNumber(assignedSite.longitude);
    const radiusM = Math.max(25, toFiniteNumber(assignedSite.radiusMeters, 100));
    const address = String(assignedSite.address || "").trim();
    const name = buildAttendanceLocationName({ pool, assignedSite });

    // Prefer exact/nearby active SITE. $near is avoided here because this helper
    // can be called inside broader write flows; a small bounding box keeps it simple.
    const latDelta = 0.00035; // roughly 38m latitude
    const lngDelta = 0.00035; // roughly 35-40m in Pune latitude band

    let location = await AttendanceLocation.findOne({
        isActive: true,
        type: "SITE",
        lat: { $gte: lat - latDelta, $lte: lat + latDelta },
        lng: { $gte: lng - lngDelta, $lte: lng + lngDelta },
        ...(address ? { address } : {}),
    });

    if (!location) {
        location = await AttendanceLocation.create({
            projectId: null,
            type: "SITE",
            name,
            address,
            lat,
            lng,
            radiusM,
            isActive: true,
            attendancePolicy: {
                requireAssignment: true,
            },
            meta: {
                source,
                workOrderId: pool?.workOrderId ? String(pool.workOrderId) : "",
                poolId: pool?._id ? String(pool._id) : "",
                workTitle: pool?.workTitle || "",
                workTypeKey: pool?.workTypeKey || "",
                cityKey: pool?.cityKey || assignedSite.city || "",
            },
        });
    } else {
        let changed = false;

        if (!Number.isFinite(Number(location.radiusM)) || Number(location.radiusM) <= 0) {
            location.radiusM = radiusM;
            changed = true;
        }

        if (!location.address && address) {
            location.address = address;
            changed = true;
        }

        if (!location.name && name) {
            location.name = name;
            changed = true;
        }

        if (changed) {
            await location.save();
        }
    }

    return location;
}

export async function ensureWorkerJobAssignedAttendanceLocation(job, { pool = null } = {}) {
    if (!job) return job;

    const currentLocationId = job.assignedAttendanceLocation?.locationId;
    if (currentLocationId) {
        return job;
    }

    const assignedSite = {
        ...(job.assignedSite?.toObject?.() || job.assignedSite || {}),
    };

    if (!hasValidAssignedSiteGeo(assignedSite)) {
        return job;
    }

    const attendanceLocation = await findOrCreateAttendanceLocationForWorkerJobSite({
        pool,
        assignedSite,
    });

    if (!attendanceLocation) {
        return job;
    }

    job.assignedAttendanceLocation = buildAssignedAttendanceLocation(
        assignedSite,
        attendanceLocation
    );

    await job.save();
    return job;
}

export async function createWorkerJobFromAllocation(allocationId) {
    const allocation = await WorkerAllocation.findById(allocationId);

    if (!allocation) {
        throw new Error("Allocation not found");
    }

    const existing = await WorkerJob.findOne({
        allocationId,
    });

    const pool = await WorkerPool.findById(allocation.poolId).lean();

    if (existing) {
        return ensureWorkerJobAssignedAttendanceLocation(existing, { pool });
    }

    const assignedSite = normalizeAssignedSite(pool, allocation.packageTitle || "Assigned Work");
    const attendanceLocation = await findOrCreateAttendanceLocationForWorkerJobSite({
        pool,
        assignedSite,
    });

    const job = await WorkerJob.create({
        allocationId,

        workOrderId: allocation.workOrderId,
        poolId: allocation.poolId,
        participationId: allocation.participationId,

        workerId: allocation.workerId,

        roleKey: allocation.roleKey,
        roleName: allocation.roleName || "",
        tradeKey: allocation.tradeKey || "",

        title: pool?.workTitle || allocation.packageTitle || "Assigned Work",

        status: "ASSIGNED",

        crewRole: allocation.crewRole || "WORKER",

        packageId: allocation.packageId || null,
        packageType: allocation.packageType || "",
        packageTitle: allocation.packageTitle || "",

        siteSnapshot: pool?.siteSnapshot || {},
        assignedSite,
        assignedAttendanceLocation: buildAssignedAttendanceLocation(assignedSite, attendanceLocation),
        workWindow: allocation.workWindow || pool?.workWindow || {},

        assignedAt: new Date(),

        isActive: true,
    });

    return job;
}

export async function getWorkerJobs(workerId) {
    return WorkerJob.find({
        workerId,
        isActive: true,
    })
        .sort({
            createdAt: -1,
        })
        .lean();
}