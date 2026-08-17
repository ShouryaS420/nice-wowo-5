// backend/services/firebaseAdmin.js
import admin from "firebase-admin";

let _app = null;

export function getFirebaseAdmin() {
    if (_app) return admin;

    const b64 = process.env.FIREBASE_ADMIN_SA_B64;
    if (!b64) {
        console.warn("[FCM] FIREBASE_ADMIN_SA_B64 missing. Push will be disabled.");
        return null;
    }

    try {
        const jsonStr = Buffer.from(b64, "base64").toString("utf8");
        const serviceAccount = JSON.parse(jsonStr);

        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
        });

        _app = admin.app();
        console.log("[FCM] Firebase Admin initialized");
        return admin;
    } catch (e) {
        console.error("[FCM] Firebase Admin init failed:", e?.message || e);
        return null;
    }
}