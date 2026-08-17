import mongoose from "mongoose";

const { Schema } = mongoose;

const clientSiteSchema = new Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "client-users",
      required: true,
      index: true,
    },

    siteName: {
      type: String,
      trim: true,
      required: true,
    },

    location: {
      formattedAddress: { type: String, trim: true, default: "" },
      addressLine: { type: String, trim: true, default: "" },
      area: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      pincode: { type: String, trim: true, default: "" },
      landmark: { type: String, trim: true, default: "" },
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
    },

    geo: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },

    isDefault: {
      type: Boolean,
      default: true,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

clientSiteSchema.index({ geo: "2dsphere" });
clientSiteSchema.index({ clientId: 1, isDefault: 1 });

export default mongoose.model("client-sites", clientSiteSchema);
