import express from "express";
import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";
import {
  listUnreadWorkerAppEvents,
  markWorkerAppEventSeen,
  actionWorkerAppEvent,
  dismissWorkerAppEvent,
  recordWorkerNotificationLifecycle,
  listWorkerNotificationHistory,
  performWorkerPriorityAlertAction,
  recordWorkerPriorityAlertLifecycleStage,
} from "../controllers/workerAppEvent.controller.js";

const router = express.Router();
router.use(isVendorAuthenticated);
router.get("/unread", listUnreadWorkerAppEvents);
router.get("/notification-history", listWorkerNotificationHistory);
router.post("/:eventId/seen", markWorkerAppEventSeen);
router.post("/:eventId/action", actionWorkerAppEvent);
router.post("/:eventId/perform-action", performWorkerPriorityAlertAction);
router.post("/:eventId/dismiss", dismissWorkerAppEvent);
router.post("/:eventId/notification-lifecycle", recordWorkerNotificationLifecycle);
router.post("/:eventId/lifecycle", recordWorkerPriorityAlertLifecycleStage);
export default router;
