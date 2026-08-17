import express from "express";
import {
    verifyVendorBank,
    rejectVendorBank,
    getVendorCapabilities,
    migrateVendorCapabilities,
    addVendorCapability,
    updateVendorCapability,
    deleteVendorCapability,
    getCapabilityCatalog,
} from "../controllers/AdminVendorController.js";

const router = express.Router();

router.patch(
    "/vendor/:vendorId/bank/verify",
    verifyVendorBank
);

router.patch(
    "/vendor/:vendorId/bank/reject",
    rejectVendorBank
);

router.get("/admin/worker-capabilities/catalog", getCapabilityCatalog);
router.get("/admin/vendors/:vendorId/capabilities", getVendorCapabilities);
router.post("/admin/vendors/:vendorId/capabilities/migrate", migrateVendorCapabilities);
router.post("/admin/vendors/:vendorId/capabilities", addVendorCapability);
router.patch("/admin/vendors/:vendorId/capabilities/:capabilityId", updateVendorCapability);
router.delete("/admin/vendors/:vendorId/capabilities/:capabilityId", deleteVendorCapability);

export default router;
