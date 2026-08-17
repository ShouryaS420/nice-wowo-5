import express from "express";
import {
  getClientMe,
  logoutClient,
  sendClientOtp,
  updateClientBasicProfile,
  verifyClientOtp,
} from "../controllers/ClientAuthController.js";
import { isClientAuthenticated } from "../middleware/clientAuth.js";

const router = express.Router();

router.post("/send-otp", sendClientOtp);
router.post("/verify-otp", verifyClientOtp);
router.get("/me", isClientAuthenticated, getClientMe);
router.put("/profile/basic", isClientAuthenticated, updateClientBasicProfile);
router.post("/logout", isClientAuthenticated, logoutClient);

export default router;
