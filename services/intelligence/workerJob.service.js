import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerAllocation from "../../models/intelligence/WorkerAllocation.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import { findOrCreateAttendanceLocationForWorkerJob } from "./workerJobAttendance.service.js";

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

function buildAssignedAttendanceLocation(assignedSite) {
    return {
        locationId: null,
        name: assignedSite.name || "Assigned Site",
        type: "SITE",
        address: assignedSite.address || "",
        lat: assignedSite.latitude,
        lng: assignedSite.longitude,
        radiusM: assignedSite.radiusMeters || 100,
    };
}

export async function createWorkerJobFromAllocation(allocationId) {
    const allocation = await WorkerAllocation.findById(allocationId);

    if (!allocation) {
        throw new Error("Allocation not found");
    }

    const existing = await WorkerJob.findOne({
        allocationId,
    });

    if (existing) {
        if (!existing.assignedAttendanceLocation?.locationId) {
            try {
                const repairResult = await findOrCreateAttendanceLocationForWorkerJob(existing, { source: "WORKER_JOB_CREW_LOCK" });
                if (repairResult.success && repairResult.location?._id) {
                    existing.assignedSite = repairResult.assignedSite || existing.assignedSite;
                    existing.assignedAttendanceLocation = {
                        locationId: repairResult.location._id,
                        name: repairResult.location.name || repairResult.assignedSite?.name || "Assigned Site",
                        type: repairResult.location.type || "SITE",
                        address: repairResult.location.address || repairResult.assignedSite?.address || "",
                        lat: Number(repairResult.location.lat),
                        lng: Number(repairResult.location.lng),
                        radiusM: Number(repairResult.location.radiusM || repairResult.assignedSite?.radiusMeters || 100),
                    };
                    await existing.save();
                }
            } catch (error) {
                console.error("[WORKER_JOB][REPAIR_EXISTING_LOCATION_FAILED]", error.message);
            }
        }
        return existing;
    }

    const pool = await WorkerPool.findById(allocation.poolId).lean();

    const assignedSite = normalizeAssignedSite(pool, allocation.packageTitle || "Assigned Work");

    const siteProbeJob = {
        _id: null,
        workOrderId: allocation.workOrderId,
        poolId: allocation.poolId,
        roleKey: allocation.roleKey,
        title: pool?.workTitle || allocation.packageTitle || "Assigned Work",
        assignedSite,
        siteSnapshot: pool?.siteSnapshot || {},
    };

    const locationResult = await findOrCreateAttendanceLocationForWorkerJob(siteProbeJob, { source: "WORKER_JOB_CREW_LOCK" });
    const attendanceLocation = locationResult.success ? locationResult.location : null;
    const safeAssignedSite = locationResult.assignedSite || assignedSite;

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
        assignedSite: safeAssignedSite,
        assignedAttendanceLocation: attendanceLocation?._id
            ? {
                locationId: attendanceLocation._id,
                name: attendanceLocation.name || safeAssignedSite.name || "Assigned Site",
                type: attendanceLocation.type || "SITE",
                address: attendanceLocation.address || safeAssignedSite.address || "",
                lat: Number.isFinite(Number(attendanceLocation.lat))
                    ? Number(attendanceLocation.lat)
                    : safeAssignedSite.latitude,
                lng: Number.isFinite(Number(attendanceLocation.lng))
                    ? Number(attendanceLocation.lng)
                    : safeAssignedSite.longitude,
                radiusM: Number.isFinite(Number(attendanceLocation.radiusM))
                    ? Number(attendanceLocation.radiusM)
                    : safeAssignedSite.radiusMeters || 100,
            }
            : buildAssignedAttendanceLocation(safeAssignedSite),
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