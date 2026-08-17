import OperatingZone from "../models/OperatingZone.js";
import {
    calculatePolygonAreaSqKm,
    getPolygonBoundingBox,
    getBoxOverlapRatio,
    validateZonePolygonSafety,
} from "../utils/geoPolygonUtils.js";

const toNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const cleanCode = (value) => {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, "_")
        .replace(/_+/g, "_");
};

const cleanAreaTags = (value) => {
    if (!Array.isArray(value)) return [];

    return value
        .map((item) => String(item || "").trim())
        .filter(Boolean);
};

const isValidPolygonCoordinates = (coordinates) => {
    if (!Array.isArray(coordinates)) return false;
    if (!Array.isArray(coordinates[0])) return false;
    if (coordinates[0].length < 4) return false;

    return coordinates[0].every((point) => {
        return (
            Array.isArray(point) &&
            point.length >= 2 &&
            Number.isFinite(Number(point[0])) &&
            Number.isFinite(Number(point[1]))
        );
    });
};

const closePolygonIfNeeded = (coordinates) => {
    const ring = coordinates?.[0] || [];

    if (!ring.length) return coordinates;

    const first = ring[0];
    const last = ring[ring.length - 1];

    const isClosed =
        Number(first[0]) === Number(last[0]) &&
        Number(first[1]) === Number(last[1]);

    if (isClosed) return coordinates;

    return [[...ring, first]];
};

const calculateCenter = (coordinates) => {
    const ring = coordinates?.[0] || [];

    if (!ring.length) {
        return { latitude: null, longitude: null };
    }

    const total = ring.reduce(
        (acc, point) => {
            acc.lng += Number(point[0]);
            acc.lat += Number(point[1]);
            return acc;
        },
        { lat: 0, lng: 0 }
    );

    return {
        latitude: total.lat / ring.length,
        longitude: total.lng / ring.length,
    };
};

const normalizeZonePayload = (body = {}) => {
    const city = String(body.city || "Pune").trim();
    const name = String(body.name || "").trim();
    const code = cleanCode(body.code || name);
    const description = String(body.description || "").trim();
    const areaTags = cleanAreaTags(body.areaTags);

    const rawCoordinates =
        body?.polygon?.coordinates ||
        body?.coordinates ||
        [];

    const coordinates = closePolygonIfNeeded(rawCoordinates);
    const center = body.center || calculateCenter(coordinates);

    return {
        city,
        name,
        code,
        description,
        areaTags,
        polygon: {
            type: "Polygon",
            coordinates,
        },
        center: {
            latitude: toNumber(center.latitude),
            longitude: toNumber(center.longitude),
        },
        priority: Number(body.priority || 1),
        isActive:
            typeof body.isActive === "boolean"
                ? body.isActive
                : true,
    };
};

const checkZoneOverlap = async ({ coordinates, city, excludeZoneId = null }) => {
    const nextBox = getPolygonBoundingBox(coordinates);

    if (!nextBox) return null;

    const filter = {
        city,
        isActive: true,
    };

    if (excludeZoneId) {
        filter._id = { $ne: excludeZoneId };
    }

    const existingZones = await OperatingZone.find(filter).select("name code polygon");

    for (const zone of existingZones) {
        const existingBox = getPolygonBoundingBox(zone.polygon?.coordinates);
        const overlapRatio = getBoxOverlapRatio(nextBox, existingBox);

        if (overlapRatio >= 0.35) {
            return {
                zone,
                overlapRatio,
            };
        }
    }

    return null;
};

