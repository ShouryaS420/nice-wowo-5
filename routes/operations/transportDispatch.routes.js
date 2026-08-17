import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    createTransportTripTasks,
    listTransportTrips,
    markDriverReachedStationAtPickup,
    markDriverReturnedToStation,
    startTransportTripTask,
} from "../../controllers/operations/transportDispatch.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/trips", listTransportTrips);
router.post("/trips", createTransportTripTasks);
router.post("/trips/:tripId/driver-reached-station", markDriverReachedStationAtPickup);
router.post("/trips/:tripId/start", startTransportTripTask);
router.post("/trips/:tripId/driver-returned", markDriverReturnedToStation);

export default router;
