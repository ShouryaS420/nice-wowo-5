import multer from "multer";
import path from "path";
import fs from "fs";

const uploadDir = path.join(process.cwd(), "uploads", "verification-photos");

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination(req, file, cb) {
        cb(null, uploadDir);
    },

    filename(req, file, cb) {
        const ext = path.extname(file.originalname || ".jpg") || ".jpg";
        const safeName = `verification_${Date.now()}_${Math.round(
            Math.random() * 1e9
        )}${ext}`;

        cb(null, safeName);
    },
});

function fileFilter(req, file, cb) {
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

    if (!allowed.includes(file.mimetype)) {
        return cb(new Error("Only image files are allowed"), false);
    }

    return cb(null, true);
}

export const uploadVerificationPhoto = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 8 * 1024 * 1024,
    },
});