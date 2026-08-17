import mongoose from "mongoose";

const { Schema } = mongoose;

const workerAvailabilitySchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            unique: true,
            index: true,
        },

        currentStatus: {
            type: String,
            enum: [
                "AVAILABLE",
                "BOOKED",
                "ON_SITE",
                "ON_LEAVE",
                "BLOCKED",
                "INACTIVE",
            ],
            default: "AVAILABLE",
            index: true,
        },

        availableFrom: { type: Date, default: null },
        availableTill: { type: Date, default: null },

        currentWorkOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            default: null,
            index: true,
        },

        currentExecutionJobId: {
            type: Schema.Types.ObjectId,
            ref: "execution-jobs",
            default: null,
            index: true,
        },

        currentAttendanceLocationId: {
            type: Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            default: null,
            index: true,
        },

        currentWorkerTaskId: {
            type: Schema.Types.ObjectId,
            ref: "worker-tasks",
            default: null,
            index: true,
        },

        dailyCapacityHours: { type: Number, default: 8 },
        weeklyCapacityDays: { type: Number, default: 6 },

        maxActiveAssignments: { type: Number, default: 1 },
        activeAssignmentCount: { type: Number, default: 0 },

        lastStatusChangedAt: { type: Date, default: Date.now },
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerAvailabilitySchema.index({
    currentStatus: 1,
    isActive: 1,
    activeAssignmentCount: 1,
});

export default mongoose.model(
    "worker-availability",
    workerAvailabilitySchema
);