const BASE_SECTIONS = [
  {
    sectionCode: "SITE_ACCESS",
    title: "Site and access",
    questions: [
      q("CORRECT_SITE", "Are you at the correct assigned site?", true),
      q("WORK_AREA_IDENTIFIED", "Is the exact work area clearly identified?", true),
      q("SAFE_ACCESS", "Can workers enter and reach the work area safely?", true),
    ],
  },
  {
    sectionCode: "GENERAL_READINESS",
    title: "Work readiness",
    questions: [
      q("PREVIOUS_STAGE_COMPLETE", "Is the previous construction stage complete?", true),
      q("DRAWINGS_AVAILABLE", "Are approved drawings or instructions available?", true),
      q("MATERIALS_AVAILABLE", "Are the required materials available to start?", true),
      q("POWER_WATER_READY", "Are power and water available where required?", false),
      q("WORK_AREA_SAFE", "Is the work area safe to start?", true),
    ],
  },
];

const CATEGORY_QUESTIONS = {
  RCC: [
    q("RCC_LAYOUT_CONFIRMED", "Are grid lines, levels and RCC layout confirmed?", true),
    q("REINFORCEMENT_READY", "Is reinforcement steel and binding material ready?", true),
    q("FORMWORK_READY", "Is the required formwork material ready?", true),
  ],
  TILING: [
    q("TILE_SURFACE_READY", "Is the tile-laying surface level, clean and cured?", true),
    q("TILES_ADHESIVE_READY", "Are tiles and adhesive or cement available?", true),
    q("LEVEL_REFERENCE_READY", "Are finished-level references marked?", true),
  ],
  MASONRY: [
    q("MASONRY_LAYOUT_READY", "Are wall lines, openings and levels marked?", true),
    q("BLOCKS_MORTAR_READY", "Are blocks/bricks and mortar materials ready?", true),
  ],
  PLUMBING: [
    q("PLUMBING_ROUTE_CLEAR", "Are plumbing routes and points clearly marked?", true),
    q("PLUMBING_MATERIAL_READY", "Are required pipes and fittings available?", true),
  ],
  ELECTRICAL: [
    q("ELECTRICAL_ROUTE_CLEAR", "Are conduit routes and electrical points marked?", true),
    q("ELECTRICAL_MATERIAL_READY", "Are conduits, boxes and required material available?", true),
  ],
  PAINTING: [
    q("PAINT_SURFACE_READY", "Is the surface dry, repaired and ready for paint?", true),
    q("PAINT_MATERIAL_READY", "Are primer, putty and paint materials available?", true),
  ],
  WATERPROOFING: [
    q("WATERPROOF_SURFACE_READY", "Is the waterproofing surface clean and prepared?", true),
    q("WATERPROOF_MATERIAL_READY", "Is the approved waterproofing material available?", true),
  ],
  FALSE_CEILING: [
    q("CEILING_LEVEL_READY", "Are ceiling levels and service clearances confirmed?", true),
    q("CEILING_MATERIAL_READY", "Are framing and board materials available?", true),
  ],
};

const OPTION_QUESTIONS = {
  RMC: [
    q("RMC_ACCESS_READY", "Can the RMC vehicle and pump reach the site?", true),
    q("VIBRATOR_READY", "Is a working concrete vibrator available?", true),
  ],
  SITE_MIX: [
    q("MIXER_READY", "Is the mixer machine operational?", true),
    q("MIX_MATERIAL_READY", "Are cement, sand and aggregates available?", true),
  ],
  CONVENTIONAL: [
    q("CONVENTIONAL_FORMWORK_READY", "Are plates, props, tie rods and supports ready?", true),
    q("WORKING_PLATFORM_READY", "Is the working platform safe?", true),
  ],
  ALUMINIUM: [
    q("ALUMINIUM_FORMWORK_READY", "Is the aluminium formwork set complete and sorted?", true),
  ],
  REINFORCEMENT_INCLUDED: [
    q("BBS_AVAILABLE", "Is the approved bar-bending schedule available?", true),
    q("COVER_BLOCKS_READY", "Are cover blocks and binding wire available?", true),
  ],
};

function q(questionCode, label, required = false) {
  return { questionCode, label, answerType: "YES_NO", required };
}

function normalize(value) {
  return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function uniqueQuestions(questions) {
  const seen = new Set();
  return questions.filter((item) => {
    if (!item?.questionCode || seen.has(item.questionCode)) return false;
    seen.add(item.questionCode);
    return true;
  });
}

export function resolveReadinessQuestionnaire({ categorySnapshot, workTypeSnapshot, optionSnapshot = [], readinessQuestionCodes = [] }) {
  const categoryKey = normalize(categorySnapshot?.code || categorySnapshot?.slug || categorySnapshot?.name);
  const workTypeKey = normalize(workTypeSnapshot?.code || workTypeSnapshot?.slug || workTypeSnapshot?.title || workTypeSnapshot?.name);
  const optionValues = optionSnapshot.map((item) => normalize(item?.value || item?.code || item?.label));

  const sections = BASE_SECTIONS.map((section) => ({ ...section, questions: [...section.questions] }));
  const dynamic = [];

  Object.entries(CATEGORY_QUESTIONS).forEach(([key, questions]) => {
    if (categoryKey.includes(key) || workTypeKey.includes(key)) dynamic.push(...questions);
  });
  optionValues.forEach((value) => {
    Object.entries(OPTION_QUESTIONS).forEach(([key, questions]) => {
      if (value.includes(key)) dynamic.push(...questions);
    });
  });
  readinessQuestionCodes.forEach((code) => {
    const questionCode = normalize(code);
    if (questionCode) dynamic.push(q(questionCode, humanize(questionCode), true));
  });

  if (dynamic.length) {
    sections.push({ sectionCode: "WORK_SPECIFIC", title: "Work-specific checks", questions: uniqueQuestions(dynamic) });
  }

  return {
    version: 1,
    generatedAt: new Date(),
    categoryKey,
    workTypeKey,
    sections: sections.map((section) => ({ ...section, questions: uniqueQuestions(section.questions) })),
  };
}

function humanize(code) {
  return String(code || "").toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function validateReadinessSubmission(task, submission = {}) {
  const answers = Array.isArray(submission.answers) ? submission.answers : [];
  const answerMap = new Map(answers.map((item) => [String(item.questionCode), item]));
  const questions = (task?.questionnaireSnapshot?.sections || []).flatMap((section) => section.questions || []);
  const missing = questions.filter((question) => question.required && !answerMap.has(String(question.questionCode)));
  if (missing.length) {
    const error = new Error(`Answer all required readiness questions (${missing.length} remaining).`);
    error.statusCode = 400;
    throw error;
  }

  if (!submission.reachedLocation?.latitude || !submission.reachedLocation?.longitude) {
    const error = new Error("Verified site location is required.");
    error.statusCode = 400;
    throw error;
  }

  if (!Array.isArray(submission.proofPhotos) || submission.proofPhotos.length < 1) {
    const error = new Error("Add at least one site proof photo.");
    error.statusCode = 400;
    throw error;
  }

  const decision = normalize(submission.decision);
  if (!["READY", "BLOCKED", "NOT_FEASIBLE"].includes(decision)) {
    const error = new Error("A valid readiness decision is required.");
    error.statusCode = 400;
    throw error;
  }
  if (decision !== "READY" && !String(submission.blockerNote || "").trim()) {
    const error = new Error("Blocker details are required.");
    error.statusCode = 400;
    throw error;
  }
  return true;
}
