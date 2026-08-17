import mongoose from "mongoose";

const { Schema } = mongoose;

const tradeDemandSchema = new Schema(
    {
        tradeKey: { type: String, required: true, index: true },
        requiredWorkers: { type: Number, default: 0 },
        availableWorkers: { type: Number, default: 0 },
        shortageWorkers: { type: Number, default: 0 },
        demandPressure: {
            type: String,
            enum: ["LOW", "NORMAL", "HIGH", "CRITICAL"],
            default: "NORMAL",
        },
    },
    { _id: false }
);

const demandForecastSnapshotSchema = new Schema(
    {
        cityKey: { type: String, required: true, index: true },
        windowDays: { type: Number, required: true, index: true },

        dateFrom: { type: String, required: true },
        dateTo: { type: String, required: true },

        tradeDemands: { type: [tradeDemandSchema], default: [] },

        totalRequiredWorkers: { type: Number, default: 0 },
        totalAvailableWorkers: { type: Number, default: 0 },
        totalShortageWorkers: { type: Number, default: 0 },

        forecastStatus: {
            type: String,
            enum: ["HEALTHY", "WATCH", "RISK", "CRITICAL"],
            default: "HEALTHY",
            index: true,
        },

        generatedAt: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

demandForecastSnapshotSchema.index(
    { cityKey: 1, windowDays: 1, dateFrom: 1 },
    { unique: true }
);

const DemandForecastSnapshot =
    mongoose.models["demand-forecast-snapshots"] ||
    mongoose.model("demand-forecast-snapshots", demandForecastSnapshotSchema);

export default DemandForecastSnapshot;