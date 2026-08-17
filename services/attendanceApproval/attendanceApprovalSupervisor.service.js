import Staff from "../../models/Staff.js";

const SUPERVISOR_ROLES = [
  "SITE_SUPERVISOR",
  "SITE_ENGINEER",
  "LABOUR_INCHARGE",
];

const STAFF_GEO_INDEX_NAME = "operationProfile_baseGeo_2dsphere";

let geoIndexRepairPromise = null;

function validCoordinate(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max;
}

function toRadians(value) {
  return (Number(value) * Math.PI) / 180;
}

function haversineMeters(latitude1, longitude1, latitude2, longitude2) {
  const earthRadiusM = 6371000;
  const lat1 = toRadians(latitude1);
  const lat2 = toRadians(latitude2);
  const deltaLat = toRadians(Number(latitude2) - Number(latitude1));
  const deltaLng = toRadians(Number(longitude2) - Number(longitude1));

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLng / 2) ** 2;

  return earthRadiusM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isMissingGeoIndexError(error) {
  const message = String(error?.message || "").toLowerCase();

  return (
    message.includes("unable to find index for $geonear") ||
    message.includes("unable to find index for $near") ||
    message.includes("$geonear") && message.includes("index") ||
    message.includes("unable to find index for geo query")
  );
}

async function ensureStaffGeoIndex() {
  if (!geoIndexRepairPromise) {
    geoIndexRepairPromise = Staff.collection
      .createIndex(
        {
          "operationProfile.baseGeo": "2dsphere",
        },
        {
          name: STAFF_GEO_INDEX_NAME,
          sparse: true,
          background: true,
        }
      )
      .catch((error) => {
        console.warn(
          "[attendance-approval] Unable to create Staff baseGeo index; using distance fallback:",
          error?.message || error
        );
        return null;
      })
      .finally(() => {
        geoIndexRepairPromise = null;
      });
  }

  return geoIndexRepairPromise;
}

function eligibleSupervisorQuery() {
  return {
    isActive: true,
    role: { $in: SUPERVISOR_ROLES },
    "operationProfile.isAvailableForAssignment": true,
    "operationProfile.assignmentStatus": "ACTIVE",
  };
}

async function findWithGeoNear({ latitude, longitude }) {
  const nearest = await Staff.aggregate([
    {
      $geoNear: {
        near: {
          type: "Point",
          coordinates: [Number(longitude), Number(latitude)],
        },
        key: "operationProfile.baseGeo",
        distanceField: "distanceMeters",
        spherical: true,
        query: eligibleSupervisorQuery(),
      },
    },
    {
      $sort: {
        distanceMeters: 1,
        updatedAt: 1,
      },
    },
    { $limit: 1 },
    {
      $project: {
        _id: 1,
        name: 1,
        mobile: 1,
        role: 1,
        distanceMeters: 1,
      },
    },
  ]);

  return nearest[0] || null;
}

async function findWithDistanceFallback({ latitude, longitude }) {
  const candidates = await Staff.find(eligibleSupervisorQuery())
    .select(
      "_id name mobile role updatedAt createdAt operationProfile.baseLocation operationProfile.baseGeo"
    )
    .sort({ updatedAt: 1, createdAt: 1 })
    .limit(250)
    .lean();

  if (!candidates.length) {
    return null;
  }

  const candidatesWithDistance = candidates
    .map((staff) => {
      const baseLocation = staff?.operationProfile?.baseLocation || {};
      const geoCoordinates =
        staff?.operationProfile?.baseGeo?.coordinates || [];

      const staffLatitude = Number(
        baseLocation.latitude ?? geoCoordinates?.[1]
      );
      const staffLongitude = Number(
        baseLocation.longitude ?? geoCoordinates?.[0]
      );

      const hasCoordinates =
        validCoordinate(staffLatitude, -90, 90) &&
        validCoordinate(staffLongitude, -180, 180);

      return {
        ...staff,
        distanceMeters: hasCoordinates
          ? haversineMeters(
              latitude,
              longitude,
              staffLatitude,
              staffLongitude
            )
          : null,
      };
    })
    .sort((first, second) => {
      const firstHasDistance = Number.isFinite(first.distanceMeters);
      const secondHasDistance = Number.isFinite(second.distanceMeters);

      if (firstHasDistance && secondHasDistance) {
        return first.distanceMeters - second.distanceMeters;
      }

      if (firstHasDistance) return -1;
      if (secondHasDistance) return 1;
      return 0;
    });

  return candidatesWithDistance[0] || null;
}

export async function findNearestActiveAttendanceSupervisor({
  latitude,
  longitude,
}) {
  const hasGeo =
    validCoordinate(latitude, -90, 90) &&
    validCoordinate(longitude, -180, 180);

  if (hasGeo) {
    try {
      const nearest = await findWithGeoNear({
        latitude,
        longitude,
      });

      if (nearest) {
        return nearest;
      }
    } catch (error) {
      if (!isMissingGeoIndexError(error)) {
        console.error(
          "[attendance-approval] Staff geo query failed; using distance fallback:",
          error
        );
      } else {
        console.warn(
          "[attendance-approval] Staff 2dsphere index is missing. Repairing index and using safe fallback for this request."
        );

        // Do not fail the worker request while MongoDB builds the index.
        void ensureStaffGeoIndex();
      }

      const fallback = await findWithDistanceFallback({
        latitude,
        longitude,
      });

      if (fallback) {
        return fallback;
      }
    }
  }

  const fallback = await Staff.findOne(eligibleSupervisorQuery())
    .sort({
      updatedAt: 1,
      createdAt: 1,
    })
    .select("_id name mobile role")
    .lean();

  return fallback
    ? {
        ...fallback,
        distanceMeters: null,
      }
    : null;
}
