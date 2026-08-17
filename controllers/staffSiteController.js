import Staff from "../models/Staff.js";
import Project from "../models/Project.js";

export const nearestAssignedSites = async (req, res) => {
    try {
        const { lat, lng } = req.query;

        const staff = await Staff.findById(req.staff.staffId);

        const sites = await Project.aggregate([
            {
                $geoNear: {
                    near: {
                        type: "Point",
                        coordinates: [Number(lng), Number(lat)],
                    },
                    distanceField: "distanceM",
                    spherical: true,
                },
            },
            {
                $match: {
                    _id: { $in: staff.assignedSites },
                },
            },
            {
                $limit: 5,
            },
        ]);

        res.json(sites);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const nearestSites = async (req, res) => {
    try {
        const { lat, lng } = req.query;

        if (!lat || !lng) {
            return res.status(400).json({ message: "lat and lng are required" });
        }

        const sites = await Project.aggregate([
            {
                $geoNear: {
                    near: {
                        type: "Point",
                        coordinates: [Number(lng), Number(lat)],
                    },
                    distanceField: "distanceM",
                    spherical: true,
                },
            },
            {
                $match: {
                    isActive: true,
                },
            },
            {
                $limit: 5,
            },
        ]);

        res.json(sites);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};
