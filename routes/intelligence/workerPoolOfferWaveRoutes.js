import express from "express";
import {
    expireOffersNow,
    listPoolOffers,
    refreshPoolCounters,
    runInitialOfferWave,
    runNextOfferWave,
    runOfferGuaranteeForPool,
    runOfferGuaranteeNow,
    runSpecificOfferWave,
} from "../../controllers/intelligence/workerPoolOfferWave.controller.js";

// Use your existing admin auth middleware here if available.
// Example:
// import { isAdminAuthenticated } from "../../middleware/adminAuth.js";

const router = express.Router();

// For now these are internal/admin test routes.
// Add admin auth middleware here in your project.
// router.use(isAdminAuthenticated);

router.post("/pools/:poolId/waves/initial", runInitialOfferWave);
router.post("/pools/:poolId/waves/next", runNextOfferWave);
router.post("/pools/:poolId/waves/run", runSpecificOfferWave);
router.post("/pools/:poolId/offer-guarantee", runOfferGuaranteeForPool);
router.post("/offer-guarantee/run-now", runOfferGuaranteeNow);

router.post("/offers/expire", expireOffersNow);

router.post("/pools/:poolId/refresh-counters", refreshPoolCounters);
router.get("/pools/:poolId/offers", listPoolOffers);

export default router;