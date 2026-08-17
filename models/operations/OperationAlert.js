import mongoose from "mongoose";

const { Schema } = mongoose;

const recipientSchema = new Schema(
    {
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        vendorUserId: { type: Schema.Types.ObjectId, ref: "vendor-users", default: null },
        role: { type: String, trim: true, default: "" },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        channel: { type: String, trim: true, default: "APP" },
    },
    { _id: false }
);

const operationAlertSchema = new Schema(
    {
        dedupeKey: { type: String, required: true, unique: true, index: true },

        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        executionPlanId: { type: Schema.Types.ObjectId, ref: "operation-execution-plans", default: null, index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        readinessTaskId: { type: Schema.Types.ObjectId, ref: "labour-readiness-tasks", default: null, index: true },
        transportTripId: { type: Schema.Types.ObjectId, ref: "transport-trips", default: null, index: true },
        supervisorDailyReportId: { type: Schema.Types.ObjectId, ref: "supervisor-daily-reports", default: null, index: true },

        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationName: { type: String, trim: true, default: "" },

        category: {
            type: String,
            enum: [
                "SITE_READINESS_DELAY",
                "LABOUR_SCAN_DELAY",
                "WALKING_DISPATCH_DELAY",
                "TRANSPORT_BOARDING_DELAY",
                "TRANSPORT_START_DELAY",
                "TRANSPORT_DROP_DELAY",
                "SUPERVISOR_SITE_SCAN_DELAY",
                "WORKER_CHECKIN_DELAY",
                "WORKER_CHECKOUT_DELAY",
                "EVENING_REPORT_DELAY",
                "ATTENTION_REQUIRED",
            ],
            required: true,
            index: true,
        },

        severity: {
            type: String,
            enum: ["INFO", "WARNING", "CRITICAL"],
            default: "WARNING",
            index: true,
        },

        title: { type: String, trim: true, required: true },
        message: { type: String, trim: true, default: "" },
        expectedAt: { type: Date, default: null, index: true },
        detectedAt: { type: Date, default: Date.now, index: true },
        resolvedAt: { type: Date, default: null, index: true },
        resolvedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        resolveNote: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: ["OPEN", "ACKNOWLEDGED", "RESOLVED", "CANCELLED"],
            default: "OPEN",
            index: true,
        },

        recipients: { type: [recipientSchema], default: [] },
        meta: {
            source: { type: String, trim: true, default: "OPS11_DELAY_ALERT_CRON" },
            lastEvaluatedAt: { type: Date, default: null },
            payload: { type: Schema.Types.Mixed, default: {} },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

operationAlertSchema.index({ status: 1, category: 1, severity: 1, detectedAt: -1 });
operationAlertSchema.index({ workOrderId: 1, status: 1, category: 1 });
operationAlertSchema.index({ stationId: 1, status: 1 });

const OperationAlert =
    mongoose.models["operation-alerts"] ||
    mongoose.model("operation-alerts", operationAlertSchema);

export default OperationAlert;
