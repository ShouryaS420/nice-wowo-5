import WorkOrder from "../models/workOrder/WorkOrder.js";
import ClientMaterialProof from "../models/workOrder/ClientMaterialProof.js";
import { ensurePostVerificationPlanningReady } from "../services/workOrder/postVerificationPlanning.service.js";

function getClientId(req) {
    return req.client?._id || req.client?.id || req.user?._id || req.user?.id || null;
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
        uploadedAt: new Date(),
    };
}

export async function submitClientMaterialProof(req, res) {
    try {
        const clientId = getClientId(req);
        const { workOrderId } = req.params;

        if (!clientId) {
            return res.status(401).json({
                success: false,
                message: "Client authentication required.",
            });
        }

        const workOrder = await WorkOrder.findOne({
            _id: workOrderId,
            clientId,
        });

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found.",
            });
        }

        if (workOrder.status !== "CLIENT_ACTION_REQUIRED") {
            return res.status(400).json({
                success: false,
                message: "Material action is not pending for this work order.",
            });
        }

        const photos = (req.files || [])
            .map((file) => getFileUrl(req, file))
            .filter(Boolean);

        if (!photos.length) {
            return res.status(400).json({
                success: false,
                message: "At least one proof photo is required.",
            });
        }

        const now = new Date();

        const materialProof = await ClientMaterialProof.create({
            workOrderId: workOrder._id,
            clientId,
            materialVerificationId: workOrder.verification?.materialVerificationId || null,
            items: workOrder.materialAction?.items || [],
            photos,
            note: req.body.note || "",
            status: "SUBMITTED",
            submittedAt: now,
        });

        workOrder.status = "REMAINING_PAYMENT_PENDING";
        workOrder.materialAction = {
            ...(workOrder.materialAction?.toObject?.() || workOrder.materialAction || {}),
            status: "CLIENT_PROOF_SUBMITTED",
            required: false,
            clientProofId: materialProof._id,
            clientProofPhotos: photos,
            clientNote: req.body.note || "",
            submittedAt: now,
        };

        workOrder.verification = {
            ...(workOrder.verification?.toObject?.() || workOrder.verification || {}),
            clientMaterialProofId: materialProof._id,
            clientMaterialProofSubmittedAt: now,
        };

        await workOrder.save();

        await ensurePostVerificationPlanningReady({
            workOrderId: workOrder._id,
            supervisorTaskId: workOrder.verification?.supervisorTaskId || null,
            supervisorId: null,
        });

        const io = req.app.get("io");

        if (io) {
            io.to(`workOrder:${workOrder._id}`).emit("workOrder:material-proof-submitted", {
                workOrderId: workOrder._id,
                proofId: materialProof._id,
                status: "REMAINING_PAYMENT_PENDING",
                updatedAt: now,
            });

            io.to(`workOrder:${workOrder._id}`).emit("workOrder:remaining-payment-pending", {
                workOrderId: workOrder._id,
                status: "REMAINING_PAYMENT_PENDING",
                updatedAt: now,
            });

            io.emit("admin:workOrder:updated", {
                workOrderId: workOrder._id,
                status: "REMAINING_PAYMENT_PENDING",
                updatedAt: now,
            });
        }

        return res.status(201).json({
            success: true,
            message: "Material proof submitted successfully.",
            data: {
                materialProof,
                workOrderStatus: "REMAINING_PAYMENT_PENDING",
                nextStep: "REMAINING_PAYMENT",
            },
        });
    } catch (error) {
        console.log('error:', error);

        return res.status(500).json({
            success: false,
            message: error.message || "Unable to submit material proof.",
        });
    }
}