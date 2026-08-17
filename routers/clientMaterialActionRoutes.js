import express from "express";
import { submitClientMaterialProof } from "../controllers/clientMaterialActionController.js";
import { uploadVerificationPhoto } from "../middleware/uploadVerificationPhoto.js";
import { isClientAuthenticated } from "../middleware/clientAuth.js";

const router = express.Router();

router.post(
    "/work/:workOrderId/material-proof",
    isClientAuthenticated,
    uploadVerificationPhoto.array("photos", 8),
    submitClientMaterialProof
);

export default router;