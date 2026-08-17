import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";

function getSupervisorId(req) {
    return req.vendorUser?._id || req.staff?._id || req.staffUser?._id || req.user?._id || null;
}

function getFileUrl(req, file) {
    if (!file) return null;

    const baseUrl = `${req.protocol}://${req.get("host")}`;

    return {
        url: `${baseUrl}/uploads/verification-photos/${file.filename}`,
        path: file.path,
        filename: file.filename,
        mimetype: file.mimetype,
        size: file.size,
    };
}

export async function uploadSupervisorSiteProof(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const uploaded = getFileUrl(req, req.file);

        if (!uploaded?.url) {
            return res.status(400).json({
                success: false,
                message: "Proof photo is required.",
            });
        }

        const proof = {
            type: req.body.type || "SITE_PROOF",
            title: req.body.title || "Site Proof",
            url: uploaded.url,
            path: uploaded.path,
            filename: uploaded.filename,
            latitude: Number(req.body.latitude || 0),
            longitude: Number(req.body.longitude || 0),
            capturedAt: req.body.capturedAt ? new Date(req.body.capturedAt) : new Date(),
            uploadedAt: new Date(),
        };

        const task = await SupervisorTask.findOneAndUpdate(
            {
                _id: taskId,
                supervisorId,
                isActive: true,
            },
            {
                $push: {
                    siteProofPhotos: {
                        $each: [proof],
                        $position: 0,
                    },
                },
                $set: {
                    activeStep: "material",
                    status: "SITE_PROOF_DONE",
                },
            },
            { new: true }
        );

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found.",
            });
        }

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: task.workOrderId,
                assignedSupervisorId: supervisorId,
                isActive: true,
            },
            {
                $push: {
                    siteProofPhotos: {
                        $each: [proof],
                        $position: 0,
                    },
                },
                $set: {
                    activeStep: "material",
                    status: "IN_PROGRESS",
                },
            }
        );

        const io = req.app.get("io");

        if (io) {
            io.to(`workOrder:${task.workOrderId}`).emit("workOrder:site-proof-uploaded", {
                workOrderId: task.workOrderId,
                taskId: task._id,
                photo: proof,
                activeStep: "material",
                updatedAt: new Date(),
            });
        }

        return res.status(201).json({
            success: true,
            message: "Site proof uploaded.",
            data: {
                taskId: task._id,
                workOrderId: task.workOrderId,
                photo: proof,
                siteProofPhotos: task.siteProofPhotos || [],
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to upload site proof.",
        });
    }
}