import "dotenv/config";
import mongoose from "mongoose";
import VendorUsers from "../models/VendorUsers.js";
import PayrollConfig from "../models/PayrollConfig.js";

async function run() {
    const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGO_URI or MONGODB_URI is required");
    await mongoose.connect(uri);

    const workerResult = await VendorUsers.updateMany(
        { "payroll.shiftType": { $in: [null, "", "SHIFT_10_18"] } },
        {
            $set: {
                "payroll.shiftType": "SHIFT_09_18",
                "attendancePolicy.policyVersion": "ATTENDANCE_POLICY_V1",
                "attendancePolicy.graceInEarlyMins": 60,
                "attendancePolicy.graceInLateMins": 15,
                "attendancePolicy.earlyCheckoutGraceMins": 10,
                "attendancePolicy.graceOutLateMins": 150,
                "attendancePolicy.allowEmergencyCheckout": false,
                "attendancePolicy.deductionMode": "PROPORTIONAL_MINUTES",
                "attendancePolicy.overtimeMode": "APPROVAL_REQUIRED",
            },
        }
    );

    const config = await PayrollConfig.findOneAndUpdate(
        { key: "ACTIVE" },
        {
            $set: {
                policyVersion: "ATTENDANCE_POLICY_V1",
                calculationVersion: "WORKDAY_CALCULATION_V1",
                "attendancePolicy.graceInEarlyMins": 60,
                "attendancePolicy.graceInLateMins": 15,
                "attendancePolicy.earlyCheckoutGraceMins": 10,
                "attendancePolicy.checkoutWindowMins": 150,
                "attendancePolicy.deductionMode": "PROPORTIONAL_MINUTES",
                "attendancePolicy.overtimeMode": "APPROVAL_REQUIRED",
                "attendancePolicy.requireAssignment": true,
                "attendancePolicy.allowEmergencyCheckout": false,
                "shifts.C.code": "C",
                "shifts.C.shiftType": "SHIFT_09_18",
                "shifts.C.startHHMM": "09:00",
                "shifts.C.endHHMM": "18:00",
                "shifts.C.lunchStartHHMM": "13:00",
                "shifts.C.lunchEndHHMM": "14:00",
                "shifts.C.multiplier": 1,
                "shifts.C.minFullDayMins": 480,
                "shifts.C.minHalfDayMins": 240,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    console.log({ workersMatched: workerResult.matchedCount, workersModified: workerResult.modifiedCount, payrollConfigId: config?._id });
    await mongoose.disconnect();
}

run().catch(async (error) => {
    console.error(error);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
