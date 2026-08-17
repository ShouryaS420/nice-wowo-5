import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import {
    calculateWorkerPoolRoleScore,
    loadWorkerScoringContext,
    normalizeTradeKey,
} from "./workerScoring.service.js";

function getWorkOrderTitle(workOrder) {
    return (
        workOrder?.workTypeSnapshot?.title ||
        workOrder?.categorySnapshot?.name ||
        "Work Order"
    );
}

function roleHasOpenCapacity(role) {
    const required = Number(role.requiredWorkers || 0);
    const selected = Number(role.selectedWorkers || 0);
    const joined = Number(role.joinedWorkers || 0);
    const locked = Number(role.lockedWorkers || 0);

    const filledCount = Math.max(selected, joined, locked);

    if (["LOCKED", "CANCELLED"].includes(String(role.status || ""))) {
        return false;
    }

    return filledCount < required;
}

function mapEligibleJob({
    pool,
    role,
    workOrder,
    scoreResult,
    alreadyJoined,
}) {
    const selectedWorkers = Number(role.selectedWorkers || 0);
    const joinedWorkers = Number(role.joinedWorkers || 0);
    const requiredWorkers = Number(role.requiredWorkers || 0);
    const currentFilled = Math.max(selectedWorkers, joinedWorkers);
    const availableSpots = Math.max(0, requiredWorkers - currentFilled);

    return {
        poolId: pool._id,
        workOrderId: workOrder._id,

        tradeKey: role.tradeKey,
        roleKey: role.roleKey,
        roleName: role.roleName,

        requiredWorkers,
        joinedWorkers,
        selectedWorkers,
        standbyWorkers: Number(role.standbyWorkers || 0),
        availableSpots,

        matchScore: scoreResult.finalScore,
        workerBand: scoreResult.workerBand,
        matchReasons: scoreResult.matchReasons || [],
        scoreSnapshot: scoreResult.scoreSnapshot,
        scoreBreakdown: scoreResult.scoreBreakdown,
        distanceSnapshot: scoreResult.distanceSnapshot,
        workerSnapshot: scoreResult.workerSnapshot,

        alreadyJoined,

        status: alreadyJoined ? "JOINED" : "OPEN",

        workOrder: {
            workOrderNo: workOrder.workOrderNo || "",
            title: getWorkOrderTitle(workOrder),
            categoryName: workOrder?.categorySnapshot?.name || "",
            workTypeName: workOrder?.workTypeSnapshot?.title || "",
            area:
                workOrder?.addressSnapshot?.area ||
                workOrder?.addressSnapshot?.city ||
                pool?.siteSnapshot?.area ||
                "",
            city:
                workOrder?.addressSnapshot?.city ||
                pool?.siteSnapshot?.city ||
                "",
            address:
                workOrder?.addressSnapshot?.fullAddress ||
                pool?.siteSnapshot?.address ||
                "",
            status: workOrder.status || "",
        },

        pool: {
            executionDateKey: pool.executionDateKey || "",
            cityKey: pool.cityKey || "",
            stationKey: pool.stationKey || "",
            workWindow: pool.workWindow || {},
            offerStrategy: pool.offerStrategy || {},
        },
    };
}

export async function getEligibleJobsForWorker({ workerId }) {
    const context = await loadWorkerScoringContext(workerId);

    if (!context.worker) {
        return [];
    }

    if (context.worker.isActive === false || context.worker.isRestricted) {
        return [];
    }

    if (context.worker?.warkrTrust?.trustLevel === "BLOCKED") {
        return [];
    }

    const workerTradeKeys = new Set();

    if (Array.isArray(context.skillProfile?.trades)) {
        for (const trade of context.skillProfile.trades) {
            workerTradeKeys.add(normalizeTradeKey(trade.tradeKey));
        }
    }

    if (Array.isArray(context.worker?.skills)) {
        for (const skill of context.worker.skills) {
            workerTradeKeys.add(normalizeTradeKey(skill));
        }
    }

    if (context.worker?.externalExperience?.claimedTrade) {
        workerTradeKeys.add(
            normalizeTradeKey(context.worker.externalExperience.claimedTrade)
        );
    }

    const tradeList = Array.from(workerTradeKeys).filter(Boolean);

    if (!tradeList.length) {
        return [];
    }

    const pools = await WorkerPool.find({
        isActive: true,
        status: {
            $in: [
                "OPEN",
                "PARTIAL",
                "FULL",
                "FULL_WITH_STANDBY",
                "FILLED",
                "LOCK_READY",
            ],
        },
        "roles.tradeKey": { $in: tradeList },
    }).lean();

    if (!pools.length) {
        return [];
    }

    const poolIds = pools.map((pool) => pool._id);
    const workOrderIds = pools.map((pool) => pool.workOrderId);

    const [workOrders, participations] = await Promise.all([
        WorkOrder.find({
            _id: { $in: workOrderIds },
        }).lean(),

        WorkerPoolParticipation.find({
            poolId: { $in: poolIds },
            workerId,
            isActive: true,
            status: {
                $in: [
                    "SELECTED",
                    "STANDBY",
                    "BACKUP",
                    "CONFIRMED",
                    "LOCKED",
                    "JOINED",
                    "SHORTLISTED",
                    "ALLOCATED",
                ],
            },
        }).lean(),
    ]);

    const workOrderMap = new Map(
        workOrders.map((order) => [String(order._id), order])
    );

    const joinedRoleSet = new Set(
        participations.map(
            (item) => `${String(item.poolId)}:${String(item.roleKey)}`
        )
    );

    const jobs = [];

    for (const pool of pools) {
        const workOrder = workOrderMap.get(String(pool.workOrderId));

        if (!workOrder) continue;

        const allowedStatuses = [
            "WORKER_POOL_LIVE",
            "WORKER_ASSIGNMENT_IN_PROGRESS",
            "READY_FOR_WORKER_ASSIGNMENT",
            "CREW_SELECTION_IN_PROGRESS",
            "CREW_LOCK_READY",
        ];

        if (
            workOrder.status &&
            !allowedStatuses.includes(String(workOrder.status || ""))
        ) {
            continue;
        }

        for (const role of pool.roles || []) {
            const roleTradeKey = normalizeTradeKey(role.tradeKey);

            if (!tradeList.includes(roleTradeKey)) continue;

            if (!roleHasOpenCapacity(role)) continue;

            const alreadyJoined = joinedRoleSet.has(
                `${String(pool._id)}:${String(role.roleKey)}`
            );

            const scoreResult = await calculateWorkerPoolRoleScore({
                workerId,
                pool,
                role,
                workOrder,
                context,
            });

            if (!scoreResult.eligible && !alreadyJoined) {
                continue;
            }

            jobs.push(
                mapEligibleJob({
                    pool,
                    role,
                    workOrder,
                    scoreResult,
                    alreadyJoined,
                })
            );
        }
    }

    return jobs.sort(
        (a, b) => Number(b.matchScore || 0) - Number(a.matchScore || 0)
    );
}