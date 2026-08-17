import jwt from "jsonwebtoken";
import ClientUser from "../models/ClientUser.js";

export const isClientAuthenticated = async (req, res, next) => {
  try {
    const auth = req.headers.authorization || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    const token = bearer || req.headers["x-auth-token"] || req.cookies?.clientToken || req.cookies?.token;

    if (!token) {
      return res.status(401).json({ success: false, message: "No token. Please login again." });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (!decoded?._id) {
      return res.status(401).json({ success: false, message: "Invalid token payload." });
    }

    const client = await ClientUser.findById(decoded._id);

    if (!client) {
      return res.status(401).json({ success: false, message: "Client user not found." });
    }

    req.client = client;
    req.user = client;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: "Unauthorized", error: error.message });
  }
};
