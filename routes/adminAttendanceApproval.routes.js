import express from "express";
import {
  listAdminAttendanceApprovals,
  getAdminAttendanceApproval,
  approveAdminAttendanceApproval,
  rejectAdminAttendanceApproval,
  requestAttendanceApprovalClarification,
} from "../controllers/adminAttendanceApproval.controller.js";

const router = express.Router();

router.get("/", listAdminAttendanceApprovals);
router.get("/:requestId", getAdminAttendanceApproval);
router.post("/:requestId/approve", approveAdminAttendanceApproval);
router.post("/:requestId/reject", rejectAdminAttendanceApproval);
router.post("/:requestId/clarification", requestAttendanceApprovalClarification);

export default router;
