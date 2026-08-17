import mongoose from "mongoose";

const { Schema } = mongoose;

const workCategorySchema = new Schema(
    {
        name: { type: String, required: true, trim: true },
        slug: { type: String, required: true, unique: true, lowercase: true, trim: true },

        shortDescription: { type: String, trim: true, default: "" },
        description: { type: String, trim: true, default: "" },

        iconKey: { type: String, trim: true, default: "" },
        imageKey: { type: String, trim: true, default: "" },
        themeColor: { type: String, trim: true, default: "#E3324B" },

        bookingModes: {
            labourOnly: { type: Boolean, default: true },
            materialAndLabour: { type: Boolean, default: false },
        },

        image: {
            url: { type: String, trim: true, default: "" },
            path: { type: String, trim: true, default: "" },
            filename: { type: String, trim: true, default: "" },
            mimetype: { type: String, trim: true, default: "" },
            size: { type: Number, default: 0 },
        },

        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
        isFeatured: { type: Boolean, default: false },
    },
    { timestamps: true }
);

workCategorySchema.index({ isActive: 1, displayOrder: 1 });

export default mongoose.model("work-categories", workCategorySchema);