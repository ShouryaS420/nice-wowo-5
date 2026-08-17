import ClientUser from "../models/ClientUser.js";
import ClientSite from "../models/ClientSite.js";

const normalizeMobile = (value = "") => String(value).trim().replace(/\D/g, "").slice(-10);

const isValidMobile = (mobile) => /^\d{10}$/.test(mobile);

const getNextScreen = (user) => {
  if (!user?.isProfileCompleted) return "basic_profile";
  if (!user?.isSiteCompleted || !user?.defaultSiteId) return "site_location";
  return "home";
};

const sendClientToken = (user, res, statusCode = 200) => {
  const token = user.getJWTToken();

  return res.status(statusCode).json({
    success: true,
    setToken: token,
    user,
    nextScreen: getNextScreen(user),
  });
};

export const sendClientOtp = async (req, res) => {
  try {
    const input = req.body?.mobile || req.body?.input;
    const mobile = normalizeMobile(input);

    if (!isValidMobile(mobile)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 10 digit mobile number." });
    }

    let user = await ClientUser.findOne({ mobile });
    const isNewUser = !user;

    if (!user) {
      user = await ClientUser.create({ mobile });
    }

    const otp = String(Math.floor(1000 + Math.random() * 9000));
    user.otp = otp;
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    // TODO: send OTP by SMS/WhatsApp in production. Do not return otp in production.
    return res.status(200).json({
      success: true,
      message: "OTP sent successfully.",
      otp,
      isNewUser,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const verifyClientOtp = async (req, res) => {
  try {
    const input = req.body?.mobile || req.body?.input;
    const mobile = normalizeMobile(input);
    const otp = String(req.body?.otp || "").trim();

    if (!isValidMobile(mobile)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 10 digit mobile number." });
    }

    if (!otp) {
      return res.status(400).json({ success: false, message: "OTP is required." });
    }

    const user = await ClientUser.findOne({ mobile });

    if (!user) {
      return res.status(404).json({ success: false, message: "Client user not found." });
    }

    if (!user.otp || !user.otpExpiresAt) {
      return res.status(400).json({ success: false, message: "OTP not found or expired." });
    }

    if (String(user.otp) !== otp) {
      return res.status(400).json({ success: false, message: "Invalid OTP." });
    }

    if (user.otpExpiresAt < new Date()) {
      return res.status(400).json({ success: false, message: "OTP expired." });
    }

    user.otp = null;
    user.otpExpiresAt = null;
    user.isMobileVerified = true;
    user.lastLoginAt = new Date();
    await user.save();

    return sendClientToken(user, res, 200);
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const getClientMe = async (req, res) => {
  try {
    const user = await ClientUser.findById(req.client._id).populate("defaultSiteId");

    return res.status(200).json({
      success: true,
      user,
      defaultSite: user?.defaultSiteId || null,
      nextScreen: getNextScreen(user),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const updateClientBasicProfile = async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const gender = String(req.body?.gender || "").trim().toLowerCase();

    if (!name || name.length < 2) {
      return res.status(400).json({ success: false, message: "Full name is required." });
    }

    // if (!["male", "female", "other"].includes(gender)) {
    //   return res.status(400).json({ success: false, message: "Gender must be male, female or other." });
    // }

    const user = await ClientUser.findByIdAndUpdate(
      req.client._id,
      {
        name,
        gender,
        isProfileCompleted: true,
      },
      { new: true, runValidators: true }
    );

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      user,
      nextScreen: getNextScreen(user),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: `Server error: ${error.message}` });
  }
};

export const logoutClient = async (_req, res) => {
  return res
    .status(200)
    .cookie("clientToken", null, { expires: new Date(Date.now()) })
    .json({ success: true, message: "Logged out successfully." });
};
