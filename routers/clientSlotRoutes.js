import express from "express";
import { getAvailableWorkSlots } from "../controllers/clientSlotController.js";

const router = express.Router();

router.get("/available", getAvailableWorkSlots);

export default router;