import mongoose from "mongoose";

const { Schema } = mongoose;

const workerRoleSchema = new Schema(
    {
        trade: { type: String, required: true, trim: true },
        skillLevel: {
            type: String,
            enum: ["SKILLED", "SEMI_SKILLED", "HELPER", "SUPERVISOR"],
            default: "SKILLED",
        },
        defaultWorkers: { type: Number, default: 1 },
        defaultDays: { type: Number, default: 1 },
        notes: { type: String, trim: true, default: "" },
        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
    },
    { _id: false }
);

const workerRoleTemplateSchema = new Schema(
    {
        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            required: true,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            default: null,
            index: true,
        },

        title: { type: String, trim: true, default: "Worker Requirement Template" },
        roles: [workerRoleSchema],

        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

workerRoleTemplateSchema.index({
    categoryId: 1,
    workTypeId: 1,
    isActive: 1,
});

export default mongoose.model("worker-role-templates", workerRoleTemplateSchema);