import mongoose from "mongoose";

const { Schema } = mongoose;

const packageTemplateSchema = new Schema(
    {
        workTypeKey: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },

        workTypeName: {
            type: String,
            required: true,
        },

        packages: [
            {
                sequenceNo: Number,

                packageType: String,

                title: String,

                tradeKey: String,

                defaultUnit: String,

                productivityPerDay: Number,
            },
        ],

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

const WorkPackageTemplate =
    mongoose.models["work-package-templates"] ||
    mongoose.model(
        "work-package-templates",
        packageTemplateSchema
    );

export default WorkPackageTemplate;