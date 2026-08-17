import ClientUser from "../models/ClientUser.js";
import ClientSite from "../models/ClientSite.js";

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export const createClientSite = async (req, res) => {
  try {
    const clientId = req.client._id;

    const siteName = String(req.body?.siteName || "").trim();
    const locationInput = req.body?.location || req.body || {};

    const latitude = toNumber(locationInput.latitude ?? locationInput.lat);
    const longitude = toNumber(locationInput.longitude ?? locationInput.lng);

    if (!siteName || siteName.length < 2) {
      return res.status(400).json({ success: false, message: "Site / project name is required." });
    }

    if (latitude === null || longitude === null) {
      return res.status(400).json({ success: false, message: "Valid latitude and longitude are required." });
    }

    await ClientSite.updateMany({ clientId }, { $set: { isDefault: false } });

    const site = await ClientSite.create({
      clientId,
      siteName,
      location: {
        formattedAddress: String(locationInput.formattedAddress || "").trim(),
        addressLine: String(locationInput.addressLine || "").trim(),
        area: String(locationInput.area || "").trim(),
        city: String(locationInput.city || "").trim(),
        state: String(locationInput.state || "").trim(),
        pincode: String(locationInput.pincode || "").trim(),
        landmark: String(locationInput.landmark || "").trim(),
        latitude,
        longitude,
      },
      geo: {
        type: "Point",
        coordinates: [longitude, latitude],
      },
      isDefault: true,
    });

    const user = await ClientUser.findByIdAndUpdate(
      clientId,
      {
        defaultSiteId: site._id,
        isSiteCompleted: true,
      },
      { new: true }
    );

    return res.status(201).json({
      success: true,
      message: "Site location saved successfully.",
      site,
      user,
      nextScreen: "home",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const listClientSites = async (req, res) => {
  try {
    const sites = await ClientSite.find({ clientId: req.client._id, isActive: true }).sort({ isDefault: -1, createdAt: -1 });
    return res.status(200).json({ success: true, sites });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const getDefaultClientSite = async (req, res) => {
  try {
    const site = await ClientSite.findOne({ clientId: req.client._id, isDefault: true, isActive: true });
    return res.status(200).json({ success: true, site });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const updateClientSite = async (req, res) => {
  try {
    const { siteId } = req.params;
    const clientId = req.client._id;

    const existing = await ClientSite.findOne({ _id: siteId, clientId, isActive: true });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Site not found." });
    }

    const locationInput = req.body?.location || req.body || {};
    const latitude = toNumber(locationInput.latitude ?? locationInput.lat ?? existing.location.latitude);
    const longitude = toNumber(locationInput.longitude ?? locationInput.lng ?? existing.location.longitude);

    existing.siteName = String(req.body?.siteName || existing.siteName).trim();
    existing.location = {
      formattedAddress: String(locationInput.formattedAddress ?? existing.location.formattedAddress ?? "").trim(),
      addressLine: String(locationInput.addressLine ?? existing.location.addressLine ?? "").trim(),
      area: String(locationInput.area ?? existing.location.area ?? "").trim(),
      city: String(locationInput.city ?? existing.location.city ?? "").trim(),
      state: String(locationInput.state ?? existing.location.state ?? "").trim(),
      pincode: String(locationInput.pincode ?? existing.location.pincode ?? "").trim(),
      landmark: String(locationInput.landmark ?? existing.location.landmark ?? "").trim(),
      latitude,
      longitude,
    };
    existing.geo = { type: "Point", coordinates: [longitude, latitude] };

    await existing.save();

    return res.status(200).json({ success: true, message: "Site updated successfully.", site: existing });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const setDefaultClientSite = async (req, res) => {
  try {
    const { siteId } = req.params;
    const clientId = req.client._id;

    const site = await ClientSite.findOne({
      _id: siteId,
      clientId,
      isActive: true,
    });

    if (!site) {
      return res.status(404).json({
        success: false,
        message: "Site not found.",
      });
    }

    await ClientSite.updateMany(
      { clientId },
      { $set: { isDefault: false } }
    );

    site.isDefault = true;
    await site.save();

    await ClientUser.findByIdAndUpdate(clientId, {
      defaultSiteId: site._id,
      isSiteCompleted: true,
    });

    return res.status(200).json({
      success: true,
      message: "Default site updated.",
      site,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: `Server error: ${error.message}`,
    });
  }
};

export const checkClientSiteServiceability = async (req, res) => {
  try {
    const latitude = toNumber(req.body?.latitude ?? req.body?.lat);
    const longitude = toNumber(req.body?.longitude ?? req.body?.lng);

    if (latitude === null || longitude === null) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude are required.",
      });
    }

    // Pune approximate serviceable bounding box.
    const isInPune =
      latitude >= 18.40 &&
      latitude <= 18.75 &&
      longitude >= 73.65 &&
      longitude <= 74.05;

    if (!isInPune) {
      return res.status(200).json({
        success: true,
        serviceable: false,
        city: "",
        zone: "",
        message: "We are not serviceable in this location yet.",
      });
    }

    return res.status(200).json({
      success: true,
      serviceable: true,
      city: "Pune",
      zone: "Pune Service Zone",
      message: "Service available in this area.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: `Server error: ${error.message}`,
    });
  }
};