import "dotenv/config";
import mongoose from "mongoose";
import Staff from "../models/Staff.js";

async function main() {
  const mongoUri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.DB_URI;

  if (!mongoUri) {
    throw new Error(
      "MONGODB_URI, MONGO_URI, or DB_URI must be configured"
    );
  }

  await mongoose.connect(mongoUri);

  const indexName = await Staff.collection.createIndex(
    {
      "operationProfile.baseGeo": "2dsphere",
    },
    {
      name: "operationProfile_baseGeo_2dsphere",
      sparse: true,
      background: true,
    }
  );

  console.log(
    `[attendance-approval] Staff geospatial index ready: ${indexName}`
  );
}

main()
  .catch((error) => {
    console.error(
      "[attendance-approval] Staff geospatial index creation failed:",
      error
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
