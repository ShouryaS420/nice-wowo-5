import express from "express";

import {
    stationsList,
    stationRooms,
    roomLayout,
    bedDetails,
    stationDetail,
    assignableWorkers,
    assignBedToWorker,
    createStation,
    addRoomToStation,
    generateRoomBeds,
    opsStaffList,
    stationOpsTeam,
    replaceStationOpsTeam,
    modifyStationOpsTeam,
} from "../controllers/station/station.controller.js";

const router = express.Router();

router.get(
    "/stations",
    stationsList
);

router.get("/ops-staff", opsStaffList);

router.get(
    "/stations/:stationId/rooms",
    stationRooms
);

router.get(
    "/rooms/:roomId/layout",
    roomLayout
);

router.get(
    "/beds/:bedId",
    bedDetails
);

router.get(
    "/stations/:stationId",
    stationDetail
);

router.get("/stations/:stationId/ops-team", stationOpsTeam);
router.put("/stations/:stationId/ops-team", replaceStationOpsTeam);
router.patch("/stations/:stationId/ops-team", modifyStationOpsTeam);

router.get("/assignable-workers", assignableWorkers);

router.post("/beds/:bedId/assign-worker", assignBedToWorker);

router.post("/stations", createStation);

router.post("/stations/:stationId/rooms", addRoomToStation);

router.post("/rooms/:roomId/generate-beds", generateRoomBeds);

export default router;