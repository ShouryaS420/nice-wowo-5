import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    listTodayWorkerAttendanceForStaff,
    getWorkerAttendanceDetailForStaff,
} from "../controllers/staffWorkerAttendanceController.js";

const router = express.Router();

/**
 * Primary Phase 5 APIs
 * VendorUser / Worker attendance only.
 */
router.get(
    "/vendor-user-attendance/today",
    staffAuth,
    listTodayWorkerAttendanceForStaff
);

router.get(
    "/vendor-user-attendance/:attendanceId",
    staffAuth,
    getWorkerAttendanceDetailForStaff
);

/**
 * Backward-compatible aliases.
 */
router.get(
    "/worker-attendance/today",
    staffAuth,
    listTodayWorkerAttendanceForStaff
);

router.get(
    "/worker-attendance/:attendanceId",
    staffAuth,
    getWorkerAttendanceDetailForStaff
);

export default router;