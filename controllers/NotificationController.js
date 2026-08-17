// backend/controllers/NotificationController.js
import VendorDeviceToken from "../models/VendorDeviceToken.js";
import { sendPushToVendor } from "../services/pushNotificationService.js";

function normPlatform(p) {
    const x = String(p || "").toLowerCase();
    if (x === "android" || x === "ios" || x === "web") return x;
    return "unknown";
}

export const registerDeviceToken = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        if (!vendorId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const { token, platform, appVersion, meta } = req.body || {};
        const cleanToken = String(token || "").trim();
        if (!cleanToken) {
            return res.status(400).json({ success: false, message: "token is required" });
        }

        const tokenType = String(meta?.deviceTokenType || meta?.tokenType || "fcm").toLowerCase();

        await VendorDeviceToken.findOneAndUpdate(
            { vendorId, token: cleanToken },
            {
                $set: {
                    platform: normPlatform(platform),
                    appVersion: String(appVersion || ""),
                    tokenType,
                    enabled: true,
                    lastSeenAt: new Date(),
                    meta: meta || {},
                },
            },
            { upsert: true, new: true }
        );

        return res.json({ success: true, message: "Device token registered" });
    } catch (e) {
        console.error("[PUSH] registerDeviceToken failed:", e);
        return res.status(500).json({ success: false, message: "Failed to register device token" });
    }
};

// Optional: use this to verify sending works
export const sendTestNotificationToMe = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        if (!vendorId) return res.status(401).json({ success: false, message: "Unauthorized" });

        const out = await sendPushToVendor({
            vendorId,
            title: "Test Notification",
            body: "FCM is working ✅",
            data: { type: "TEST" },
        });

        return res.json({ success: true, result: out });
    } catch (e) {
        console.error("[PUSH] sendTestNotificationToMe failed:", e);
        return res.status(500).json({ success: false, message: "Failed to send test notification" });
    }
};