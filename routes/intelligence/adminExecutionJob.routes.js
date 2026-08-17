import express from "express";
import {
  createJob,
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
} from "../../controllers/executionJobs/adminExecutionJob.controller.js";

const router = express.Router();

router.get("/", listJobs);
router.post("/", createJob);
router.get("/:jobId/attendance-contract", getJobAttendanceContract);
router.get("/:jobId/payment-preview", getJobPaymentPreview);
router.get("/:jobId/eligible-workers", getEligibleWorkers);
router.post("/:jobId/manual-assign", assignJobWorkersManually);
router.post("/:jobId/worker-pool/publish", publishJobToWorkerPool);
router.get("/:jobId/worker-pool", getJobWorkerPoolStatus);
router.post("/:jobId/worker-pool/expire", expireJobWorkerPool);
router.post("/:jobId/target-earnings/preview", previewTargetEarnings);
router.post("/:jobId/target-earnings/approve", approveTargetEarnings);
router.post("/:jobId/target-earnings/credit", creditTargetEarningsToPocket);
router.get("/:jobId", getJob);
router.patch("/:jobId", updateJob);
router.post("/:jobId/publish", publishJob);
router.post("/:jobId/cancel", cancelJob);

export default router;
