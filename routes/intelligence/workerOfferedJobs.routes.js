import express from "express";
import { isVendorAuthenticated } from "../../middleware/vendorUserAuth.js";
import {
    acceptMyOfferedJob,
    declineMyOfferedJob,
    getMyOfferedJobDetails,
    listMyOfferedJobs,
    markMyOfferViewed,
} from "../../controllers/intelligence/workerOfferedJobs.controller.js";;

const router = express.Router();

router.use(isVendorAuthenticated);

router.get("/offered", listMyOfferedJobs);
router.get("/offered/:offerId", getMyOfferedJobDetails);
router.patch("/offered/:offerId/viewed", markMyOfferViewed);
router.post("/offered/:offerId/accept", acceptMyOfferedJob);
router.post("/offered/:offerId/decline", declineMyOfferedJob);

export default router;