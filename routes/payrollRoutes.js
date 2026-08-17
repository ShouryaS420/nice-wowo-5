import express from "express";

import {
    generatePayroll,
    addAdjustment,
    listPayroll,
} from "../controllers/payrollController.js";

const router = express.Router();

router.post("/generate", generatePayroll);

router.get("/", listPayroll);

router.post("/:id/adjustment", addAdjustment);

export default router;