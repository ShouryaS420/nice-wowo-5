import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    completeWorkOrderMilestone,
    confirmFinalBoq,
    getWorkOrderLifecycle,
    markExecutionCompleted,
    markExecutionPaymentPending,
    markExecutionStarted,
    markFinalBoqReady,
    markSurveyCompleted,
    updateWorkOrderLifecycle,
    updateWorkOrderMilestoneProgress,
    uploadFinalBoq,
} from "../controllers/workOrderLifecycle.controller.js";

const router = express.Router();

router.get("/work-orders/:workOrderId/lifecycle", staffAuth, getWorkOrderLifecycle);
router.patch("/work-orders/:workOrderId/lifecycle", staffAuth, updateWorkOrderLifecycle);

router.patch("/work-orders/:workOrderId/survey/completed", staffAuth, markSurveyCompleted);

router.patch("/work-orders/:workOrderId/final-boq/upload", staffAuth, uploadFinalBoq);
router.patch("/work-orders/:workOrderId/final-boq/ready", staffAuth, markFinalBoqReady);
router.patch("/work-orders/:workOrderId/final-boq/confirm", staffAuth, confirmFinalBoq);

router.patch("/work-orders/:workOrderId/execution-payment/pending", staffAuth, markExecutionPaymentPending);
router.patch("/work-orders/:workOrderId/execution/started", staffAuth, markExecutionStarted);
router.patch("/work-orders/:workOrderId/execution/completed", staffAuth, markExecutionCompleted);

router.patch("/work-orders/:workOrderId/milestones/:milestoneKey/progress", staffAuth, updateWorkOrderMilestoneProgress);
router.patch("/work-orders/:workOrderId/milestones/:milestoneKey/complete", staffAuth, completeWorkOrderMilestone);

export default router;
