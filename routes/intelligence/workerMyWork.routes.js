import express from "express";
import { isVendorAuthenticated } from "../../middleware/vendorUserAuth.js";
import {
    confirmComingToWork,
    getMyWorkDetails,
    getWorkerHomeSummary,
    getWorkerEarningsSummary,
    listMyWork,
    markReachedForWork,
} from "../../controllers/intelligence/workerMyWork.controller.js";

const router = express.Router();

router.use(isVendorAuthenticated);

router.get("/home-summary", getWorkerHomeSummary);
router.get("/earnings-summary", getWorkerEarningsSummary);
router.get("/", listMyWork);
router.get("/:workId", getMyWorkDetails);
router.post("/:jobId/mark-reached", markReachedForWork);

// Legacy endpoint kept temporarily for backward compatibility.
// New WorkerJob attendance flow must use /:jobId/mark-reached.
router.post("/:jobId/coming", confirmComingToWork);

export default router;