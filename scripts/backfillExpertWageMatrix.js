import mongoose from "mongoose";
import dotenv from "dotenv";
import PayrollConfig from "../models/PayrollConfig.js";

dotenv.config();

const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;

if (!mongoUri) {
    throw new Error("MONGO_URI or MONGODB_URI is required");
}

function positive(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : Number(fallback || 0);
}

async function run() {
    await mongoose.connect(mongoUri);

    const config = await PayrollConfig.findOne({ key: "ACTIVE" });
    if (!config) {
        console.log("No ACTIVE PayrollConfig found. It will be created automatically on first payroll request.");
        return;
    }

    const skilled = config.wageMatrix?.SKILLED || {};
    const expert = config.wageMatrix?.EXPERT || {};

    config.wageMatrix.EXPERT = {
        L1: positive(expert.L1, skilled.L1),
        L2: positive(expert.L2, skilled.L2),
        L3: positive(expert.L3, skilled.L3),
        L4: positive(expert.L4, skilled.L4),
    };

    await config.save();

    console.log("EXPERT wage matrix is ready:", config.wageMatrix.EXPERT.toObject?.() || config.wageMatrix.EXPERT);
}

run()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
