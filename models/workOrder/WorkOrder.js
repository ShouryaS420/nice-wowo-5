import mongoose from "mongoose";

const { Schema } = mongoose;

const selectedOptionSchema = new Schema(
    {
        groupKey: { type: String, trim: true, default: "" },
        groupTitle: { type: String, trim: true, default: "" },
        optionLabel: { type: String, trim: true, default: "" },
        optionValue: { type: String, trim: true, default: "" },
        rateMultiplier: { type: Number, default: 1 },
        extraRate: { type: Number, default: 0 },
    },
    { _id: false }
);

const measurementSchema = new Schema(
    {
        key: { type: String, trim: true, default: "" },
        label: { type: String, trim: true, default: "" },
        value: { type: Schema.Types.Mixed, default: "" },
        unit: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const addressSnapshotSchema = new Schema(
    {
        label: { type: String, trim: true, default: "" },
        fullAddress: { type: String, trim: true, default: "" },
        landmark: { type: String, trim: true, default: "" },
        city: { type: String, trim: true, default: "" },
        pincode: { type: String, trim: true, default: "" },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
    },
    { _id: false }
);

const slotSnapshotSchema = new Schema(
    {
        date: { type: Date, required: true },
        dateLabel: { type: String, trim: true, default: "" },
        startTime: { type: String, trim: true, default: "" },
        endTime: { type: String, trim: true, default: "" },
        display: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const pricingSnapshotSchema = new Schema(
    {
        unit: { type: String, trim: true, default: "sqft" },
        quantity: { type: Number, default: 0 },
        baseRate: { type: Number, default: 0 },
        baseAmount: { type: Number, default: 0 },
        optionExtraAmount: { type: Number, default: 0 },
        urgencyType: { type: String, default: "NORMAL" },
        urgencyPercent: { type: Number, default: 0 },
        urgencyAmount: { type: Number, default: 0 },
        surgePercent: { type: Number, default: 0 },
        surgeAmount: { type: Number, default: 0 },
        subtotalBeforeFees: { type: Number, default: 0 },
        platformFee: { type: Number, default: 10 },
        gstPercent: { type: Number, default: 18 },
        gstAmount: { type: Number, default: 0 },
        totalPayable: { type: Number, default: 0 },
        minChargeApplied: { type: Boolean, default: false },
    },
    { _id: false }
);

const workItemSnapshotSchema = new Schema(
    {
        localId: { type: String, trim: true, default: "" },
        estimateId: { type: Schema.Types.ObjectId, ref: "work-estimates", default: null },

        categoryId: { type: Schema.Types.ObjectId, ref: "work-categories", default: null },
        categoryName: { type: String, trim: true, default: "" },

        workTypeId: { type: Schema.Types.ObjectId, ref: "work-types", default: null },
        workTypeTitle: { type: String, trim: true, default: "" },

        serviceMode: { type: String, trim: true, default: "LABOUR_ONLY" },
        urgencyType: { type: String, trim: true, default: "NORMAL" },

        measurements: [measurementSchema],
        measurementSummary: { type: Schema.Types.Mixed, default: null },
        selectedOptions: { type: Schema.Types.Mixed, default: {} },
        selectedOptionValues: { type: Schema.Types.Mixed, default: {} },
        pricingSnapshot: { type: Schema.Types.Mixed, default: null },

        executionPlanSnapshot: { type: Schema.Types.Mixed, default: null },
        boqSnapshot: { type: Array, default: [] },
        milestonesSnapshot: { type: Array, default: [] },
        paymentScheduleSnapshot: { type: Array, default: [] },
    },
    { _id: false }
);

const materialActionItemSchema = new Schema(
    {
        itemKey: { type: String, trim: true, default: "" },
        title: { type: String, trim: true, default: "" },
        status: { type: String, trim: true, default: "" },
        requiredHint: { type: String, trim: true, default: "" },
        proofRequired: { type: Boolean, default: false },
        requiredQty: { type: String, trim: true, default: "" },
        availableQty: { type: String, trim: true, default: "" },
        shortageQty: { type: String, trim: true, default: "" },
        blocking: { type: Boolean, default: false },
        photos: { type: Array, default: [] },
        remarks: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const verificationSnapshotSchema = new Schema(
    {
        status: { type: String, trim: true, default: "" },
        supervisorTaskId: { type: Schema.Types.ObjectId, ref: "supervisor-tasks", default: null },
        materialVerificationId: { type: Schema.Types.ObjectId, ref: "material-verifications", default: null },
        hasMissingMaterial: { type: Boolean, default: false },
        missingMaterialItems: { type: [materialActionItemSchema], default: [] },
        materialSummary: { type: Schema.Types.Mixed, default: null },
        supervisorSubmittedAt: { type: Date, default: null },
        clientMaterialProofId: { type: Schema.Types.ObjectId, ref: "client-material-proofs", default: null },
        clientMaterialProofSubmittedAt: { type: Date, default: null },
    },
    { _id: false }
);

const surveySnapshotSchema = new Schema(
    {
        fee: { type: Number, default: 5000 },
        currency: { type: String, trim: true, default: "INR" },
        status: {
            type: String,
            enum: ["NOT_REQUIRED", "PAYMENT_PENDING", "BOOKED", "COMPLETED", "CANCELLED"],
            default: "PAYMENT_PENDING",
            index: true,
        },
        bookedAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        adjustedAgainstFinalBill: { type: Boolean, default: false },
    },
    { _id: false }
);


const statusTimelineItemSchema = new Schema(
    {
        fromStatus: { type: String, trim: true, default: "" },
        toStatus: { type: String, trim: true, default: "" },
        event: { type: String, trim: true, default: "" },
        note: { type: String, trim: true, default: "" },
        actorType: {
            type: String,
            enum: ["SYSTEM", "CLIENT", "STAFF", "SUPERVISOR", "ADMIN", ""],
            default: "SYSTEM",
        },
        actorId: { type: Schema.Types.ObjectId, default: null },
        meta: { type: Schema.Types.Mixed, default: null },
        at: { type: Date, default: Date.now },
    },
    { _id: false }
);

const milestoneProgressTimelineItemSchema = new Schema(
    {
        milestoneKey: { type: String, trim: true, default: "" },
        status: { type: String, trim: true, default: "" },
        progressPercent: { type: Number, default: null },
        note: { type: String, trim: true, default: "" },
        actorType: {
            type: String,
            enum: ["SYSTEM", "CLIENT", "STAFF", "SUPERVISOR", "ADMIN", ""],
            default: "SUPERVISOR",
        },
        actorId: { type: Schema.Types.ObjectId, default: null },
        meta: { type: Schema.Types.Mixed, default: null },
        at: { type: Date, default: Date.now },
    },
    { _id: false }
);

const lifecycleSnapshotSchema = new Schema(
    {
        currentStage: { type: String, trim: true, default: "DRAFT" },
        surveyBookedAt: { type: Date, default: null },
        surveyCompletedAt: { type: Date, default: null },
        finalBoqReadyAt: { type: Date, default: null },
        finalBoqConfirmedAt: { type: Date, default: null },
        executionPaymentPendingAt: { type: Date, default: null },
        executionStartedAt: { type: Date, default: null },
        milestoneInProgressAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        lastTransitionAt: { type: Date, default: null },
        lastTransitionBy: { type: Schema.Types.ObjectId, default: null },
        lastTransitionActorType: { type: String, trim: true, default: "SYSTEM" },
        lastTransitionNote: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const materialActionSchema = new Schema(
    {
        required: { type: Boolean, default: false },
        status: { type: String, trim: true, default: "NOT_REQUIRED" },
        items: { type: [materialActionItemSchema], default: [] },
        createdAt: { type: Date, default: null },
        clientProofId: { type: Schema.Types.ObjectId, ref: "client-material-proofs", default: null },
        clientProofPhotos: { type: Array, default: [] },
        clientNote: { type: String, trim: true, default: "" },
        submittedAt: { type: Date, default: null },
    },
    { _id: false }
);

const workOrderSchema = new Schema(
    {
        workOrderNo: {
            type: String,
            required: true,
            unique: true,
            index: true,
            trim: true,
        },

        clientId: {
            type: Schema.Types.ObjectId,
            ref: "client-users",
            required: true,
            index: true,
        },

        estimateId: {
            type: Schema.Types.ObjectId,
            ref: "work-estimates",
            required: true,
            index: true,
        },

        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            required: true,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            required: true,
            index: true,
        },

        siteId: {
            type: Schema.Types.ObjectId,
            ref: "client-sites",
            default: null,
            index: true,
        },

        workerPoolId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pools",
            default: null,
            index: true,
        },

        serviceMode: {
            type: String,
            enum: ["LABOUR_ONLY", "MATERIAL_AND_LABOUR"],
            default: "LABOUR_ONLY",
        },

        categorySnapshot: {
            name: { type: String, trim: true, default: "" },
            slug: { type: String, trim: true, default: "" },
        },

        clientSnapshot: {
            name: { type: String, trim: true, default: "" },
            phone: { type: String, trim: true, default: "" },
        },

        workTypeSnapshot: {
            title: { type: String, trim: true, default: "" },
            slug: { type: String, trim: true, default: "" },
            unit: { type: String, trim: true, default: "" },
        },

        measurements: [measurementSchema],
        selectedOptions: [selectedOptionSchema],

        addressSnapshot: addressSnapshotSchema,
        slotSnapshot: {
            type: {
                date: { type: Date, default: null },
                dateLabel: { type: String, trim: true, default: "" },
                startTime: { type: String, trim: true, default: "" },
                endTime: { type: String, trim: true, default: "" },
                display: { type: String, trim: true, default: "" },
            },
            default: null,
        },

        pricingSnapshot: pricingSnapshotSchema,

        executionPlanSnapshot: { type: Schema.Types.Mixed, default: null },
        boqSnapshot: { type: Array, default: [] },
        crewPlanSnapshot: { type: Schema.Types.Mixed, default: null },
        durationSnapshot: { type: Schema.Types.Mixed, default: null },
        milestonesSnapshot: { type: Array, default: [] },
        paymentScheduleSnapshot: { type: Array, default: [] },
        surveySnapshot: {
            type: surveySnapshotSchema,
            default: () => ({}),
        },
        snapshotMeta: {
            source: { type: String, trim: true, default: "" },
            estimateId: { type: Schema.Types.ObjectId, ref: "work-estimates", default: null },
            capturedAt: { type: Date, default: null },
            version: { type: String, trim: true, default: "" },
        },

        lifecycleSnapshot: {
            type: lifecycleSnapshotSchema,
            default: () => ({}),
        },
        statusTimeline: {
            type: [statusTimelineItemSchema],
            default: [],
        },
        milestoneProgressTimeline: {
            type: [milestoneProgressTimelineItemSchema],
            default: [],
        },

        payment: {
            method: {
                type: String,
                enum: ["UPI", "CARD", "NET_BANKING", "CASH", "PAY_LATER", "MOCK"],
                default: "MOCK",
            },
            paymentStatus: {
                type: String,
                enum: ["PENDING", "TOKEN_PAID", "PAID", "FAILED", "REFUNDED"],
                default: "PENDING",
                index: true,
            },
            tokenAmount: { type: Number, default: 0 },
            paidAmount: { type: Number, default: 0 },
            paymentRef: { type: String, trim: true, default: "" },
            paidAt: { type: Date, default: null },
        },

        workItems: {
            type: [workItemSnapshotSchema],
            default: [],
        },

        tokenPayment: {
            amount: {
                type: Number,
                default: 5000,
            },
            currency: {
                type: String,
                default: "INR",
            },
            status: {
                type: String,
                enum: ["NOT_STARTED", "ORDER_CREATED", "PAID", "FAILED"],
                default: "NOT_STARTED",
            },
            razorpayOrderId: String,
            razorpayPaymentId: String,
            razorpaySignature: String,
            paidAt: Date,
        },
        remainingPayment: {
            amount: { type: Number, default: 0 },
            currency: { type: String, default: "INR" },
            status: {
                type: String,
                enum: ["NOT_STARTED", "ORDER_CREATED", "PAID", "FAILED"],
                default: "NOT_STARTED",
            },
            razorpayOrderId: String,
            razorpayPaymentId: String,
            razorpaySignature: String,
            selectedSlot: {
                dateKey: { type: String, default: "" },
                cityKey: { type: String, default: "" },
                stationKey: { type: String, default: "" },
                slotKey: { type: String, default: "START_DATE" },
                startTime: { type: String, default: "" },
                endTime: { type: String, default: "" },
                display: { type: String, default: "" },
            },
            orderCreatedAt: Date,
            paidAt: Date,
        },

        paymentStatus: {
            type: String,
            enum: ["UNPAID", "TOKEN_ORDER_CREATED", "TOKEN_PAID", "FAILED"],
            default: "UNPAID",
        },
        placedAt: Date,

        verification: {
            type: verificationSnapshotSchema,
            default: () => ({}),
        },

        materialAction: {
            type: materialActionSchema,
            default: () => ({}),
        },

        assignment: {
            status: {
                type: String,
                enum: [
                    "PENDING",
                    "ASSIGNING",
                    "ASSIGNED",
                    "ACCEPTED",
                    "RETRY_PENDING",
                    "FAILED",
                    "FAILED_NEEDS_ADMIN",
                ],
                default: "PENDING",
                index: true,
            },

            assignedSupervisorId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Staff",
                default: null,
                index: true,
            },

            assignedZoneId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "OperatingZone",
                default: null,
                index: true,
            },

            assignedAt: {
                type: Date,
                default: null,
            },

            lastAttemptAt: {
                type: Date,
                default: null,
            },

            attempts: {
                type: Number,
                default: 0,
            },

            failureReason: {
                type: String,
                trim: true,
                default: "",
            },

            assignmentSource: {
                type: String,
                enum: ["AUTO", "MANUAL", ""],
                default: "",
            },

            nextRetryAt: {
                type: Date,
                default: Date.now,
                index: true,
            },

            maxAttempts: {
                type: Number,
                default: 8,
            },
        },

        workerPlanning: {
            isGenerated: { type: Boolean, default: false },
            generatedAt: { type: Date, default: null },
            supervisorTaskId: {
                type: Schema.Types.ObjectId,
                ref: "supervisor-tasks",
                default: null,
            },
            supervisorId: {
                type: Schema.Types.ObjectId,
                ref: "vendor-users",
                default: null,
            },
            workerRequirementPlanId: {
                type: Schema.Types.ObjectId,
                ref: "worker-requirement-plans",
                default: null,
            },
        },

        executionSlot: {
            cityKey: {
                type: String,
                default: "",
            },

            dateKey: {
                type: String,
                default: "",
            },

            slotKey: {
                type: String,
                default: "",
            },

            startTime: {
                type: String,
                default: "",
            },

            endTime: {
                type: String,
                default: "",
            },

            locked: {
                type: Boolean,
                default: false,
            },

            lockedAt: {
                type: Date,
                default: null,
            },
        },

        status: {
            type: String,
            enum: [
                "DRAFT",
                "PAYMENT_PENDING",
                "PLACED",
                "SURVEY_BOOKED",
                "SURVEY_COMPLETED",
                "FINAL_BOQ_READY",
                "FINAL_BOQ_CONFIRMED",
                "EXECUTION_PAYMENT_PENDING",
                "EXECUTION_STARTED",
                "MILESTONE_IN_PROGRESS",
                "CONFIRMED",
                "PENDING",
                "ASSIGNING",
                "ASSIGNED",
                "RETRY_PENDING",
                "FAILED_NEEDS_ADMIN",
                "SUPERVISOR_PENDING",
                "SUPERVISOR_ASSIGNED",
                "SUPERVISOR_VERIFICATION_IN_PROGRESS",
                "CLIENT_ACTION_REQUIRED",
                "REVISION_REQUIRED",
                "READY_FOR_WORKER_ASSIGNMENT",
                "WORKER_ASSIGNMENT_IN_PROGRESS",
                "CLIENT_MATERIAL_ACTION_REQUIRED",
                "REMAINING_PAYMENT_PENDING",
                "SLOT_LOCKED",
                "WORKER_POOL_LIVE",
                "IN_PROGRESS",
                "COMPLETED",
                "CANCELLED",
                "ON_HOLD",
            ],
            default: "DRAFT",
            index: true,
        },

        notes: { type: String, trim: true, default: "" },
    },
    { timestamps: true }
);

workOrderSchema.index({ clientId: 1, createdAt: -1 });
workOrderSchema.index({ status: 1, createdAt: -1 });
workOrderSchema.index({ "assignment.status": 1 });
workOrderSchema.index({ "lifecycleSnapshot.currentStage": 1, createdAt: -1 });
workOrderSchema.index({ "assignment.assignedSupervisorId": 1 });
workOrderSchema.index({ "assignment.assignedZoneId": 1 });

export default mongoose.model("work-orders", workOrderSchema);