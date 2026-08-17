import mongoose from "mongoose";

const { Schema } = mongoose;

const reservedRoleSchema = new Schema(
    {
        tradeKey: { type: String, trim: true, uppercase: true, required: true },
        roleKey: { type: String, trim: true, uppercase: true, required: true },
        roleName: { type: String, trim: true, default: "" },
        reservedWorkers: { type: Number, default: 0 },
    },
    { _id: false }
);

const capacityReservationSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        dateKey: { type: String, required: true, index: true },

        cityKey: {
            type: String,
            trim: true,
            uppercase: true,
            default: "PUNE",
            index: true,
        },

        stationKey: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
            index: true,
        },

        roles: {
            type: [reservedRoleSchema],
            default: [],
        },

        totalReservedWorkers: { type: Number, default: 0 },

        paymentId: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: ["RESERVED", "CONSUMED", "RELEASED", "CANCELLED"],
            default: "RESERVED",
            index: true,
        },

        reservedAt: { type: Date, default: Date.now },
        releasedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

capacityReservationSchema.index(
    { workOrderId: 1, status: 1 },
    { unique: false }
);

const CapacityReservation =
    mongoose.models["capacity-reservations"] ||
    mongoose.model("capacity-reservations", capacityReservationSchema);

export default CapacityReservation;