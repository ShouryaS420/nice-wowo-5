import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
    startSiteSwitch,
    getActiveSiteSwitch,
    markSiteSwitchReached,
    cancelSiteSwitch,
} from "../controllers/staffSiteSwitchController.js";

const router = express.Router();

router.post("/start", staffAuth, startSiteSwitch);
router.get("/active", staffAuth, getActiveSiteSwitch);
router.post("/reached", staffAuth, markSiteSwitchReached);
router.post("/cancel", staffAuth, cancelSiteSwitch);

export default router;