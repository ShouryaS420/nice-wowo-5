import jwt from "jsonwebtoken";

export const staffAuth = (req, res, next) => {
    const auth = req.headers.authorization;

    console.log("[staffAuth] Authorization header =", auth ? "present" : "missing");

    if (!auth) {
        return res.status(401).json({
            success: false,
            message: "No token",
        });
    }

    try {
        const token = auth.replace("Bearer ", "").trim();
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        console.log("[staffAuth] decoded =", decoded);

        const staffId =
            decoded?._id ||
            decoded?.id ||
            decoded?.staffId ||
            decoded?.userId ||
            decoded?.vendorUserId ||
            decoded?.sub ||
            null;

        req.staff = {
            ...decoded,
            _id: staffId,
            id: staffId,
        };

        next();
    } catch (err) {
        console.log("[staffAuth] token verify error =", err.message);

        return res.status(401).json({
            success: false,
            message: "Invalid token",
        });
    }
};