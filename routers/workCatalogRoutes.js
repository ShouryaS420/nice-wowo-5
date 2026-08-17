import express from "express";
import { uploadCategoryImage } from "../middleware/uploadCategoryImage.js";

import {
    adminCreateCategory,
    adminCreateMaterialTemplate,
    adminCreateRateCard,
    adminCreateWorkerRoleTemplate,
    adminCreateWorkType,
    adminUpdateCategory,
    adminUpdateMaterialTemplate,
    adminUpdateRateCard,
    adminUpdateWorkerRoleTemplate,
    adminUpdateWorkType,
    getCategoryDetails,
    getWorkTypeDetails,
    listPublicCategories,
} from "../controllers/workCatalogController.js";

const router = express.Router();

router.get("/categories", listPublicCategories);
router.get("/categories/:categoryId/details", getCategoryDetails);
router.get("/work-types/:workTypeId", getWorkTypeDetails);

router.post(
    "/admin/categories",
    uploadCategoryImage.single("image"),
    adminCreateCategory
);

router.put(
    "/admin/categories/:categoryId",
    uploadCategoryImage.single("image"),
    adminUpdateCategory
);

router.post("/admin/work-types", adminCreateWorkType);
router.put("/admin/work-types/:workTypeId", adminUpdateWorkType);

router.post("/admin/rate-cards", adminCreateRateCard);
router.put("/admin/rate-cards/:rateCardId", adminUpdateRateCard);

router.post("/admin/material-templates", adminCreateMaterialTemplate);
router.put("/admin/material-templates/:templateId", adminUpdateMaterialTemplate);

router.post("/admin/worker-role-templates", adminCreateWorkerRoleTemplate);
router.put("/admin/worker-role-templates/:templateId", adminUpdateWorkerRoleTemplate);

export default router;