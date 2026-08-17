import express from "express";
import {
    getShortlistedWorkersController,
    shortlistWorkersController,
} from "../../controllers/intelligence/workerShortlistingController.js";

const router = express.Router();

/**
 * TODO: add admin auth middleware before production.
 */

router.post("/pools/:poolId/shortlist", shortlistWorkersController);

router.get("/pools/:poolId/shortlisted", getShortlistedWorkersController);

export default router;