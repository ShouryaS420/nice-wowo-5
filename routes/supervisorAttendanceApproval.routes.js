import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import { getSupervisorAttendanceApprovalDetails, listSupervisorAttendanceApprovals, verifySupervisorAttendanceApproval } from "../controllers/supervisorAttendanceApproval.controller.js";

const router = express.Router();
router.use(staffAuth);
router.get("/", listSupervisorAttendanceApprovals);
router.get("/:requestId", getSupervisorAttendanceApprovalDetails);
router.post("/:requestId/verify", verifySupervisorAttendanceApproval);
export default router;
