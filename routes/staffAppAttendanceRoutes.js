import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    getStaffMe,
    getNearestSite,
    getTodayStaffAttendance,
    checkInStaff,
    checkOutStaff,
    getStaffTodayDashboard,
} from "../controllers/staffAppAttendanceController.js";

const router = express.Router();

router.get("/me", staffAuth, getStaffMe);

router.get("/dashboard/today", staffAuth, getStaffTodayDashboard);

router.get("/attendance/nearest-site", staffAuth, getNearestSite);
router.get("/attendance/today", staffAuth, getTodayStaffAttendance);
router.post("/attendance/check-in", staffAuth, checkInStaff);
router.post("/attendance/check-out", staffAuth, checkOutStaff);

export default router;