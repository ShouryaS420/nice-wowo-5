import {
    generateWorkerScanToken,
    getScanStageConfig,
    getWorkerScanHistory,
    verifyWorkerScanToken,
} from "../../services/operations/workerScan.service.js";

function getWorkerId(req) {
    return req.vendor?._id || req.user?._id || null;
}

function getStaffId(req) {
    return req.staff?._id || req.staff?.id || req.user?._id || null;
}

function getStaffRole(req) {
    return (
        req.staff?.role ||
        req.staff?.staffRole ||
        req.staff?.type ||
        req.body?.scannerRole ||
        req.body?.scannerClientContext?.role ||
        ""
    );
}

function getStaffName(req) {
    return (
        req.staff?.name ||
        req.staff?.fullName ||
        req.staff?.displayName ||
        req.body?.scannerName ||
        req.body?.scannerClientContext?.name ||
        req.body?.scannerClientContext?.roleLabel ||
        ""
    );
}

function extractQrToken(body = {}) {
    const direct = body.token || body.qrToken;
    if (direct) return direct;

    const payload = body.qrPayload || body.scannedPayload || body.value || "";
    if (!payload) return "";

    try {
        const parsed = JSON.parse(String(payload));
        return parsed?.token || parsed?.qrToken || String(payload);
    } catch (_error) {
        return String(payload);
    }
}

export const getWorkerScanStages = async (_req, res) => {
    return res.json({
        success: true,
        data: getScanStageConfig(),
    });
};

export const generateMyWorkerScanToken = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { workerJobId } = req.params;

        if (!workerId) {
            return res.status(401).json({ success: false, message: "Worker authentication required" });
        }

        const result = await generateWorkerScanToken({
            workerJobId,
            workerId,
            stage: req.body?.stage || req.query?.stage || "STATION_VERIFY",
            workerLocation: {
                lat: req.body?.lat ?? req.body?.latitude,
                lng: req.body?.lng ?? req.body?.longitude,
                accuracyM: req.body?.accuracyM ?? req.body?.accuracy,
                capturedAt: req.body?.capturedAt,
            },
            deviceId: req.body?.deviceId || req.headers["x-device-id"] || "",
        });

        return res.json({
            success: true,
            message: "Secure worker scan token generated.",
            data: result,
        });
    } catch (error) {
        console.error("[WORKER_SCAN][GENERATE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to generate scan token",
            details: error.details || undefined,
        });
    }
};

export const verifyWorkerScan = async (req, res) => {
    try {
        const staffId = getStaffId(req);

        if (!staffId) {
            return res.status(401).json({ success: false, message: "Staff authentication required" });
        }

        const result = await verifyWorkerScanToken({
            token: extractQrToken(req.body),
            stage: req.body?.stage,
            scanner: {
                staffId,
                role: getStaffRole(req),
                name: getStaffName(req),
            },
            scannerLocation: {
                lat: req.body?.scannerLocation?.lat ?? req.body?.scannerLocation?.latitude ?? req.body?.scannerLat ?? req.body?.lat ?? req.body?.latitude,
                lng: req.body?.scannerLocation?.lng ?? req.body?.scannerLocation?.longitude ?? req.body?.scannerLng ?? req.body?.lng ?? req.body?.longitude,
                accuracyM: req.body?.scannerLocation?.accuracyM ?? req.body?.scannerLocation?.accuracy ?? req.body?.accuracyM ?? req.body?.scannerAccuracyM ?? req.body?.accuracy,
                capturedAt: req.body?.scannerLocation?.capturedAt ?? req.body?.capturedAt,
            },
        });

        return res.json({
            success: true,
            message: "Worker scan verified successfully.",
            data: result,
        });
    } catch (error) {
        console.error("[WORKER_SCAN][VERIFY]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to verify worker scan",
            details: error.details || undefined,
        });
    }
};

export const getMyWorkerScanHistory = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { workerJobId } = req.params;

        if (!workerId) {
            return res.status(401).json({ success: false, message: "Worker authentication required" });
        }

        const data = await getWorkerScanHistory({ workerJobId, workerId });

        return res.json({
            success: true,
            count: data.length,
            data,
        });
    } catch (error) {
        console.error("[WORKER_SCAN][HISTORY]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load worker scan history",
            details: error.details || undefined,
        });
    }
};
