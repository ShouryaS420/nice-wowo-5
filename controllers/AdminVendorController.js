import VendorUsers from "../models/VendorUsers.js";

export const verifyVendorBank = async (req, res) => {
    try {
        const { vendorId } = req.params;

        const user = await VendorUsers.findById(vendorId);
        if (!user) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        if (user.bank.status !== "PENDING") {
            return res.status(400).json({
                success: false,
                message: "Bank details are not in pending state",
            });
        }

        user.bank.status = "VERIFIED";
        user.bank.verifiedAt = new Date();
        user.bank.failureReason = "";

        await user.save();

        return res.json({
            success: true,
            message: "Bank details verified successfully",
            bank: user.bank,
        });
    } catch (e) {
        return res.status(500).json({ success: false, message: "Server error", error: e.message });
    }
};

export const rejectVendorBank = async (req, res) => {
    try {
        const { vendorId } = req.params;
        const { reason } = req.body;

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason is required",
            });
        }

        const user = await VendorUsers.findById(vendorId);
        if (!user) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        if (user.bank.status !== "PENDING") {
            return res.status(400).json({
                success: false,
                message: "Bank details are not in pending state",
            });
        }

        user.bank.status = "FAILED";
        user.bank.failureReason = reason;
        user.bank.verifiedAt = null;

        await user.save();

        return res.json({
            success: true,
            message: "Bank details rejected",
            bank: user.bank,
        });
    } catch (e) {
        return res.status(500).json({ success: false, message: "Server error", error: e.message });
    }
};

import WorkCategory from "../models/workCatalog/WorkCategory.js";
import WorkType from "../models/workCatalog/WorkType.js";
import {
    migrateWorkerCapabilities,
    normalizeCapabilityPayload,
    hydrateCapabilityReferences,
} from "../services/workers/workerCapability.service.js";

const capabilityError = (res, error) => res.status(error.statusCode || 500).json({
    success: false,
    code: error.code || error.message || "WORKER_CAPABILITY_ERROR",
    message: error.message || "Unable to process worker capabilities",
});

export const getVendorCapabilities = async (req, res) => {
    try {
        const worker = await VendorUsers.findById(req.params.vendorId)
            .select("fullName username mobile approvalStatus isActive department role skillCategory externalExperience workCapabilities capabilityMigration")
            .lean();
        if (!worker) return res.status(404).json({ success: false, code: "WORKER_NOT_FOUND" });
        return res.json({ success: true, data: worker });
    } catch (error) {
        return capabilityError(res, error);
    }
};

export const migrateVendorCapabilities = async (req, res) => {
    try {
        const worker = await migrateWorkerCapabilities(req.params.vendorId, { force: Boolean(req.body?.force) });
        return res.json({
            success: true,
            message: "Worker capability migration completed",
            data: {
                workCapabilities: worker.workCapabilities,
                capabilityMigration: worker.capabilityMigration,
            },
        });
    } catch (error) {
        return capabilityError(res, error);
    }
};

export const addVendorCapability = async (req, res) => {
    try {
        const worker = await VendorUsers.findById(req.params.vendorId);
        if (!worker) return res.status(404).json({ success: false, code: "WORKER_NOT_FOUND" });
        const normalized = normalizeCapabilityPayload(req.body);
        const hydrated = await hydrateCapabilityReferences(normalized);
        worker.workCapabilities.push(hydrated);
        worker.capabilityMigration = {
            ...(worker.capabilityMigration?.toObject?.() || worker.capabilityMigration || {}),
            version: 1,
            status: hydrated.verified ? "VERIFIED" : "CAPABILITY_REVIEW_REQUIRED",
            reviewedAt: new Date(),
            note: hydrated.verified ? "Capability verified by dashboard admin." : "Capability added and awaiting verification.",
        };
        await worker.save();
        return res.status(201).json({ success: true, data: worker.workCapabilities.at(-1), capabilityMigration: worker.capabilityMigration });
    } catch (error) {
        return capabilityError(res, error);
    }
};

export const updateVendorCapability = async (req, res) => {
    try {
        const worker = await VendorUsers.findById(req.params.vendorId);
        if (!worker) return res.status(404).json({ success: false, code: "WORKER_NOT_FOUND" });
        const capability = worker.workCapabilities.id(req.params.capabilityId);
        if (!capability) return res.status(404).json({ success: false, code: "CAPABILITY_NOT_FOUND" });
        const normalized = normalizeCapabilityPayload({ ...capability.toObject(), ...req.body });
        const hydrated = await hydrateCapabilityReferences(normalized);
        capability.set(hydrated);
        worker.capabilityMigration.status = worker.workCapabilities.every((item) => item.verified && item.active !== false)
            ? "VERIFIED"
            : "CAPABILITY_REVIEW_REQUIRED";
        worker.capabilityMigration.version = 1;
        worker.capabilityMigration.reviewedAt = new Date();
        await worker.save();
        return res.json({ success: true, data: capability, capabilityMigration: worker.capabilityMigration });
    } catch (error) {
        return capabilityError(res, error);
    }
};

export const deleteVendorCapability = async (req, res) => {
    try {
        const worker = await VendorUsers.findById(req.params.vendorId);
        if (!worker) return res.status(404).json({ success: false, code: "WORKER_NOT_FOUND" });
        const capability = worker.workCapabilities.id(req.params.capabilityId);
        if (!capability) return res.status(404).json({ success: false, code: "CAPABILITY_NOT_FOUND" });
        capability.deleteOne();
        worker.capabilityMigration.status = worker.workCapabilities.length ? "CAPABILITY_REVIEW_REQUIRED" : "NOT_STARTED";
        worker.capabilityMigration.reviewedAt = new Date();
        await worker.save();
        return res.json({ success: true, message: "Capability removed" });
    } catch (error) {
        return capabilityError(res, error);
    }
};

export const getCapabilityCatalog = async (_req, res) => {
    try {
        const categories = await WorkCategory.find({ isActive: true }).sort({ displayOrder: 1, name: 1 }).lean();
        const workTypes = await WorkType.find({ isActive: true }).sort({ categoryId: 1, displayOrder: 1, title: 1 }).lean();
        return res.json({
            success: true,
            data: categories.map((category) => ({
                _id: category._id,
                name: category.name,
                slug: category.slug,
                workTypes: workTypes.filter((wt) => String(wt.categoryId) === String(category._id)).map((wt) => ({
                    _id: wt._id,
                    title: wt.title,
                    slug: wt.slug,
                    unit: wt.unit,
                })),
            })),
        });
    } catch (error) {
        return capabilityError(res, error);
    }
};
