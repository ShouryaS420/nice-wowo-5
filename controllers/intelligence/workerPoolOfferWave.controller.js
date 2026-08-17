import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import {
    expireOldWorkerPoolOffers,
    generateInitialOfferWaveForPool,
    generateNextOfferWaveIfNeeded,
    generateOfferWaveForPool,
    refreshPoolOfferCounters,
} from "../../services/intelligence/workerPoolOfferWave.service.js";
import {
    ensureWorkerPoolOffers,
    runWorkerPoolOfferGuaranteeJob,
} from "../../services/intelligence/workerPoolOfferGuarantee.service.js";

export const runInitialOfferWave = async (req, res) => {
    try {
        const { poolId } = req.params;

        const result = await generateInitialOfferWaveForPool({ poolId });

        return res.json({
            success: true,
            message: "Initial offer wave generated",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][INITIAL]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to generate initial offer wave",
        });
    }
};

export const runNextOfferWave = async (req, res) => {
    try {
        const { poolId } = req.params;

        const result = await generateNextOfferWaveIfNeeded({ poolId });

        return res.json({
            success: true,
            message: "Next offer wave checked",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][NEXT]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to generate next offer wave",
        });
    }
};

export const runSpecificOfferWave = async (req, res) => {
    try {
        const { poolId } = req.params;
        const { waveNo, force } = req.body || {};

        const result = await generateOfferWaveForPool({
            poolId,
            waveNo: waveNo ? Number(waveNo) : null,
            force: Boolean(force),
        });

        return res.json({
            success: true,
            message: "Offer wave generated",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][SPECIFIC]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to generate offer wave",
        });
    }
};

export const expireOffersNow = async (req, res) => {
    try {
        const result = await expireOldWorkerPoolOffers();

        return res.json({
            success: true,
            message: "Expired old offers",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][EXPIRE]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to expire old offers",
        });
    }
};

export const refreshPoolCounters = async (req, res) => {
    try {
        const { poolId } = req.params;

        const pool = await refreshPoolOfferCounters({ poolId });

        return res.json({
            success: true,
            message: "Pool counters refreshed",
            pool,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][REFRESH_COUNTERS]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to refresh pool counters",
        });
    }
};

export const runOfferGuaranteeForPool = async (req, res) => {
    try {
        const { poolId } = req.params;
        const { forceFinalWave = true, source = "manual-pool-offer-guarantee" } = req.body || {};

        const result = await ensureWorkerPoolOffers({
            poolId,
            source,
            forceFinalWave: Boolean(forceFinalWave),
        });

        return res.json({
            success: true,
            message: "Worker pool offer guarantee completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_GUARANTEE][POOL]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run worker pool offer guarantee",
        });
    }
};

export const runOfferGuaranteeNow = async (req, res) => {
    try {
        const { limit = 50, forceFinalWave = true, source = "manual-global-offer-guarantee" } = req.body || {};

        const result = await runWorkerPoolOfferGuaranteeJob({
            source,
            limit: Number(limit) || 50,
            forceFinalWave: Boolean(forceFinalWave),
        });

        return res.json({
            success: true,
            message: "Worker pool offer guarantee job completed",
            result,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_GUARANTEE][RUN_NOW]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run worker pool offer guarantee job",
        });
    }
};

export const listPoolOffers = async (req, res) => {
    try {
        const { poolId } = req.params;
        const { status, roleKey } = req.query || {};

        const query = {
            poolId,
        };

        if (status) {
            query.status = String(status).toUpperCase();
        }

        if (roleKey) {
            query.roleKey = String(roleKey);
        }

        const offers = await WorkerPoolOffer.find(query)
            .sort({
                waveNo: 1,
                roleKey: 1,
                rankScore: -1,
                createdAt: -1,
            })
            .lean();

        return res.json({
            success: true,
            count: offers.length,
            offers,
        });
    } catch (error) {
        console.error("[WORKER_POOL_OFFER_WAVE][LIST_OFFERS]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to list pool offers",
        });
    }
};