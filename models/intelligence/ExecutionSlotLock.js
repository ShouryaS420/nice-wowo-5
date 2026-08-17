import mongoose from "mongoose";

const { Schema } = mongoose;

const executionSlotLockSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            unique: true,
            index: true,
        },

        clientId: {
            type: Schema.Types.ObjectId,
            required: true,
            index: true,
        },

        cityKey: {
            type: String,
            required: true,
            index: true,
        },

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        slotKey: {
            type: String,
            required: true,
            index: true,
        },

        startTime: String,
        endTime: String,

        totalWorkersReserved: {
            type: Number,
            default: 0,
        },

        paymentId: {
            type: String,
            default: "",
        },

        status: {
            type: String,
            enum: [
                "LOCKED",
                "RELEASED",
                "CANCELLED",
            ],
            default: "LOCKED",
            index: true,
        },

        lockedAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
    }
);

export default mongoose.models["execution-slot-locks"] ||
    mongoose.model(
        "execution-slot-locks",
        executionSlotLockSchema
    );