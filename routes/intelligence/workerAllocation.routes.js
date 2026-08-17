import express from "express";

import {
    allocateWorkerController,
} from "../../controllers/intelligence/workerAllocation.controller.js";

const router = express.Router();

router.post(
    "/participations/:participationId/allocate",
    allocateWorkerController
);

export default router;