import express from "express";
import {
  createClientSite,
  getDefaultClientSite,
  listClientSites,
  updateClientSite,
  setDefaultClientSite,
  checkClientSiteServiceability
} from "../controllers/ClientSiteController.js";
import { isClientAuthenticated } from "../middleware/clientAuth.js";

const router = express.Router();

router.post("/", isClientAuthenticated, createClientSite);
router.get("/", isClientAuthenticated, listClientSites);
router.get("/default", isClientAuthenticated, getDefaultClientSite);
router.put("/:siteId", isClientAuthenticated, updateClientSite);
router.patch("/:siteId/default", isClientAuthenticated, setDefaultClientSite);
router.post("/check-serviceability", isClientAuthenticated, checkClientSiteServiceability);

export default router;
