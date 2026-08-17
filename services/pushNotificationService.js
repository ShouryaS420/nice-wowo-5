import VendorDeviceToken from "../models/VendorDeviceToken.js";
import { getFirebaseAdmin } from "../config/firebaseAdmin.js";

function cleanTokens(tokens) {
    return Array.from(new Set(tokens.map((t) => String(t || "").trim()).filter(Boolean)));
}

export async function sendPushToVendor({ vendorId, title, body, data = {} }) {
    const admin = getFirebaseAdmin();

    const rows = await VendorDeviceToken.find({
        vendorId,
        enabled: true,
    }).lean();

    const tokens = cleanTokens(rows.map((r) => r.token));
    if (tokens.length === 0) {
        return { ok: false, reason: "no_tokens", successCount: 0, failureCount: 0 };
    }

    const message = {
        tokens,
        notification: { title: String(title || ""), body: String(body || "") },
        data: Object.fromEntries(
            Object.entries(data || {}).map(([k, v]) => [String(k), String(v)])
        ),
        android: { priority: "high" },
    };

    const resp = await admin.messaging().sendEachForMulticast(message);

    // Disable dead tokens (optional but recommended)
    const toDisable = [];
    resp.responses.forEach((r, idx) => {
        if (!r.success) {
            const code = r.error?.code || "";
            // common invalid token cases
            if (
                code.includes("registration-token-not-registered") ||
                code.includes("invalid-argument")
            ) {
                toDisable.push(tokens[idx]);
            }
        }
    });

    if (toDisable.length) {
        await VendorDeviceToken.updateMany(
            { vendorId, token: { $in: toDisable } },
            { $set: { enabled: false } }
        );
    }

    return {
        ok: true,
        tokensTried: tokens.length,
        successCount: resp.successCount,
        failureCount: resp.failureCount,
        disabled: toDisable.length,
        errors: resp.responses
            .map((r) => (r.success ? null : r.error?.message || "error"))
            .filter(Boolean)
            .slice(0, 10),
    };
}