export const createOperatingZone = async (req, res) => {
    try {
        const payload = normalizeZonePayload(req.body);

        if (!payload.name || payload.name.length < 2) {
            return res.status(400).json({
                success: false,
                message: "Zone name is required.",
            });
        }

        if (!payload.code || payload.code.length < 2) {
            return res.status(400).json({
                success: false,
                message: "Zone code is required.",
            });
        }

        if (!isValidPolygonCoordinates(payload.polygon.coordinates)) {
            return res.status(400).json({
                success: false,
                message: "Valid polygon coordinates are required.",
            });
        }

        const safety = validateZonePolygonSafety(payload.polygon.coordinates);

        if (!safety.ok) {
            return res.status(400).json({
                success: false,
                message: safety.message,
                areaSqKm: safety.areaSqKm,
            });
        }

        const overlap = await checkZoneOverlap({
            coordinates: payload.polygon.coordinates,
            city: payload.city,
        });

        if (overlap) {
            return res.status(409).json({
                success: false,
                message: `This zone overlaps heavily with ${overlap.zone.name}. Please adjust the boundary.`,
                overlapWith: {
                    _id: overlap.zone._id,
                    name: overlap.zone.name,
                    code: overlap.zone.code,
                },
                overlapRatio: Number(overlap.overlapRatio.toFixed(2)),
            });
        }

        const existing = await OperatingZone.findOne({ code: payload.code });

        if (existing) {
            return res.status(409).json({
                success: false,
                message: "Zone code already exists.",
            });
        }

        const zone = await OperatingZone.create({
            ...payload,
            areaSqKm: Number(calculatePolygonAreaSqKm(payload.polygon.coordinates).toFixed(2)),
            meta: {
                createdBy: req.admin?.id || null,
                updatedBy: req.admin?.id || null,
            },
        });

        return res.status(201).json({
            success: true,
            message: "Operating zone created successfully.",
            zone,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const listOperatingZones = async (req, res) => {
    try {
        const city = String(req.query.city || "").trim();
        const includeInactive = String(req.query.includeInactive || "") === "true";

        const filter = {};

        if (city) filter.city = city;
        if (!includeInactive) filter.isActive = true;

        const zones = await OperatingZone.find(filter).sort({
            city: 1,
            priority: 1,
            name: 1,
        });

        return res.status(200).json({
            success: true,
            zones,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const getOperatingZoneById = async (req, res) => {
    try {
        const zone = await OperatingZone.findById(req.params.zoneId);

        if (!zone) {
            return res.status(404).json({
                success: false,
                message: "Operating zone not found.",
            });
        }

        return res.status(200).json({
            success: true,
            zone,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const updateOperatingZone = async (req, res) => {
    try {
        const zone = await OperatingZone.findById(req.params.zoneId);

        if (!zone) {
            return res.status(404).json({
                success: false,
                message: "Operating zone not found.",
            });
        }

        const payload = normalizeZonePayload({
            ...zone.toObject(),
            ...req.body,
        });

        if (!payload.name || payload.name.length < 2) {
            return res.status(400).json({
                success: false,
                message: "Zone name is required.",
            });
        }

        if (!isValidPolygonCoordinates(payload.polygon.coordinates)) {
            return res.status(400).json({
                success: false,
                message: "Valid polygon coordinates are required.",
            });
        }

        const safety = validateZonePolygonSafety(payload.polygon.coordinates);

        if (!safety.ok) {
            return res.status(400).json({
                success: false,
                message: safety.message,
                areaSqKm: safety.areaSqKm,
            });
        }

        const overlap = await checkZoneOverlap({
            coordinates: payload.polygon.coordinates,
            city: payload.city,
            excludeZoneId: zone._id,
        });

        if (overlap) {
            return res.status(409).json({
                success: false,
                message: `This zone overlaps heavily with ${overlap.zone.name}. Please adjust the boundary.`,
                overlapWith: {
                    _id: overlap.zone._id,
                    name: overlap.zone.name,
                    code: overlap.zone.code,
                },
                overlapRatio: Number(overlap.overlapRatio.toFixed(2)),
            });
        }

        const duplicate = await OperatingZone.findOne({
            code: payload.code,
            _id: { $ne: zone._id },
        });

        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: "Zone code already exists.",
            });
        }

        zone.city = payload.city;
        zone.name = payload.name;
        zone.code = payload.code;
        zone.description = payload.description;
        zone.areaTags = payload.areaTags;
        zone.polygon = payload.polygon;
        zone.center = payload.center;
        zone.priority = payload.priority;
        zone.isActive = payload.isActive;
        zone.meta.updatedBy = req.admin?.id || null;
        zone.areaSqKm = Number(calculatePolygonAreaSqKm(payload.polygon.coordinates).toFixed(2));

        await zone.save();

        return res.status(200).json({
            success: true,
            message: "Operating zone updated successfully.",
            zone,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const toggleOperatingZoneStatus = async (req, res) => {
    try {
        const zone = await OperatingZone.findById(req.params.zoneId);

        if (!zone) {
            return res.status(404).json({
                success: false,
                message: "Operating zone not found.",
            });
        }

        zone.isActive =
            typeof req.body.isActive === "boolean"
                ? req.body.isActive
                : !zone.isActive;

        zone.meta.updatedBy = req.admin?.id || null;

        await zone.save();

        return res.status(200).json({
            success: true,
            message: zone.isActive ? "Zone activated." : "Zone deactivated.",
            zone,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};

export const detectOperatingZone = async (req, res) => {
    try {
        const latitude = toNumber(req.body.latitude ?? req.body.lat);
        const longitude = toNumber(req.body.longitude ?? req.body.lng);
        const city = String(req.body.city || "Pune").trim();

        if (latitude === null || longitude === null) {
            return res.status(400).json({
                success: false,
                message: "Valid latitude and longitude are required.",
            });
        }

        const zone = await OperatingZone.findOne({
            city,
            isActive: true,
            polygon: {
                $geoIntersects: {
                    $geometry: {
                        type: "Point",
                        coordinates: [longitude, latitude],
                    },
                },
            },
        }).sort({ priority: 1, createdAt: 1 });

        if (!zone) {
            return res.status(200).json({
                success: true,
                matched: false,
                zone: null,
                message: "No active operating zone found for this location.",
            });
        }

        return res.status(200).json({
            success: true,
            matched: true,
            zone: {
                _id: zone._id,
                city: zone.city,
                name: zone.name,
                code: zone.code,
                areaTags: zone.areaTags,
                center: zone.center,
                areaSqKm: zone.areaSqKm,
            },
            message: "Operating zone detected successfully.",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: `Server error: ${error.message}`,
        });
    }
};