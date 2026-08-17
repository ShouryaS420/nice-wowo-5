import express from "express";

import {
    getMyJobs,
} from "../../controllers/intelligence/workerJob.controller.js";

const router = express.Router();

router.get(
    "/my-jobs",
    getMyJobs
);

export default router;