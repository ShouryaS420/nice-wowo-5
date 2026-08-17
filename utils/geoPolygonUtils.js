const EARTH_RADIUS_KM = 6371;

const toRad = (degree) => (Number(degree) * Math.PI) / 180;

export const getPolygonRing = (coordinates = []) => {
    const ring = coordinates?.[0] || [];

    if (!Array.isArray(ring)) return [];

    return ring
        .map((point) => [Number(point[0]), Number(point[1])])
        .filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat));
};

export const calculatePolygonAreaSqKm = (coordinates = []) => {
    const ring = getPolygonRing(coordinates);

    if (ring.length < 4) return 0;

    let area = 0;

    for (let i = 0; i < ring.length - 1; i += 1) {
        const [lng1, lat1] = ring[i];
        const [lng2, lat2] = ring[i + 1];

        area += toRad(lng2 - lng1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
    }

    return Math.abs((area * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
};

export const getPolygonBoundingBox = (coordinates = []) => {
    const ring = getPolygonRing(coordinates);

    if (!ring.length) return null;

    const lngs = ring.map(([lng]) => lng);
    const lats = ring.map(([, lat]) => lat);

    return {
        minLng: Math.min(...lngs),
        maxLng: Math.max(...lngs),
        minLat: Math.min(...lats),
        maxLat: Math.max(...lats),
    };
};

export const boxesOverlap = (a, b) => {
    if (!a || !b) return false;

    return !(
        a.maxLng < b.minLng ||
        a.minLng > b.maxLng ||
        a.maxLat < b.minLat ||
        a.minLat > b.maxLat
    );
};

export const getBoxOverlapRatio = (a, b) => {
    if (!boxesOverlap(a, b)) return 0;

    const overlapLng = Math.max(0, Math.min(a.maxLng, b.maxLng) - Math.max(a.minLng, b.minLng));
    const overlapLat = Math.max(0, Math.min(a.maxLat, b.maxLat) - Math.max(a.minLat, b.minLat));

    const overlapArea = overlapLng * overlapLat;
    const aArea = Math.max((a.maxLng - a.minLng) * (a.maxLat - a.minLat), 0.000001);

    return overlapArea / aArea;
};

export const validateZonePolygonSafety = (coordinates = {}) => {
    const ring = getPolygonRing(coordinates);

    if (ring.length < 4) {
        return {
            ok: false,
            message: "Polygon must have at least 3 points and a closing point.",
        };
    }

    const areaSqKm = calculatePolygonAreaSqKm(coordinates);

    if (areaSqKm < 0.25) {
        return {
            ok: false,
            message: "Zone polygon is too small. Minimum allowed area is 0.25 sq.km.",
            areaSqKm,
        };
    }

    if (areaSqKm > 350) {
        return {
            ok: false,
            message: "Zone polygon is too large. Maximum allowed area is 350 sq.km.",
            areaSqKm,
        };
    }

    return {
        ok: true,
        areaSqKm,
    };
};