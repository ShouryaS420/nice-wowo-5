import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    listTransportVehicleRecords,
    syncStationTransportVehicles,
    upsertTransportVehicleRecord,
} from "../../controllers/operations/transportVehicle.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/vehicles", listTransportVehicleRecords);
router.post("/vehicles", upsertTransportVehicleRecord);
router.post("/vehicles/sync-station", syncStationTransportVehicles);

export default router;
