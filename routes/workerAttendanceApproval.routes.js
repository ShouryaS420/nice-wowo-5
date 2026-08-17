import express from "express";
import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";
import {
  getAttendanceApprovalHistory,
  getCurrentAttendanceApproval,
  requestAttendanceApproval,
} from "../controllers/workerAttendanceApproval.controller.js";

const router = express.Router();
router.use(isVendorAuthenticated);
router.post("/request", requestAttendanceApproval);
router.get("/current", getCurrentAttendanceApproval);
router.get("/history", getAttendanceApprovalHistory);
export default router;
