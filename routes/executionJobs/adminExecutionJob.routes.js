import express from "express";
import { getAssignmentMonitor, retryMatching, expireAndRefill } from "../../controllers/executionJobs/executionJobAssignmentMonitor.controller.js";
import {
  createJob,
  recommendJobTeam,
  listJobs,
  getJob,
  updateJob,
  publishJob,
  cancelJob,
  getJobAttendanceContract,
  getJobPaymentPreview,
  getEligibleWorkers,
  assignJobWorkersManually,
  publishJobToWorkerPool,
  getJobWorkerPoolStatus,
  expireJobWorkerPool,
  previewTargetEarnings,
  approveTargetEarnings,
  creditTargetEarningsToPocket,
  ensureSupervisor,
} from "../../controllers/executionJobs/adminExecutionJob.controller.js";

const router = express.Router();

router.get("/", listJobs);
router.post("/team-recommendation", recommendJobTeam);
router.post("/", createJob);
router.get("/:jobId/attendance-contract", getJobAttendanceContract);
router.get("/:jobId/payment-preview", getJobPaymentPreview);
router.get("/:jobId/eligible-workers", getEligibleWorkers);
router.post("/:jobId/manual-assign", assignJobWorkersManually);
router.post("/:jobId/worker-pool/publish", publishJobToWorkerPool);
router.get("/:jobId/worker-pool", getJobWorkerPoolStatus);
router.get("/:jobId/assignment-monitor", getAssignmentMonitor);
router.post("/:jobId/assignment-monitor/retry", retryMatching);
router.post("/:jobId/assignment-monitor/expire-and-refill", expireAndRefill);
router.post("/:jobId/worker-pool/expire", expireJobWorkerPool);
router.post("/:jobId/target-earnings/preview", previewTargetEarnings);
router.post("/:jobId/target-earnings/approve", approveTargetEarnings);
router.post("/:jobId/target-earnings/credit", creditTargetEarningsToPocket);
router.get("/:jobId", getJob);
router.patch("/:jobId", updateJob);
router.post("/:jobId/publish", publishJob);
router.post("/:jobId/cancel", cancelJob);

router.post("/:jobId/ensure-supervisor", ensureSupervisor);

export default router;
