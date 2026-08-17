import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    getTransportRoutePlanRecord,
    listTransportRoutePlanRecords,
    runTransportRouteBatching,
    runTransportRouteBatchingForPlan,
} from "../../controllers/operations/transportRoutePlan.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/route-plans", listTransportRoutePlanRecords);
router.post("/route-plans/batch", runTransportRouteBatching);
router.post("/route-plans/execution-plans/:planId/batch", runTransportRouteBatchingForPlan);
router.get("/route-plans/:routePlanId", getTransportRoutePlanRecord);

export default router;
