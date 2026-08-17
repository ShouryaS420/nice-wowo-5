import express from "express";
import {
    createWorkerPoolController,
    getWorkerPoolController,
    joinPoolInviteController,
    listMyPoolInvitesController,
    markPoolInviteViewedController,
} from "../../controllers/intelligence/workerPoolController.js";

const router = express.Router();

/**
 * TODO:
 * - Add admin auth for create/get pool.
 * - Add worker/vendor auth for my invites/join.
 */

router.post("/work-orders/:workOrderId/create", createWorkerPoolController);
router.get("/work-orders/:workOrderId", getWorkerPoolController);

router.get("/my/invites", listMyPoolInvitesController);
router.patch("/invites/:inviteId/viewed", markPoolInviteViewedController);
router.post("/invites/:inviteId/join", joinPoolInviteController);

export default router;