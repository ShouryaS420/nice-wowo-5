import VendorUsers from "../models/VendorUsers.js";
import {
    buildExperienceSummary,
    updateWorkerExperienceProfile,
} from "../services/workerExperience.service.js";

export const getMyWorkerExperience = async (req, res) => {
    try {
        const user = await VendorUsers.findById(req.user._id).select(
            "externalExperience warkrTrust trialWork skills skillsV2 skillsDomains skillCategory skillLevel"
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Worker not found",
            });
        }

        return res.json({
            success: true,
            experienceSummary: buildExperienceSummary(user),
            externalExperience: user.externalExperience || {},
            warkrTrust: user.warkrTrust || {},
            trialWork: user.trialWork || {},
        });
    } catch (error) {
        console.error("[WORKER_EXPERIENCE][GET]", error);
        return res.status(500).json({
            success: false,
            message: "Failed to load worker experience",
            error: error.message,
        });
    }
};

export const updateMyWorkerExperience = async (req, res) => {
    try {
        const user = await VendorUsers.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Worker not found",
            });
        }

        if (user.readOnly) {
            return res.status(403).json({
                success: false,
                message: "Profile is under review. You cannot update experience now.",
            });
        }

        const summary = await updateWorkerExperienceProfile(user, req.body);

        return res.json({
            success: true,
            message: "Experience profile saved",
            experienceSummary: summary,
            externalExperience: user.externalExperience,
            warkrTrust: user.warkrTrust,
            trialWork: user.trialWork,
        });
    } catch (error) {
        console.error("[WORKER_EXPERIENCE][UPDATE]", error);
        return res.status(500).json({
            success: false,
            message: "Failed to save worker experience",
            error: error.message,
        });
    }
};