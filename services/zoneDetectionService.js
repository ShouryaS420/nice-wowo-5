import OperatingZone from "../models/OperatingZone.js";

const toNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

export const detectZoneByLocation = async ({ latitude, longitude, city = "Pune" }) => {
    const lat = toNumber(latitude);
    const lng = toNumber(longitude);

    if (lat === null || lng === null) {
        return {
            success: false,
            message: "Valid latitude and longitude are required for zone detection.",
            zone: null,
        };
    }

    const zone = await OperatingZone.findOne({
        city,
        isActive: true,
        polygon: {
            $geoIntersects: {
                $geometry: {
                    type: "Point",
                    coordinates: [lng, lat],
                },
            },
        },
    }).sort({ priority: 1, createdAt: 1 });

    if (!zone) {
        return {
            success: false,
            message: "No active operating zone matched this location.",
            zone: null,
        };
    }

    return {
        success: true,
        message: "Operating zone detected successfully.",
        zone,
    };
};