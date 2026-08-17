import {
    cert,
    getApps,
    initializeApp,
} from "firebase-admin/app";

import {
    getMessaging,
} from "firebase-admin/messaging";

function normalizePrivateKey(value = "") {
    return value.replace(/\\n/g, "\n");
}

function requireFirebaseEnvironment() {
    const required = [
        "FIREBASE_PROJECT_ID",
        "FIREBASE_CLIENT_EMAIL",
        "FIREBASE_PRIVATE_KEY",
    ];

    const missing = required.filter(
        (key) => !process.env[key]
    );

    if (missing.length) {
        throw new Error(
            `Missing Firebase environment variables: ${missing.join(
                ", "
            )}`
        );
    }
}

export function initializeFirebaseAdmin() {
    if (getApps().length) {
        return getApps()[0];
    }

    requireFirebaseEnvironment();

    return initializeApp({
        credential: cert({
            projectId:
                process.env.FIREBASE_PROJECT_ID,

            clientEmail:
                process.env.FIREBASE_CLIENT_EMAIL,

            privateKey: normalizePrivateKey(
                process.env.FIREBASE_PRIVATE_KEY
            ),
        }),
    });
}

export function getFirebaseMessaging() {
    initializeFirebaseAdmin();
    return getMessaging();
}