import admin from "firebase-admin";

let _inited = false;

export function getFirebaseAdmin() {
    if (_inited) return admin;

    const raw = process.env.FIREBASE_SERVICE_ACCOUNT; // string JSON
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT env missing");

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(raw);
    } catch (e) {
        throw new Error("FIREBASE_SERVICE_ACCOUNT must be valid JSON string");
    }

    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
    });

    _inited = true;
    return admin;
}