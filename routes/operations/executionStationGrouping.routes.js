import express from "express";
import {
    createExecutionStationGroups,
    listExecutionStationGroups,
    previewExecutionStationGroups,
} from "../../controllers/operations/executionStationGrouping.controller.js";

const router = express.Router();

router.get("/execution-station-groups/preview", previewExecutionStationGroups);
router.post("/execution-station-groups", createExecutionStationGroups);
router.get("/execution-station-groups", listExecutionStationGroups);

router.get("/work-orders/:workOrderId/execution-station-groups/preview", previewExecutionStationGroups);
router.post("/work-orders/:workOrderId/execution-station-groups", createExecutionStationGroups);
router.get("/work-orders/:workOrderId/execution-station-groups", listExecutionStationGroups);

router.get("/worker-pools/:poolId/execution-station-groups/preview", previewExecutionStationGroups);
router.post("/worker-pools/:poolId/execution-station-groups", createExecutionStationGroups);
router.get("/worker-pools/:poolId/execution-station-groups", listExecutionStationGroups);

export default router;
