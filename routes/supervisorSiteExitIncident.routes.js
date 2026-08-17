import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import {
  decideMySiteExitPermission,
  getMySiteExitIncident,
  listMySiteExitIncidents,
  resolveMySiteExitIncident,
} from "../controllers/supervisorSiteExitIncident.controller.js";

const router = express.Router();
router.use(staffAuth);
router.get("/", listMySiteExitIncidents);
router.get("/:incidentId", getMySiteExitIncident);
router.post("/:incidentId/permission", decideMySiteExitPermission);
router.post("/:incidentId/resolve", resolveMySiteExitIncident);
export default router;
