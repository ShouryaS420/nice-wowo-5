import express from "express";
import { isVendorAuthenticated } from "../middleware/vendorUserAuth.js";
import {
    getMeAttendanceConfig,
    checkIn,
    checkOut,
    getToday,
    switchSite,
    getNearbyLocations,
    emergencyCheckout,
    getPendingEmergencyRequests,
    decideEmergencyRequest,
    startJourney,
    cancelJourney,
    pingRangeMonitor,
} from "../controllers/AttendanceVendorController.js";
import {
    getMyWorkerSitePresenceStatus,
    submitWorkerSitePresenceSample,
} from "../controllers/workerSitePresence.controller.js";
import {
    getMyActiveSiteExitIncident,
    requestMySiteExitPermission,
} from "../controllers/workerSiteExitIncident.controller.js";

const r = express.Router();

r.use(isVendorAuthenticated);

r.get("/me", getMeAttendanceConfig);
r.get("/today", getToday);
r.get("/nearby", getNearbyLocations);

r.post("/checkin", checkIn);
r.post("/switch", switchSite);
r.post("/journey/start", startJourney);
r.post("/journey/cancel", cancelJourney);
r.post("/checkout", checkOut);

r.post("/checkout/emergency", emergencyCheckout);

// supervisor dashboard
r.get("/emergency/pending", getPendingEmergencyRequests);
r.post("/emergency/decision", decideEmergencyRequest);

r.post("/ping-range", isVendorAuthenticated, pingRangeMonitor);

// Site Exit Phase 2: monitoring only. Detection and alerting remain disabled.
r.post("/presence/sample", submitWorkerSitePresenceSample);
r.get("/presence/status", getMyWorkerSitePresenceStatus);
r.get("/presence/incidents/active", getMyActiveSiteExitIncident);
r.post("/presence/incidents/:incidentId/permission-request", requestMySiteExitPermission);

export default r;
