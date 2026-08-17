import crypto from "crypto";
import WorkOrder from "../models/workOrder/WorkOrder.js";
import WorkEstimate from "../models/workOrder/WorkEstimate.js";
import razorpay from "../config/razorpay.js";
import { lockExecutionSlot } from "../services/intelligence/slotLock.service.js";
import { createWorkerPoolForWorkOrder } from "../services/intelligence/workerPool.service.js";
import { startExecutionAfterRemainingPayment } from "../services/operations/operationExecutionPlan.service.js";
import { transitionWorkOrderStatus } from "../services/workOrderLifecycle.service.js";

const TOKEN_AMOUNT = Number(process.env.TOKEN_PAYMENT_AMOUNT || 5000);
const TOKEN_CURRENCY = process.env.TOKEN_PAYMENT_CURRENCY || "INR";

export async function createTokenPaymentOrder(req, res) {
    try {
        const { workOrderId } = req.params;

        const workOrder = await WorkOrder.findById(workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order draft not found",
            });
        }

        if (workOrder.status !== "DRAFT" && workOrder.status !== "PAYMENT_PENDING") {
            return res.status(400).json({
                success: false,
                message: "Token payment can be created only for draft work order",
            });
        }

        if (workOrder.paymentStatus === "TOKEN_PAID") {
            return res.status(400).json({
                success: false,
                message: "Token payment already completed",
            });
        }

        const shortWorkOrderId = String(workOrder._id).slice(-10);
        const shortTime = Date.now().toString().slice(-8);

        const receipt = `wo_${shortWorkOrderId}_${shortTime}`;

        const surveyFee = Number(workOrder?.surveySnapshot?.fee || workOrder?.tokenPayment?.amount || TOKEN_AMOUNT);

        const razorpayOrder = await razorpay.orders.create({
            amount: Math.round(surveyFee * 100),
            currency: TOKEN_CURRENCY,
            receipt,
            notes: {
                workOrderId: String(workOrder._id),
                paymentType: "WORK_ORDER_TOKEN",
            },
        });

        workOrder.status = "PAYMENT_PENDING";
        workOrder.paymentStatus = "TOKEN_ORDER_CREATED";
        workOrder.tokenPayment = {
            amount: surveyFee,
            currency: TOKEN_CURRENCY,
            status: "ORDER_CREATED",
            razorpayOrderId: razorpayOrder.id,
        };

        workOrder.surveySnapshot = {
            ...(workOrder.surveySnapshot?.toObject?.() || workOrder.surveySnapshot || {}),
            fee: surveyFee,
            currency: TOKEN_CURRENCY,
            status: "PAYMENT_PENDING",
        };

        await workOrder.save();

        return res.status(200).json({
            success: true,
            message: "Token payment order created",
            data: {
                workOrderId: workOrder._id,
                razorpayKeyId: process.env.RAZORPAY_KEY_ID,
                razorpayOrderId: razorpayOrder.id,
                amount: surveyFee,
                amountInPaise: Math.round(surveyFee * 100),
                currency: TOKEN_CURRENCY,
                name: "TowardsNorth",
                description: "Work Order Token Payment",
            },
        });
    } catch (error) {
        console.error("Create token payment order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create token payment order",
        });
    }
};

