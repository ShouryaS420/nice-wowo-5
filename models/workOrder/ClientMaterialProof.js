import mongoose from "mongoose";

const { Schema } = mongoose;

const proofPhotoSchema = new Schema(
    {
        url: { type: String, trim: true, default: "" },
        path: { type: String, trim: true, default: "" },
        filename: { type: String, trim: true, default: "" },
        mimetype: { type: String, trim: true, default: "" },
        size: { type: Number, default: 0 },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: false }
);

const clientMaterialProofSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        clientId: {
            type: Schema.Types.ObjectId,
            ref: "client-users",
            required: true,
            index: true,
        },

        materialVerificationId: {
            type: Schema.Types.ObjectId,
            ref: "material-verifications",
            default: null,
        },

        items: {
            type: Array,
            default: [],
        },

        photos: {
            type: [proofPhotoSchema],
            default: [],
        },

        note: {
            type: String,
            trim: true,
            default: "",
        },

        status: {
            type: String,
            enum: ["SUBMITTED", "ACCEPTED"],
            default: "SUBMITTED",
            index: true,
        },

        submittedAt: {
            type: Date,
            default: Date.now,
        },
    },
    { timestamps: true }
);

clientMaterialProofSchema.index({ workOrderId: 1, clientId: 1 });

export default mongoose.model("client-material-proofs", clientMaterialProofSchema);