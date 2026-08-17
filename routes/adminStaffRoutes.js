import express from "express";
import {
    createStaff,
    listStaff,
    getStaffById,
    updateStaff,
    toggleStaffStatus,
    updateStaffDefaultShift,
    updateStaffOperationProfile,
} from "../controllers/adminStaffController.js";
import { getStaffAttendance, getStaffAttendanceSummary } from "../controllers/staffAttendanceController.js";
import { getStaffReports } from "../controllers/adminStaffReportsController.js";

const router = express.Router();

router.post("/", createStaff);
router.get("/", listStaff);
router.get("/:id", getStaffById);
router.get("/:id/attendance", getStaffAttendance);
router.get("/:id/attendance-summary", getStaffAttendanceSummary);
router.get("/:id/reports", getStaffReports);
router.patch("/:id", updateStaff);
router.patch("/:id/status", toggleStaffStatus);
router.patch("/:id/default-shift", updateStaffDefaultShift);
router.patch("/:staffId/operation-profile", updateStaffOperationProfile);

export default router;