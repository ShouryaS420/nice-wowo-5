import express from "express";
import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";
import {
  archiveWorkerNotification,
  getWorkerNotificationUnreadCount,
  listWorkerNotifications,
  markAllWorkerNotificationsRead,
  markWorkerNotificationRead,
} from "../controllers/workerNotification.controller.js";

const router = express.Router();

router.use(isVendorAuthenticated);

router.get("/", listWorkerNotifications);
router.get("/unread-count", getWorkerNotificationUnreadCount);

router.patch("/read-all", markAllWorkerNotificationsRead);
router.patch("/:notificationId/read", markWorkerNotificationRead);
router.patch("/:notificationId/archive", archiveWorkerNotification);

export default router;
