import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolInvite from "../../models/intelligence/WorkerPoolInvite.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import {
    createWorkerPoolForWorkOrder,
    joinWorkerPoolInvite,
} from "../../services/intelligence/workerPool.service.js";
import WorkOrder from "../../models/workOrder/WorkOrder.js";

function getWorkerId(req) {
    return (
        req.vendor?._id ||
        req.vendorUser?._id ||
        req.user?._id ||
        req.worker?._id ||
        null
    );
}

function isExpired(offer) {
    if (!offer?.expiresAt) return false;
    return new Date(offer.expiresAt).getTime() <= Date.now();
}

function mapOfferForOldInviteApp(offer, workOrderMap = new Map()) {
    const workOrder = workOrderMap.get(String(offer.workOrderId));
    const expired = isExpired(offer);

    return {
        inviteId: offer._id,
        offerId: offer._id,
        poolId: offer.poolId,
        workOrderId: offer.workOrderId,

        tradeKey: offer.tradeKey,
        roleKey: offer.roleKey,
        roleName: offer.roleName,

        matchScore: offer.scoreSnapshot?.finalScore || offer.rankScore || 0,
        status: expired ? "EXPIRED" : offer.status,
        invitedAt: offer.offeredAt,
        expiresAt: offer.expiresAt,

        source: "WORKER_POOL_OFFER",

        workOrder: {
            workOrderNo: workOrder?.workOrderNo || "",
            title:
                workOrder?.workTypeSnapshot?.title ||
                workOrder?.categorySnapshot?.name ||
                "Work Order",
            categoryName: workOrder?.categorySnapshot?.name || "",
            workTypeName: workOrder?.workTypeSnapshot?.title || "",
            area:
                workOrder?.addressSnapshot?.area ||
                workOrder?.addressSnapshot?.city ||
                "",
            address: workOrder?.addressSnapshot?.fullAddress || "",
            city: workOrder?.addressSnapshot?.city || "",
            status: workOrder?.status || "",
        },
    };
}

export async function createWorkerPoolController(req, res) {
    try {
        const { workOrderId } = req.params;

        const data = await createWorkerPoolForWorkOrder({
            workOrderId,
            autoGenerateInitialWave: true,
        });

        return res.status(201).json({
            success: true,
            message: "Smart worker pool created.",
            data,
        });
    } catch (error) {
        console.error("[WORKER_POOL][CREATE]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to create worker pool.",
        });
    }
}

export async function getWorkerPoolController(req, res) {
    try {
        const { workOrderId } = req.params;

        const pool = await WorkerPool.findOne({
            workOrderId,
            isActive: true,
        }).lean();

        const offers = pool
            ? await WorkerPoolOffer.find({
                poolId: pool._id,
                isActive: true,
            })
                .sort({ rankScore: -1, createdAt: -1 })
                .lean()
            : [];

        const oldInvites = pool
            ? await WorkerPoolInvite.find({
                poolId: pool._id,
                isActive: true,
            })
                .sort({ matchScore: -1, createdAt: -1 })
                .lean()
            : [];

        return res.json({
            success: true,
            data: {
                pool,
                offers,
                oldInvites,
            },
        });
    } catch (error) {
        console.error("[WORKER_POOL][GET]", error);

        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch worker pool.",
        });
    }
}

/**
 * Old invite join route compatibility.
 * New app should use:
 * POST /api/intelligence/worker-offers/offered/:offerId/accept
 */
export async function joinPoolInviteController(req, res) {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required.",
            });
        }

        const { inviteId } = req.params;

        const offer = await joinWorkerPoolInvite({
            inviteId,
            workerId,
        });

        return res.json({
            success: true,
            message: "This work is available in the new smart offer system. Please refresh Available Jobs.",
            data: offer,
        });
    } catch (error) {
        console.error("[WORKER_POOL][JOIN_INVITE_COMPAT]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to join pool.",
        });
    }
}

/**
 * Old /my/invites route compatibility.
 * It now returns WorkerPoolOffer records in invite-like shape.
 */
export async function listMyPoolInvitesController(req, res) {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required.",
            });
        }

        const status = String(req.query.status || "OPEN").toUpperCase();

        const query = {
            workerId,
            isActive: true,
        };

        if (status === "OPEN" || status === "ACTIVE") {
            query.status = { $in: ["OFFERED", "VIEWED"] };
        } else if (status !== "ALL") {
            query.status = status;
        }

        const offers = await WorkerPoolOffer.find(query)
            .sort({ rankScore: -1, createdAt: -1 })
            .lean();

        const workOrderIds = [...new Set(offers.map((offer) => String(offer.workOrderId)))];

        const workOrders = await WorkOrder.find({
            _id: { $in: workOrderIds },
        }).lean();

        const workOrderMap = new Map(
            workOrders.map((workOrder) => [String(workOrder._id), workOrder])
        );

        const data = offers.map((offer) => mapOfferForOldInviteApp(offer, workOrderMap));

        return res.json({
            success: true,
            count: data.length,
            data,
        });
    } catch (error) {
        console.error("[WORKER_POOL][MY_INVITES_COMPAT]", error);

        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch pool invites.",
        });
    }
}

export async function markPoolInviteViewedController(req, res) {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required.",
            });
        }

        const { inviteId } = req.params;

        const offer = await WorkerPoolOffer.findOne({
            _id: inviteId,
            workerId,
            isActive: true,
        });

        if (offer) {
            if (offer.status === "OFFERED") {
                offer.status = "VIEWED";
                offer.viewedAt = new Date();
                await offer.save();
            }

            return res.json({
                success: true,
                message: "Offer marked as viewed.",
                data: offer,
            });
        }

        const invite = await WorkerPoolInvite.findOne({
            _id: inviteId,
            workerId,
            isActive: true,
        });

        if (!invite) {
            return res.status(404).json({
                success: false,
                message: "Invite not found.",
            });
        }

        if (invite.status === "INVITED") {
            invite.status = "VIEWED";
            invite.viewedAt = new Date();
            await invite.save();
        }

        return res.json({
            success: true,
            message: "Invite marked as viewed.",
            data: invite,
        });
    } catch (error) {
        console.error("[WORKER_POOL][MARK_VIEWED_COMPAT]", error);

        return res.status(500).json({
            success: false,
            message: error.message || "Unable to mark invite viewed.",
        });
    }
}