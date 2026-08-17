import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";

import {
    checkIn,
    checkOut,
    todayStatus,
} from "../controllers/staffAttendanceController.js";

const router = express.Router();

router.get("/today", staffAuth, todayStatus);

router.post("/check-in", staffAuth, checkIn);

router.post("/check-out", staffAuth, checkOut);

export default router;