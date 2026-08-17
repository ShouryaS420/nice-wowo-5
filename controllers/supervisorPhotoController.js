import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorVerification from "../models/workOrder/SupervisorVerification.js";
import VerificationPhoto from "../models/workOrder/VerificationPhoto.js";
import { emitVerificationUpdated } from "../services/realtime/realtimeEvents.js";

function getSupervisorId(req) {
    return req.staff?._id || req.staffUser?._id || req.user?._id;
}

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

function toNumber(value, fallback = null) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function getFileUrl(req, file) {
    const baseUrl = `${req.protocol}://${req.get("host")}`;
    return `${baseUrl}/uploads/verification-photos/${file.filename}`;
}

/**
 * POST /api/supervisor/photos/tasks/:taskId
 */
export async function uploadSupervisorVerificationPhoto(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Photo file is required",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const workOrder = await WorkOrder.findById(task.workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Linked work order not found",
            });
        }

        const verification = await SupervisorVerification.findOne({
            supervisorTaskId: task._id,
            supervisorId,
        });

        if (!verification?.reached?.isReached) {
            return res.status(400).json({
                success: false,
                message: "Please mark reached site before uploading proof photos",
            });
        }

        const {
            photoType = "OTHER",
            typeLabel = "",
            materialItemId = "",
            materialItemTitle = "",
            latitude,
            longitude,
            accuracy,
            capturedAt,
        } = req.body;

        const photo = await VerificationPhoto.create({
            supervisorTaskId: task._id,
            workOrderId: workOrder._id,
            supervisorId,

            photoType,
            typeLabel,

            materialItemId,
            materialItemTitle,

            file: {
                url: getFileUrl(req, req.file),
                path: req.file.path,
                filename: req.file.filename,
                mimetype: req.file.mimetype,
                size: req.file.size,
            },

            location: {
                latitude: toNumber(latitude),
                longitude: toNumber(longitude),
                accuracy: toNumber(accuracy),
            },

            capturedAt: capturedAt ? new Date(capturedAt) : new Date(),
        });

        if (photoType === "MATERIAL_PROOF") {
            task.status = "MATERIAL_CHECK_PENDING";
        } else if (
            ["ASSIGNED", "ACCEPTED", "VISIT_CONFIRMED", "REACHED_SITE"].includes(
                task.status
            )
        ) {
            task.status = "SITE_PHOTO_PENDING";
        }

        await task.save();

        verification.status =
            photoType === "MATERIAL_PROOF" ? "MATERIAL_PENDING" : "PHOTO_PENDING";
        await verification.save();

        emitVerificationUpdated({
            supervisorId,
            taskId: task._id,
            workOrderId: workOrder._id,
            step: photoType === "MATERIAL_PROOF" ? "MATERIAL_PHOTO" : "SITE_PHOTO",
            status: task.status,
            data: {
                photo,
            },
        });

        return res.status(201).json({
            success: true,
            message: "Verification photo uploaded",
            data: {
                photo,
                taskStatus: task.status,
                verificationStatus: verification.status,
            },
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to upload verification photo");
    }
}

/**
 * GET /api/supervisor/photos/tasks/:taskId
 */
export async function listSupervisorVerificationPhotos(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        }).lean();

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const photos = await VerificationPhoto.find({
            supervisorTaskId: task._id,
            supervisorId,
            isActive: true,
        })
            .sort({ createdAt: -1 })
            .lean();

        return res.json({
            success: true,
            data: photos,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch verification photos");
    }
}

/**
 * DELETE /api/supervisor/photos/:photoId
 */
export async function deleteSupervisorVerificationPhoto(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { photoId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const photo = await VerificationPhoto.findOneAndUpdate(
            {
                _id: photoId,
                supervisorId,
                isActive: true,
            },
            {
                isActive: false,
            },
            { new: true }
        );

        if (!photo) {
            return res.status(404).json({
                success: false,
                message: "Photo not found",
            });
        }

        return res.json({
            success: true,
            message: "Photo removed",
            data: photo,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to remove photo");
    }
}