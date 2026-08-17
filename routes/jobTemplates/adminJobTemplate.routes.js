import express from "express";
import { requireAdminAuth } from "../../middleware/adminAuth/requireAdminAuth.js";
import { requireRole } from "../../middleware/adminAuth/requireRole.js";
import { getMasters, saveMaster, getTemplates, saveTemplate, getTemplateById, createTemplateVersion, publishTemplateVersion } from "../../controllers/jobTemplates/adminJobTemplate.controller.js";
const router = express.Router();

// router.use(requireAdminAuth, requireRole("founder", "admin"));
router.get("/masters", getMasters);
router.post("/masters", saveMaster);
router.get("/templates", getTemplates);
router.post("/templates", saveTemplate);
router.get("/templates/:id", getTemplateById);
router.post("/templates/:id/versions", createTemplateVersion);
router.post("/templates/:id/versions/:version/publish", publishTemplateVersion);
export default router;
