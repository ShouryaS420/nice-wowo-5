import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const { Schema } = mongoose;

const clientUserSchema = new Schema(
  {
    mobile: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    name: {
      type: String,
      trim: true,
      default: "",
    },

    gender: {
      type: String,
      enum: ["male", "female", "other", ""],
      default: "",
    },

    role: {
      type: String,
      enum: ["client"],
      default: "client",
    },

    isMobileVerified: {
      type: Boolean,
      default: false,
    },

    isProfileCompleted: {
      type: Boolean,
      default: false,
    },

    isSiteCompleted: {
      type: Boolean,
      default: false,
    },

    defaultSiteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "client-sites",
      default: null,
    },

    otp: {
      type: String,
      default: null,
    },

    otpExpiresAt: {
      type: Date,
      default: null,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

clientUserSchema.methods.getJWTToken = function () {
  const expires = process.env.JWT_EXPIRE || "7d";
  return jwt.sign(
    {
      _id: this._id,
      role: "client",
    },
    process.env.JWT_SECRET,
    { expiresIn: expires }
  );
};

export default mongoose.model("client-users", clientUserSchema);
