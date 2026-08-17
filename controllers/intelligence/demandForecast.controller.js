import DemandForecastSnapshot from "../../models/intelligence/DemandForecastSnapshot.js";
import {
    generateDefaultDemandForecasts,
    generateDemandForecast,
} from "../../services/intelligence/demandForecastEngine.service.js";

export async function generateDemandForecastController(req, res) {
    try {
        const { cityKey = "PUNE", windowDays = 7 } = req.body;

        const data = await generateDemandForecast({
            cityKey,
            windowDays: Number(windowDays || 7),
        });

        return res.json({
            success: true,
            message: "Demand forecast generated.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to generate demand forecast.",
        });
    }
}

export async function generateDefaultDemandForecastsController(req, res) {
    try {
        const data = await generateDefaultDemandForecasts();

        return res.json({
            success: true,
            message: "Default demand forecasts generated.",
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to generate default forecasts.",
        });
    }
}

export async function getDemandForecastController(req, res) {
    try {
        const { cityKey = "PUNE", windowDays = 7 } = req.params;

        const data = await DemandForecastSnapshot.findOne({
            cityKey: String(cityKey).toUpperCase(),
            windowDays: Number(windowDays || 7),
        })
            .sort({ generatedAt: -1 })
            .lean();

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to fetch demand forecast.",
        });
    }
}