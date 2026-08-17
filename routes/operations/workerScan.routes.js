import express from "express";
import { isVendorAuthenticated } from "../../middleware/vendorUserAuth.js";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    generateMyWorkerScanToken,
    getMyWorkerScanHistory,
    getWorkerScanStages,
    verifyWorkerScan,
} from "../../controllers/operations/workerScan.controller.js";

const router = express.Router();

router.get("/stages", getWorkerScanStages);

router.post(
    "/worker/:workerJobId/token",
    isVendorAuthenticated,
    generateMyWorkerScanToken
);

router.get(
    "/worker/:workerJobId/history",
    isVendorAuthenticated,
    getMyWorkerScanHistory
);

router.post("/verify", staffAuth, verifyWorkerScan);

export default router;
