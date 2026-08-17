import express from "express";
import { requireAdminAuth } from "../middleware/adminAuth/requireAdminAuth.js";
import { requireRole } from "../middleware/adminAuth/requireRole.js";
import { previewSettlement, lockSettlement, paySettlement, listSettlements } from "../controllers/adminWorkerSettlement.controller.js";

const router = express.Router();
// router.use(requireAdminAuth, requireRole("founder", "admin"));
router.get("/", listSettlements);
router.post("/preview", previewSettlement);
router.post("/lock", lockSettlement);
router.post("/:settlementId/pay", paySettlement);
export default router;
