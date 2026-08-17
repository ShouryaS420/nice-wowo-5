import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Staff from "../models/Staff.js";
import StaffOtp from "../models/StaffOtp.js";

const OTP_TTL_MIN = 5;

function normalizeMobile(mobile) {
    return String(mobile || "").replace(/[^\d]/g, "").slice(-10);
}

function createStaffPayload(staff) {
    return {
        id: staff._id,
        name: staff.name,
        mobile: staff.mobile,
        role: staff.role,
        assignedSites: staff.assignedSites || [],
        isActive: staff.isActive,
    };
}

export const requestOtp = async (req, res) => {
    try {
        const mobile = normalizeMobile(req.body?.mobile);

        if (mobile.length !== 10) {
            return res.status(400).json({
                success: false,
                message: "Valid 10-digit mobile number is required",
            });
        }

        const staff = await Staff.findOne({
            mobile,
            isActive: true,
        });

        if (!staff) {
            return res.status(403).json({
                success: false,
                message: "This mobile number is not registered for staff login",
            });
        }

        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const otpHash = await bcrypt.hash(otp, 10);

        await StaffOtp.updateMany(
            {
                mobile,
                consumedAt: null,
            },
            {
                $set: {
                    consumedAt: new Date(),
                },
            }
        );

        await StaffOtp.create({
            mobile,
            otpHash,
            expiresAt: new Date(Date.now() + OTP_TTL_MIN * 60 * 1000),
        });

        console.log("STAFF OTP:", mobile, otp);

        const response = {
            success: true,
            otp: otp, // Include OTP in response for non-production environments
            message: "OTP sent successfully",
        };

        if (process.env.NODE_ENV !== "production") {
            response.devOtp = otp;
        }

        return res.json(response);
    } catch (err) {
        console.log('err:', err);

        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
};

export const verifyOtp = async (req, res) => {
    try {
        const mobile = normalizeMobile(req.body?.mobile);
        const otp = String(req.body?.otp || "").replace(/[^\d]/g, "");

        if (mobile.length !== 10) {
            return res.status(400).json({
                success: false,
                message: "Valid 10-digit mobile number is required",
            });
        }

        if (otp.length !== 6) {
            return res.status(400).json({
                success: false,
                message: "Valid 6-digit OTP is required",
            });
        }

        const record = await StaffOtp.findOne({
            mobile,
            consumedAt: null,
            expiresAt: { $gt: new Date() },
        }).sort({ createdAt: -1 });

        if (!record) {
            return res.status(401).json({
                success: false,
                message: "OTP expired. Please request a new OTP.",
            });
        }

        const isValid = await bcrypt.compare(otp, record.otpHash);

        if (!isValid) {
            return res.status(401).json({
                success: false,
                message: "Invalid OTP",
            });
        }

        const staff = await Staff.findOne({
            mobile,
            isActive: true,
        });

        if (!staff) {
            return res.status(403).json({
                success: false,
                message: "Staff account is inactive or not found",
            });
        }

        record.consumedAt = new Date();
        await record.save();

        const token = jwt.sign(
            {
                staffId: staff._id,
                role: staff.role,
            },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        return res.json({
            success: true,
            token,
            staff: createStaffPayload(staff),
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
};