export async function verifyTokenPayment(req, res) {
    try {
        const { workOrderId } = req.params;

        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
        } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({
                success: false,
                message: "Missing Razorpay payment verification fields",
            });
        }

        const workOrder = await WorkOrder.findById(workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        if (workOrder.tokenPayment?.razorpayOrderId !== razorpay_order_id) {
            return res.status(400).json({
                success: false,
                message: "Razorpay order ID mismatch",
            });
        }

        const generatedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        if (generatedSignature !== razorpay_signature) {
            workOrder.paymentStatus = "FAILED";
            workOrder.tokenPayment.status = "FAILED";
            await workOrder.save();

            return res.status(400).json({
                success: false,
                message: "Payment signature verification failed",
            });
        }

        // The token payment books the paid technical survey.
        // We now move into the explicit Warkr lifecycle instead of leaving it as a generic PLACED order.
        workOrder.status = "SURVEY_BOOKED";
        workOrder.payment.paymentStatus = "TOKEN_PAID";
        workOrder.payment.paidAmount = workOrder.tokenPayment.amount || TOKEN_AMOUNT;
        workOrder.payment.tokenAmount = workOrder.tokenPayment.amount || TOKEN_AMOUNT;
        workOrder.payment.paymentRef = razorpay_payment_id;
        workOrder.payment.paidAt = new Date();

        if (workOrder.estimateId) {
            await WorkEstimate.findByIdAndUpdate(workOrder.estimateId, {
                status: "CONVERTED",
            });
        }
        workOrder.paymentStatus = "TOKEN_PAID";
        workOrder.placedAt = new Date();

        const surveyBookedAt = new Date();

        workOrder.surveySnapshot = {
            ...(workOrder.surveySnapshot?.toObject?.() || workOrder.surveySnapshot || {}),
            status: "BOOKED",
            bookedAt: surveyBookedAt,
        };

        workOrder.lifecycleSnapshot = {
            ...(workOrder.lifecycleSnapshot?.toObject?.() || workOrder.lifecycleSnapshot || {}),
            currentStage: "SURVEY_BOOKED",
            surveyBookedAt,
            lastTransitionAt: surveyBookedAt,
            lastTransitionActorType: "CLIENT",
            lastTransitionNote: "Survey booked after token payment",
        };

        workOrder.statusTimeline = [
            ...(Array.isArray(workOrder.statusTimeline) ? workOrder.statusTimeline : []),
            {
                fromStatus: "PAYMENT_PENDING",
                toStatus: "SURVEY_BOOKED",
                event: "TOKEN_PAYMENT_VERIFIED",
                note: "₹5,000 technical survey booked",
                actorType: "CLIENT",
                actorId: workOrder.clientId,
                meta: { razorpayPaymentId: razorpay_payment_id },
                at: surveyBookedAt,
            },
        ];

        workOrder.tokenPayment.status = "PAID";
        workOrder.tokenPayment.razorpayPaymentId = razorpay_payment_id;
        workOrder.tokenPayment.razorpaySignature = razorpay_signature;
        workOrder.tokenPayment.paidAt = new Date();

        await workOrder.save();

        return res.status(200).json({
            success: true,
            message: "Token payment verified and work order placed",
            data: {
                workOrderId: workOrder._id,
                status: workOrder.status,
                paymentStatus: workOrder.paymentStatus,
            },
        });
    } catch (error) {
        console.error("Verify token payment error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to verify token payment",
        });
    }
};

function getRemainingAmount(workOrder) {
    const totalPayable = Number(workOrder?.pricingSnapshot?.totalPayable || 0);
    const tokenPaid = Number(
        workOrder?.payment?.tokenAmount ||
        workOrder?.tokenPayment?.amount ||
        TOKEN_AMOUNT
    );

    return Math.max(totalPayable - tokenPaid, 0);
}

export async function createRemainingPaymentOrder(req, res) {
    try {
        const { workOrderId } = req.params;
        const { slot } = req.body;

        const workOrder = await WorkOrder.findById(workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        if (!["REMAINING_PAYMENT_PENDING", "EXECUTION_PAYMENT_PENDING"].includes(workOrder.status)) {
            return res.status(400).json({
                success: false,
                message: "Remaining payment is not pending for this work order",
            });
        }

        if (!slot?.dateKey) {
            return res.status(400).json({
                success: false,
                message: "Execution start date is required",
            });
        }

        const remainingAmount = getRemainingAmount(workOrder);

        if (!remainingAmount || remainingAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Remaining amount is missing or invalid",
            });
        }

        const shortWorkOrderId = String(workOrder._id).slice(-10);
        const shortTime = Date.now().toString().slice(-8);

        const razorpayOrder = await razorpay.orders.create({
            amount: Math.round(remainingAmount * 100),
            currency: TOKEN_CURRENCY,
            receipt: `wo_rem_${shortWorkOrderId}_${shortTime}`,
            notes: {
                workOrderId: String(workOrder._id),
                paymentType: "WORK_ORDER_REMAINING",
                dateKey: slot.dateKey,
                cityKey: slot.cityKey || "PUNE",
                stationKey: slot.stationKey || "",
            },
        });

        workOrder.remainingPayment = {
            amount: remainingAmount,
            currency: TOKEN_CURRENCY,
            status: "ORDER_CREATED",
            razorpayOrderId: razorpayOrder.id,
            selectedSlot: slot,
            orderCreatedAt: new Date(),
        };

        await workOrder.save();

        return res.status(200).json({
            success: true,
            message: "Remaining payment order created",
            data: {
                workOrderId: workOrder._id,
                razorpayKeyId: process.env.RAZORPAY_KEY_ID,
                razorpayOrderId: razorpayOrder.id,
                amount: remainingAmount,
                amountInPaise: Math.round(remainingAmount * 100),
                currency: TOKEN_CURRENCY,
                name: "Warkr",
                description: "Remaining Work Order Payment",
            },
        });
    } catch (error) {
        console.error("Create remaining payment order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create remaining payment order",
        });
    }
}

