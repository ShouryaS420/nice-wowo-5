import mongoose from "mongoose";

const { Schema } = mongoose;

const geoPointSchema = new Schema(
    {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        accuracy: { type: Number, default: null },
        capturedAt: { type: Date, default: null },
    },
    { _id: false }
);

const proofPhotoSchema = new Schema(
    {
        url: { type: String, trim: true, default: "" },
        key: { type: String, trim: true, default: "" },
        type: {
            type: String,
            enum: ["SITE_PROOF", "MATERIAL_PROOF"],
            default: "SITE_PROOF",
        },
        typeLabel: { type: String, trim: true, default: "" },
        materialItemId: { type: String, trim: true, default: "" },
        location: { type: geoPointSchema, default: () => ({}) },
        capturedAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const materialCheckSchema = new Schema(
    {
        itemId: { type: String, trim: true, required: true },
        title: { type: String, trim: true, required: true },
        sub: { type: String, trim: true, default: "" },
        unit: { type: String, trim: true, default: "" },
        isCritical: { type: Boolean, default: false },

        status: {
            type: String,
            enum: ["PENDING", "AVAILABLE", "PARTIAL", "MISSING", "NOT_REQUIRED"],
            default: "PENDING",
            index: true,
        },

        requiredQty: { type: String, trim: true, default: "" },
        availableQty: { type: String, trim: true, default: "" },
        shortageQty: { type: String, trim: true, default: "" },
        remarks: { type: String, trim: true, default: "" },

        blocking: { type: Boolean, default: false },

        photos: {
            type: [proofPhotoSchema],
            default: [],
        },

        lastUpdatedAt: { type: Date, default: null },
    },
    { _id: true }
);

const workOrderVerificationTaskSchema = new Schema(
    {
        workOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        clientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "client-users",
            required: true,
            index: true,
        },

        siteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "client-sites",
            default: null,
            index: true,
        },

        assignedSupervisorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
            index: true,
        },

        assignedZoneId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "OperatingZone",
            required: true,
            index: true,
        },

        taskType: {
            type: String,
            enum: ["WORK_ORDER_VERIFICATION"],
            default: "WORK_ORDER_VERIFICATION",
            index: true,
        },

        status: {
            type: String,
            enum: [
                "ASSIGNED",
                "ACCEPTED",
                "IN_PROGRESS",
                "REACHED_SITE",
                "PROOF_SUBMITTED",
                "MATERIAL_CHECK_IN_PROGRESS",
                "MATERIAL_CHECK_SUBMITTED",
                "SUMMARY_READY",
                "VERIFICATION_SUBMITTED",
                "COMPLETED",
                "CANCELLED",
                "REVISION_REQUIRED",
            ],
            default: "ASSIGNED",
            index: true,
        },

        activeStep: {
            type: String,
            enum: ["details", "route", "proof", "material", "summary", "submitted"],
            default: "details",
        },

        priority: {
            type: String,
            enum: ["LOW", "NORMAL", "HIGH", "URGENT"],
            default: "NORMAL",
            index: true,
        },

        instructions: {
            type: [String],
            default: [
                "Review the work order details before visiting the site.",
                "Reach the client site and verify GPS location.",
                "Capture clear site proof photos.",
                "Check material readiness and site access conditions.",
                "Submit feasibility and worker planning inputs.",
            ],
        },

        siteSnapshot: {
            siteName: { type: String, trim: true, default: "" },
            title: { type: String, trim: true, default: "" },
            address: { type: String, trim: true, default: "" },
            area: { type: String, trim: true, default: "" },
            city: { type: String, trim: true, default: "Pune" },
            state: { type: String, trim: true, default: "Maharashtra" },
            pincode: { type: String, trim: true, default: "" },
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
        },

        clientSnapshot: {
            name: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            phone: { type: String, trim: true, default: "" },
        },

        workOrderSnapshot: {
            orderNumber: { type: String, trim: true, default: "" },
            workOrderIdText: { type: String, trim: true, default: "" },
            title: { type: String, trim: true, default: "" },
            categoryName: { type: String, trim: true, default: "" },
            categoryKey: { type: String, trim: true, default: "" },
            workTypeKey: { type: String, trim: true, default: "" },
            serviceSummary: { type: String, trim: true, default: "" },
            tokenAmount: { type: Number, default: 0 },
            totalAmount: { type: Number, default: 0 },
            status: { type: String, trim: true, default: "" },

            workItems: {
                type: [
                    {
                        title: { type: String, trim: true, default: "" },
                        quantity: { type: String, trim: true, default: "" },
                        unit: { type: String, trim: true, default: "" },
                        notes: { type: String, trim: true, default: "" },
                    },
                ],
                default: [],
            },
        },

        routeVerification: {
            reachedMarked: { type: Boolean, default: false },
            reachedRadiusMeters: { type: Number, default: 150 },
            distanceMetersAtReach: { type: Number, default: null },
            supervisorLocationAtReach: { type: geoPointSchema, default: () => ({}) },
            siteLocation: { type: geoPointSchema, default: () => ({}) },
            locationCheckedAt: { type: Date, default: null },
            reachedAt: { type: Date, default: null },
        },

        siteProof: {
            photos: {
                type: [proofPhotoSchema],
                default: [],
            },
            submittedAt: { type: Date, default: null },
        },

        materialReadiness: {
            checks: {
                type: [materialCheckSchema],
                default: [],
            },

            summary: {
                total: { type: Number, default: 0 },
                checked: { type: Number, default: 0 },
                available: { type: Number, default: 0 },
                partial: { type: Number, default: 0 },
                missing: { type: Number, default: 0 },
                notRequired: { type: Number, default: 0 },
                pending: { type: Number, default: 0 },
                criticalMissing: { type: Number, default: 0 },
                hasIssue: { type: Boolean, default: false },
                isBlocking: { type: Boolean, default: false },
                isComplete: { type: Boolean, default: false },
            },

            submittedAt: { type: Date, default: null },
        },

        verificationResult: {
            feasibilityStatus: {
                type: String,
                enum: ["PENDING", "FEASIBLE", "NOT_FEASIBLE", "CLIENT_ACTION_REQUIRED"],
                default: "PENDING",
                index: true,
            },

            supervisorRemarks: {
                type: String,
                trim: true,
                default: "",
            },

            clientActionRequired: {
                type: Boolean,
                default: false,
            },

            actionRequiredReason: {
                type: String,
                trim: true,
                default: "",
            },

            submittedAt: {
                type: Date,
                default: null,
            },
        },

        workerPlanning: {
            planningRequired: { type: Boolean, default: false },
            notes: { type: String, trim: true, default: "" },
            estimatedWorkers: {
                type: [
                    {
                        trade: { type: String, trim: true, default: "" },
                        count: { type: Number, default: 0 },
                        notes: { type: String, trim: true, default: "" },
                    },
                ],
                default: [],
            },
        },

        assignmentMeta: {
            assignmentSource: {
                type: String,
                enum: ["AUTO", "MANUAL"],
                default: "AUTO",
            },

            assignmentScore: {
                type: Number,
                default: 0,
            },

            assignmentReason: {
                type: String,
                trim: true,
                default: "",
            },

            assignmentAttempt: {
                type: Number,
                default: 1,
            },
        },

        timing: {
            assignedAt: { type: Date, default: Date.now },
            acceptedAt: { type: Date, default: null },
            startedAt: { type: Date, default: null },
            reachedSiteAt: { type: Date, default: null },
            proofSubmittedAt: { type: Date, default: null },
            materialSubmittedAt: { type: Date, default: null },
            verificationSubmittedAt: { type: Date, default: null },
            completedAt: { type: Date, default: null },
            cancelledAt: { type: Date, default: null },
            dueAt: { type: Date, default: null },
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

workOrderVerificationTaskSchema.index(
    { workOrderId: 1, taskType: 1 },
    { unique: true }
);

workOrderVerificationTaskSchema.index({
    assignedSupervisorId: 1,
    status: 1,
    isActive: 1,
});

workOrderVerificationTaskSchema.index({
    assignedZoneId: 1,
    status: 1,
    isActive: 1,
});

workOrderVerificationTaskSchema.index({
    "verificationResult.feasibilityStatus": 1,
    status: 1,
});

export default mongoose.model(
    "WorkOrderVerificationTask",
    workOrderVerificationTaskSchema
);