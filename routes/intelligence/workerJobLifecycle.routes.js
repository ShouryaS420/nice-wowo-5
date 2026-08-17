import express from "express";

import {
    acceptJobController,
    reachedSiteController,
    startWorkController,
    completeWorkController,
} from "../../controllers/intelligence/workerJobLifecycle.controller.js";

const router = express.Router();

router.post(
    "/:jobId/accept",
    acceptJobController
);

router.post(
    "/:jobId/reached",
    reachedSiteController
);

router.post(
    "/:jobId/start",
    startWorkController
);

router.post(
    "/:jobId/complete",
    completeWorkController
);

export default router;