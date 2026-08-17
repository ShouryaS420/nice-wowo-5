import jwt from "jsonwebtoken";
import Staff from "../models/Staff.js";
import ClientUser from "../models/ClientUser.js";
import VendorUsers from "../models/VendorUsers.js";

export async function socketAuthMiddleware(socket, next) {
    try {
        const token =
            socket.handshake.auth?.token ||
            socket.handshake.headers?.authorization?.replace("Bearer ", "");

        const userType = socket.handshake.auth?.userType;

        if (!token) {
            return next(new Error("Socket auth token missing"));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (userType === "STAFF") {
            const staff = await Staff.findById(decoded.id || decoded._id).lean();
            if (!staff) return next(new Error("Staff not found"));

            socket.user = {
                id: String(staff._id),
                type: "STAFF",
                role: staff.role,
            };

            return next();
        }

        if (userType === "CLIENT") {
            const client = await ClientUser.findById(decoded.id || decoded._id).lean();
            if (!client) return next(new Error("Client not found"));

            socket.user = {
                id: String(client._id),
                type: "CLIENT",
            };

            return next();
        }

        if (userType === "WORKER") {
            const worker = await VendorUsers.findById(decoded.id || decoded._id).lean();
            if (!worker) return next(new Error("Worker not found"));

            socket.user = {
                id: String(worker._id),
                type: "WORKER",
            };

            return next();
        }

        return next(new Error("Invalid socket user type"));
    } catch (error) {
        return next(new Error("Socket authentication failed"));
    }
}