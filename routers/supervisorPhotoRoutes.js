import express from "express";
import { staffAuth } from "../middleware/staffAuth.js";
import { uploadVerificationPhoto } from "../middleware/uploadVerificationPhoto.js";
import {
    deleteSupervisorVerificationPhoto,
    listSupervisorVerificationPhotos,
    uploadSupervisorVerificationPhoto,
} from "../controllers/supervisorPhotoController.js";

const router = express.Router();

router.post(
    "/tasks/:taskId",
    staffAuth,
    uploadVerificationPhoto.single("photo"),
    uploadSupervisorVerificationPhoto
);

router.get(
    "/tasks/:taskId",
    staffAuth,
    listSupervisorVerificationPhotos
);

router.delete(
    "/:photoId",
    staffAuth,
    deleteSupervisorVerificationPhoto
);

export default router;