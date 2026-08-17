import mongoose from "mongoose";

const { Schema } = mongoose;

const workPackageSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        packageCode: {
            type: String,
            required: true,
            index: true,
        },

        title: {
            type: String,
            required: true,
            trim: true,
        },

        packageType: {
            type: String,
            required: true,
            index: true,
        },

        tradeKey: {
            type: String,
            required: true,
            index: true,
        },

        sequenceNo: {
            type: Number,
            default: 1,
            index: true,
        },

        quantity: {
            type: Number,
            default: 0,
        },

        unit: {
            type: String,
            default: "",
        },

        estimatedDays: {
            type: Number,
            default: 1,
        },

        status: {
            type: String,
            enum: [
                "PENDING",
                "READY",
                "POOL_OPEN",
                "CREW_ASSIGNED",
                "IN_PROGRESS",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "PENDING",
            index: true,
        },

        dependsOnPackageIds: [{
            type: Schema.Types.ObjectId,
            ref: "work-packages",
        }],

        metadata: {
            type: Object,
            default: {},
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

workPackageSchema.index({
    workOrderId: 1,
    tradeKey: 1,
});

const WorkPackage =
    mongoose.models["work-packages"] ||
    mongoose.model(
        "work-packages",
        workPackageSchema
    );

export default WorkPackage;