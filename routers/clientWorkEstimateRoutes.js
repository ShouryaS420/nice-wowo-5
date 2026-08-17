import express from "express";
import {
    createClientWorkEstimate,
    getClientWorkEstimate,
    listClientWorkEstimates,
} from "../controllers/clientWorkEstimateController.js";
import { isClientAuthenticated } from "../middleware/clientAuth.js";

const router = express.Router();

router.post("/", isClientAuthenticated, createClientWorkEstimate);
router.get("/", isClientAuthenticated, listClientWorkEstimates);
router.get("/:estimateId", isClientAuthenticated, getClientWorkEstimate);

export default router;