import mongoose from "mongoose";

const { Schema } = mongoose;

const staffZoneAssignmentSchema = new Schema(
    {
        staffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
            index: true,
        },

        zoneId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "operating-zones",
            required: true,
            index: true,
        },

        city: {
            type: String,
            trim: true,
            default: "Pune",
            index: true,
        },

        assignmentType: {
            type: String,
            enum: ["PRIMARY", "SECONDARY"],
            default: "PRIMARY",
            index: true,
        },

        priorityRank: {
            type: Number,
            default: 1,
            min: 1,
            index: true,
        },

        fallbackAllowed: {
            type: Boolean,
            default: true,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },

        notes: {
            type: String,
            trim: true,
            default: "",
        },
    },
    { timestamps: true }
);

staffZoneAssignmentSchema.index(
    { staffId: 1, zoneId: 1 },
    { unique: true }
);

staffZoneAssignmentSchema.index({
    zoneId: 1,
    isActive: 1,
    assignmentType: 1,
    priorityRank: 1,
});

export default mongoose.model("staff-zone-assignments", staffZoneAssignmentSchema);