export async function verifyRemainingPayment(req, res) {
    try {
        const { workOrderId } = req.params;

        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
            slot,
        } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({
                success: false,
                message: "Missing Razorpay payment verification fields",
            });
        }

        if (!slot?.dateKey) {
            return res.status(400).json({
                success: false,
                message: "Selected execution start date is required",
            });
        }

        const workOrder = await WorkOrder.findById(workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Work order not found",
            });
        }

        if (workOrder.remainingPayment?.razorpayOrderId !== razorpay_order_id) {
            return res.status(400).json({
                success: false,
                message: "Razorpay order ID mismatch",
            });
        }

        const generatedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        if (generatedSignature !== razorpay_signature) {
            workOrder.remainingPayment.status = "FAILED";
            await workOrder.save();

            return res.status(400).json({
                success: false,
                message: "Payment signature verification failed",
            });
        }

        workOrder.remainingPayment.status = "PAID";
        workOrder.remainingPayment.razorpayPaymentId = razorpay_payment_id;
        workOrder.remainingPayment.razorpaySignature = razorpay_signature;
        workOrder.remainingPayment.paidAt = new Date();

        workOrder.payment.paymentStatus = "PAID";
        workOrder.payment.paidAmount =
            Number(workOrder.payment.paidAmount || 0) +
            Number(workOrder.remainingPayment.amount || 0);
        workOrder.payment.paymentRef = razorpay_payment_id;
        workOrder.payment.paidAt = new Date();

        await workOrder.save();

        await transitionWorkOrderStatus({
            workOrderId,
            nextStatus: "EXECUTION_STARTED",
            event: "REMAINING_PAYMENT_VERIFIED",
            note: "Execution payment verified and start date locked",
            actorType: "CLIENT",
            actorId: workOrder.clientId,
            meta: { razorpayPaymentId: razorpay_payment_id },
        });

        const lock = await lockExecutionSlot({
            workOrderId,
            clientId: workOrder.clientId,
            slot: {
                cityKey: slot.cityKey || "PUNE",
                dateKey: slot.dateKey,
                slotKey: slot.slotKey || "START_DATE",
                startTime: slot.startTime || "",
                endTime: slot.endTime || "",
                stationKey: slot.stationKey || "",
            },
            paymentId: razorpay_payment_id,
        });

        const pool = await createWorkerPoolForWorkOrder({
            workOrderId,
            autoGenerateInitialWave: true,
        });

        let operationExecution = null;
        let operationExecutionError = null;

        try {
            operationExecution = await startExecutionAfterRemainingPayment({
                workOrderId,
                poolId: pool?._id,
                paymentId: razorpay_payment_id,
                slot: {
                    cityKey: slot.cityKey || "PUNE",
                    dateKey: slot.dateKey,
                    slotKey: slot.slotKey || "START_DATE",
                    startTime: slot.startTime || "",
                    endTime: slot.endTime || "",
                    stationKey: slot.stationKey || "",
                    display: slot.display || "",
                },
                source: "REMAINING_PAYMENT_VERIFIED",
            });
        } catch (opsError) {
            operationExecutionError = opsError?.message || String(opsError);
            console.error("[OPS3][REMAINING_PAYMENT_TRIGGER_FAILED]", operationExecutionError);
        }

        return res.status(200).json({
            success: true,
            message: "Remaining payment verified and execution start date locked",
            data: {
                workOrderId: workOrder._id,
                status: "EXECUTION_STARTED",
                lock,
                pool,
                operationExecution,
                operationExecutionError,
            },
        });
    } catch (error) {
        console.error("Verify remaining payment error:", error);

        return res.status(500).json({
            success: false,
            message: error.message || "Failed to verify remaining payment",
        });
    }
}