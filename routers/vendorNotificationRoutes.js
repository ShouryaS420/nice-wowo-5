import express from "express";
import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";
import { registerDeviceToken, sendTestNotificationToMe } from "../controllers/NotificationController.js";

const router = express.Router();

router.post("/register", isVendorAuthenticated, registerDeviceToken);
router.post("/test", isVendorAuthenticated, sendTestNotificationToMe);

export default router;