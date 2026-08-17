import mongoose from "mongoose";

const { Schema } = mongoose;

const workerTaskSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
            required: true,
            index: true,
        },

        workerPlanId: {
            type: Schema.Types.ObjectId,
            ref: "worker-requirement-plans",
            required: true,
            index: true,
        },

        roleId: {
            type: Schema.Types.ObjectId,
            required: true,
            index: true,
        },

        trade: { type: String, required: true, trim: true },

        skillLevel: {
            type: String,
            enum: ["SKILLED", "SEMI_SKILLED", "HELPER", "SUPERVISOR"],
            default: "SKILLED",
        },

        workersRequired: { type: Number, required: true, min: 1 },
        workersAllocated: { type: Number, default: 0 },

        expectedDays: { type: Number, default: 1, min: 1 },
        notes: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: [
                "OPEN",
                "PARTIALLY_ALLOCATED",
                "ALLOCATED",
                "IN_PROGRESS",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "OPEN",
            index: true,
        },

        assignedWorkers: [
            { 
                workerId: {
                    type: Schema.Types.ObjectId,
                    ref: "vendor-users",
                    required: true,
                },
                assignedAt: { type: Date, default: Date.now },
                status: {
                    type: String,
                    enum: ["ASSIGNED", "ACCEPTED", "REJECTED", "COMPLETED"],
                    default: "ASSIGNED",
                },
            },
        ],
    },
    { timestamps: true }
);

workerTaskSchema.index({
    workOrderId: 1,
    supervisorTaskId: 1,
    trade: 1,
});

export default mongoose.model("worker-tasks", workerTaskSchema);