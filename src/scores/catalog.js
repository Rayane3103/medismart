/**
 * Patient medical scores - frontend mirror of backend/scores_catalog.py.
 *
 * The backend remains authoritative on save. This file keeps the editor fast
 * by validating and computing the same definitions in the browser.
 */

export const SCORE2_REGION = "moderate";
export const CATALOG = {};

const RISK_LABELS = {
  low: "Risque faible",
  moderate: "Risque modere",
  high: "Risque eleve",
  very_high: "Risque tres eleve",
};

const RISK_OPTIONS = ["Faible", "Modere", "Eleve", "Tres eleve"];
const RISK_OPTION_TO_LEVEL = {
  Faible: "low",
  Modere: "moderate",
  Eleve: "high",
  "Tres eleve": "very_high",
};

export function get(scoreCode) {
  const definition = CATALOG[scoreCode];
  if (!definition) throw new Error(`Score inconnu : ${scoreCode}`);
  return definition;
}

export function validate(definition, inputs) {
  const safeInputs = inputs || {};
  for (const inputDef of definition.inputs) {
    const { key, type } = inputDef;
    const required = inputDef.required !== false;
    const present =
      Object.prototype.hasOwnProperty.call(safeInputs, key) &&
      safeInputs[key] !== null &&
      safeInputs[key] !== undefined;

    if (!present) {
      if (required) throw new Error(`Champ requis manquant : ${key}`);
      continue;
    }

    const value = safeInputs[key];
    if (type === "int") {
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
        throw new Error(`${key} type invalide`);
      }
      if (inputDef.range) {
        const [lo, hi] = inputDef.range;
        if (value < lo || value > hi) {
          throw new Error(`${key} hors plage : valeur ${value} en dehors de [${lo}, ${hi}]`);
        }
      }
    } else if (type === "float") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`${key} type invalide`);
      }
      if (inputDef.range) {
        const [lo, hi] = inputDef.range;
        if (value < lo || value > hi) {
          throw new Error(`${key} hors plage : valeur ${value} en dehors de [${lo}, ${hi}]`);
        }
      }
    } else if (type === "bool") {
      if (typeof value !== "boolean") throw new Error(`${key} type invalide`);
    } else if (type === "enum") {
      if (typeof value !== "string") throw new Error(`${key} type invalide`);
      const options = inputDef.options || [];
      if (!options.includes(value)) throw new Error(`${key} option invalide : ${value}`);
    } else {
      throw new Error(`${key} type invalide`);
    }
  }
}

export function computeAndInterpret(scoreCode, inputs) {
  const definition = get(scoreCode);
  validate(definition, inputs);
  const [result_value, result_label] = definition.compute(inputs);
  const [risk_level, risk_label] = definition.interpret(result_value, inputs);
  return { result_value, result_label, risk_level, risk_label };
}

function input(key, label, type, { range = null, options = null, prefill = null, required = true } = {}) {
  return { key, label, type, range, options, prefill, required };
}

const boolField = (key, label, prefill = null) => input(key, label, "bool", { prefill });
const intField = (key, label, range, prefill = null) => input(key, label, "int", { range, prefill });
const floatField = (key, label, range, prefill = null) => input(key, label, "float", { range, prefill });
const enumField = (key, label, options, prefill = null) => input(key, label, "enum", { options, prefill });

function pointsLabel(points) {
  if (!Number.isInteger(points)) return `${points.toFixed(1)} points`;
  return `${points} point${points === 1 ? "" : "s"}`;
}

function pctLabel(value, digits = 1) {
  return `${value.toFixed(digits)} %`;
}

function risk(level, label = null) {
  return [level, label || RISK_LABELS[level] || "Risque non classe"];
}

function manualScore(
  score_code,
  display_name,
  { category, citation, valueLabel = "Score calcule / valeur", valueType = "float", valueRange = [0, 100], unit = "" },
) {
  const valueInput =
    valueType === "int"
      ? intField("score_value", valueLabel, [Math.trunc(valueRange[0]), Math.trunc(valueRange[1])])
      : floatField("score_value", valueLabel, valueRange);
  const inputs = [
    valueInput,
    enumField("risk_category", "Categorie clinique", RISK_OPTIONS),
  ];

  function compute(values) {
    const value = values.score_value;
    return [value, `${value}${unit}`];
  }

  function interpret(_value, values) {
    return risk(RISK_OPTION_TO_LEVEL[values.risk_category]);
  }

  return { score_code, score_version: "1.0", display_name, category, citation, inputs, compute, interpret };
}

function manualCategory(score_code, display_name, { category, citation }) {
  const inputs = [enumField("risk_category", "Categorie clinique", RISK_OPTIONS)];
  function compute(values) {
    return [RISK_OPTIONS.indexOf(values.risk_category), values.risk_category];
  }
  function interpret(_value, values) {
    return risk(RISK_OPTION_TO_LEVEL[values.risk_category]);
  }
  return { score_code, score_version: "1.0", display_name, category, citation, inputs, compute, interpret };
}

function cha2ds2Va() {
  const inputs = [
    intField("age", "Age", [0, 120], "patient.age"),
    boolField("chf", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
    boolField("hypertension", "Hypertension arterielle", "cardio_profile.hypertension"),
    boolField("diabetes", "Diabete", "cardio_profile.diabetes"),
    boolField("stroke_tia", "AVC / AIT anterieur", "cardio_profile.previous_stroke"),
    boolField("vascular_disease", "Maladie vasculaire", "cardio_profile.vascular_disease"),
  ];

  function compute(values) {
    const age = values.age | 0;
    const points =
      (values.chf ? 1 : 0) +
      (values.hypertension ? 1 : 0) +
      (age >= 75 ? 2 : age >= 65 ? 1 : 0) +
      (values.diabetes ? 1 : 0) +
      (values.stroke_tia ? 2 : 0) +
      (values.vascular_disease ? 1 : 0);
    return [points, pointsLabel(points)];
  }

  function interpret(value) {
    if (value <= 0) return risk("low");
    if (value === 1) return risk("moderate");
    return risk("high");
  }

  return {
    score_code: "cha2ds2_va",
    score_version: "1.0",
    display_name: "CHA2DS2-VA",
    category: "Thrombo-embolie / anticoagulation",
    citation: "ESC AF 2024",
    inputs,
    compute,
    interpret,
  };
}

function nyha() {
  const inputs = [enumField("class", "Classe fonctionnelle", ["I", "II", "III", "IV"])];
  const values = { I: 1, II: 2, III: 3, IV: 4 };
  function compute(v) {
    return [values[v.class], `Classe ${v.class}`];
  }
  function interpret(value) {
    if (value <= 1) return risk("low", "Aucune limitation");
    if (value === 2) return risk("moderate", "Limitation legere");
    if (value === 3) return risk("high", "Limitation marquee");
    return risk("very_high", "Symptomes au repos");
  }
  return {
    score_code: "nyha",
    score_version: "1.0",
    display_name: "NYHA",
    category: "Insuffisance cardiaque",
    citation: "NYHA",
    inputs,
    compute,
    interpret,
  };
}

function killip() {
  const inputs = [enumField("class", "Classe Killip", ["I", "II", "III", "IV"])];
  const values = { I: 1, II: 2, III: 3, IV: 4 };
  const labels = {
    1: "Pas d'insuffisance cardiaque",
    2: "Rales / galop / congestion",
    3: "Oedeme pulmonaire",
    4: "Choc cardiogenique",
  };
  function compute(v) {
    return [values[v.class], `Killip ${v.class}`];
  }
  function interpret(value) {
    if (value === 1) return risk("low", labels[1]);
    if (value === 2) return risk("moderate", labels[2]);
    if (value === 3) return risk("high", labels[3]);
    return risk("very_high", labels[4]);
  }
  return {
    score_code: "killip",
    score_version: "1.0",
    display_name: "Killip",
    category: "Syndromes coronaires",
    citation: "Killip-Kimball",
    inputs,
    compute,
    interpret,
  };
}

const GRACE_AGE_PTS = [[30, 0], [40, 8], [50, 25], [60, 41], [70, 58], [80, 75], [90, 91]];
const GRACE_HR_PTS = [[50, 0], [70, 3], [90, 9], [110, 15], [150, 24], [200, 38]];
const GRACE_SBP_PTS = [[80, 58], [100, 53], [120, 43], [140, 34], [160, 24], [200, 10]];
const GRACE_CREAT_PTS = [[0.4, 1], [0.8, 4], [1.2, 7], [1.6, 10], [2.0, 13], [4.0, 21]];
const GRACE_KILLIP_PTS = { I: 0, II: 20, III: 39, IV: 59 };
const GRACE_MORTALITY = [
  [60, 0.2], [70, 0.3], [80, 0.4], [90, 0.6], [100, 0.8],
  [110, 1.1], [120, 1.6], [130, 2.1], [140, 2.9], [150, 3.9],
  [160, 5.4], [170, 7.3], [180, 9.8], [190, 13.0], [200, 18.0],
  [210, 23.0], [220, 29.0], [230, 35.0], [240, 43.0], [250, 52.0],
];

function tierPoints(value, tiers, defaultValue) {
  for (const [upper, points] of tiers) if (value < upper) return points;
  return defaultValue;
}

function graceTotal(values) {
  return (
    tierPoints(values.age | 0, GRACE_AGE_PTS, 100) +
    tierPoints(values.heart_rate | 0, GRACE_HR_PTS, 46) +
    tierPoints(values.systolic_bp | 0, GRACE_SBP_PTS, 0) +
    tierPoints(Number(values.creatinine), GRACE_CREAT_PTS, 28) +
    GRACE_KILLIP_PTS[values.killip_class] +
    (values.cardiac_arrest ? 39 : 0) +
    (values.st_deviation ? 28 : 0) +
    (values.elevated_markers ? 14 : 0)
  );
}

function graceMortality(total) {
  if (total <= GRACE_MORTALITY[0][0]) return GRACE_MORTALITY[0][1];
  let selected = GRACE_MORTALITY[0][1];
  for (const [threshold, pct] of GRACE_MORTALITY) {
    if (total >= threshold) selected = pct;
    else break;
  }
  return selected;
}

function grace() {
  const inputs = [
    intField("age", "Age", [18, 120], "patient.age"),
    intField("heart_rate", "Frequence cardiaque (bpm)", [20, 250], "vital_signs.latest.heart_rate"),
    intField("systolic_bp", "PA systolique (mmHg)", [50, 260], "vital_signs.latest.systolic_bp"),
    floatField("creatinine", "Creatinine (mg/dL)", [0.1, 15.0], "lab_results.latest.creatinine"),
    enumField("killip_class", "Classe Killip", ["I", "II", "III", "IV"]),
    boolField("cardiac_arrest", "Arret cardiaque a l'admission"),
    boolField("st_deviation", "Deviation du segment ST"),
    boolField("elevated_markers", "Marqueurs cardiaques eleves"),
  ];
  function compute(values) {
    const mortality = graceMortality(graceTotal(values));
    return [mortality, pctLabel(mortality)];
  }
  function interpret(_value, values) {
    const total = graceTotal(values);
    if (total <= 108) return risk("low", "Risque faible (< 1 %)");
    if (total <= 140) return risk("moderate", "Risque intermediaire (1-3 %)");
    return risk("high", "Risque eleve (> 3 %)");
  }
  return {
    score_code: "grace",
    score_version: "1.0",
    display_name: "GRACE",
    category: "Syndromes coronaires",
    citation: "GRACE / ESC NSTE-ACS",
    inputs,
    compute,
    interpret,
  };
}

function timiStemiNstemi() {
  const inputs = [
    enumField("presentation", "Presentation", ["STEMI", "NSTEMI"]),
    intField("age", "Age", [18, 120], "patient.age"),
    boolField("risk_factors_3", "NSTEMI: >= 3 facteurs de risque CV"),
    boolField("known_cad", "NSTEMI: stenose coronaire >= 50 % connue"),
    boolField("aspirin_7d", "NSTEMI: aspirine dans les 7 derniers jours"),
    boolField("severe_angina", "NSTEMI: angor severe recent"),
    boolField("st_change", "NSTEMI: deviation ST >= 0,5 mm"),
    boolField("elevated_markers", "NSTEMI: marqueurs cardiaques eleves"),
    boolField("diabetes_htn_angina", "STEMI: diabete / HTA / angor"),
    boolField("sbp_lt_100", "STEMI: PAS < 100 mmHg"),
    boolField("hr_gt_100", "STEMI: FC > 100 bpm"),
    boolField("killip_ii_iv", "STEMI: Killip II-IV"),
    boolField("weight_lt_67", "STEMI: poids < 67 kg"),
    boolField("anterior_stemi_lbbb", "STEMI: infarctus anterieur ou BBG"),
    boolField("time_gt_4h", "STEMI: delai traitement > 4 h"),
  ];
  function compute(values) {
    const age = values.age | 0;
    let points = 0;
    if (values.presentation === "NSTEMI") {
      points =
        (age >= 65 ? 1 : 0) +
        ["risk_factors_3", "known_cad", "aspirin_7d", "severe_angina", "st_change", "elevated_markers"].reduce(
          (sum, key) => sum + (values[key] ? 1 : 0),
          0,
        );
    } else {
      points = age >= 75 ? 3 : age >= 65 ? 2 : 0;
      points += values.diabetes_htn_angina ? 1 : 0;
      points += values.sbp_lt_100 ? 3 : 0;
      points += values.hr_gt_100 ? 2 : 0;
      points += values.killip_ii_iv ? 2 : 0;
      points += values.weight_lt_67 ? 1 : 0;
      points += values.anterior_stemi_lbbb ? 1 : 0;
      points += values.time_gt_4h ? 1 : 0;
    }
    return [points, `${values.presentation} - ${pointsLabel(points)}`];
  }
  function interpret(value, values) {
    if (values.presentation === "NSTEMI") {
      if (value <= 2) return risk("low");
      if (value <= 4) return risk("moderate");
      return risk("high");
    }
    if (value <= 3) return risk("low");
    if (value <= 6) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "timi_stemi_nstemi",
    score_version: "1.0",
    display_name: "TIMI STEMI/NSTEMI",
    category: "Syndromes coronaires",
    citation: "TIMI",
    inputs,
    compute,
    interpret,
  };
}

const SCORE2_COEFS = {
  moderate: {
    M: { beta_age: 0.3742, beta_sbp: 0.2777, beta_chol: 0.1458, beta_hdl: -0.2698, beta_smoking: 0.6012, S_10: 0.9605, scale1: -0.5699, scale2: 0.7476 },
    F: { beta_age: 0.4648, beta_sbp: 0.3131, beta_chol: 0.1002, beta_hdl: -0.2606, beta_smoking: 0.7744, S_10: 0.9776, scale1: -0.7380, scale2: 0.8009 },
  },
};

const SCORE2_OP_COEFS = {
  moderate: {
    M: { beta_age: 0.0634, beta_sbp: 0.0093, beta_chol: 0.0850, beta_hdl: -0.3531, beta_smoking: 0.5400, S_10: 0.7576, scale1: -0.34, scale2: 1.0 },
    F: { beta_age: 0.0789, beta_sbp: 0.0102, beta_chol: 0.0438, beta_hdl: -0.2073, beta_smoking: 0.6532, S_10: 0.8082, scale1: -0.52, scale2: 1.0 },
  },
};

function score2RiskPct(coefs, age, smoking, sbp, chol, hdl) {
  const lp =
    coefs.beta_age * (age - 60.0) +
    coefs.beta_sbp * ((sbp - 120.0) / 20.0) +
    coefs.beta_chol * (chol - 6.0) +
    coefs.beta_hdl * (hdl - 1.3) +
    coefs.beta_smoking * (smoking ? 1.0 : 0.0);
  let riskUncalibrated = 1.0 - Math.pow(coefs.S_10, Math.exp(lp));
  riskUncalibrated = Math.min(Math.max(riskUncalibrated, 1e-12), 1.0 - 1e-12);
  const riskCalibrated = 1.0 - Math.exp(
    -Math.exp(coefs.scale1 + coefs.scale2 * Math.log(-Math.log(1.0 - riskUncalibrated))),
  );
  return riskCalibrated * 100.0;
}

function score2Inputs(ageRange) {
  return [
    intField("age", "Age", ageRange, "patient.age"),
    enumField("sex", "Sexe", ["M", "F"], "patient.sexe"),
    boolField("smoking", "Tabagisme actuel", "cardio_profile.smoking"),
    intField("systolic_bp", "PA systolique (mmHg)", [100, 200], "vital_signs.latest.systolic_bp"),
    floatField("total_cholesterol", "Cholesterol total (mmol/L)", [3.0, 8.0], "lab_results.latest.total_cholesterol"),
    floatField("hdl", "HDL (mmol/L)", [0.5, 3.5], "lab_results.latest.hdl"),
  ];
}

function score2() {
  const inputs = score2Inputs([40, 69]);
  function compute(values) {
    const riskValue = score2RiskPct(
      SCORE2_COEFS[SCORE2_REGION][values.sex],
      Number(values.age),
      Boolean(values.smoking),
      Number(values.systolic_bp),
      Number(values.total_cholesterol),
      Number(values.hdl),
    );
    return [riskValue, pctLabel(riskValue)];
  }
  function interpret(value, values) {
    if ((values.age | 0) < 50) {
      if (value < 2.5) return risk("low", "Risque faible a modere");
      if (value < 7.5) return risk("high");
      return risk("very_high");
    }
    if (value < 5.0) return risk("low", "Risque faible a modere");
    if (value < 10.0) return risk("high");
    return risk("very_high");
  }
  return {
    score_code: "score2",
    score_version: "1.0",
    display_name: "SCORE2",
    category: "Risque cardiovasculaire",
    citation: "ESC SCORE2 2021",
    inputs,
    compute,
    interpret,
  };
}

function score2Op() {
  const inputs = score2Inputs([70, 89]);
  function compute(values) {
    const riskValue = score2RiskPct(
      SCORE2_OP_COEFS[SCORE2_REGION][values.sex],
      Number(values.age),
      Boolean(values.smoking),
      Number(values.systolic_bp),
      Number(values.total_cholesterol),
      Number(values.hdl),
    );
    return [riskValue, pctLabel(riskValue)];
  }
  function interpret(value) {
    if (value < 7.5) return risk("low", "Risque faible a modere");
    if (value < 15.0) return risk("high");
    return risk("very_high");
  }
  return {
    score_code: "score2_op",
    score_version: "1.0",
    display_name: "SCORE2-OP",
    category: "Risque cardiovasculaire",
    citation: "ESC SCORE2-OP 2021",
    inputs,
    compute,
    interpret,
  };
}

function stopBang() {
  const inputs = [
    boolField("snoring", "Ronflement fort"),
    boolField("tired", "Fatigue / somnolence diurne"),
    boolField("observed_apnea", "Apnees observees"),
    boolField("hypertension", "HTA", "cardio_profile.hypertension"),
    floatField("bmi", "IMC (kg/m2)", [10.0, 80.0]),
    intField("age", "Age", [0, 120], "patient.age"),
    floatField("neck_cm", "Tour de cou (cm)", [20.0, 80.0]),
    enumField("sex", "Sexe", ["M", "F"], "patient.sexe"),
  ];
  function compute(v) {
    let points = ["snoring", "tired", "observed_apnea", "hypertension"].reduce((sum, key) => sum + (v[key] ? 1 : 0), 0);
    points += Number(v.bmi) > 35 ? 1 : 0;
    points += (v.age | 0) > 50 ? 1 : 0;
    points += Number(v.neck_cm) > 40 ? 1 : 0;
    points += v.sex === "M" ? 1 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= 2) return risk("low");
    if (value <= 4) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "stop_bang",
    score_version: "1.0",
    display_name: "STOP-BANG",
    category: "Respiratoire / sommeil",
    citation: "STOP-Bang",
    inputs,
    compute,
    interpret,
  };
}

function dukeScore() {
  const inputs = [
    floatField("exercise_minutes", "Duree d'effort (minutes)", [0.0, 30.0]),
    floatField("st_deviation_mm", "Deviation ST maximale (mm)", [0.0, 20.0]),
    enumField("angina", "Angor pendant le test", ["none", "non_limiting", "exercise_limiting"]),
  ];
  const anginaIndex = { none: 0, non_limiting: 1, exercise_limiting: 2 };
  function compute(v) {
    const score = Number(v.exercise_minutes) - 5.0 * Number(v.st_deviation_mm) - 4.0 * anginaIndex[v.angina];
    return [score, pointsLabel(score)];
  }
  function interpret(value) {
    if (value >= 5) return risk("low");
    if (value >= -10) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "duke_score",
    score_version: "1.0",
    display_name: "Duke score",
    category: "Risque cardiovasculaire",
    citation: "Duke treadmill score",
    inputs,
    compute,
    interpret,
  };
}

function dutchLipidClinicNetwork() {
  const inputs = [
    boolField("family_premature_cvd_or_high_ldl", "ATCD familial CV precoce ou LDL eleve"),
    boolField("family_tendon_xanthoma_child", "Xanthomes tendineux familiaux / enfant LDL eleve"),
    boolField("premature_cad", "Coronaropathie precoce personnelle"),
    boolField("premature_cerebral_pvd", "AVC / arteriopathie precoce personnelle"),
    boolField("tendon_xanthomas", "Xanthomes tendineux"),
    boolField("corneal_arcus_under_45", "Arc corneen avant 45 ans"),
    enumField("ldl_category", "LDL-C", ["lt_155", "155_189", "190_249", "250_329", "330_plus"]),
    boolField("pathogenic_mutation", "Mutation genetique causale"),
  ];
  const ldlPoints = { lt_155: 0, "155_189": 1, "190_249": 3, "250_329": 5, "330_plus": 8 };
  function compute(v) {
    let points = 0;
    points += v.family_premature_cvd_or_high_ldl ? 1 : 0;
    points += v.family_tendon_xanthoma_child ? 2 : 0;
    points += v.premature_cad ? 2 : 0;
    points += v.premature_cerebral_pvd ? 1 : 0;
    points += v.tendon_xanthomas ? 6 : 0;
    points += v.corneal_arcus_under_45 ? 4 : 0;
    points += ldlPoints[v.ldl_category];
    points += v.pathogenic_mutation ? 8 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value < 3) return risk("low", "Hypercholesterolemie familiale improbable");
    if (value <= 5) return risk("moderate", "Hypercholesterolemie familiale possible");
    if (value <= 8) return risk("high", "Hypercholesterolemie familiale probable");
    return risk("very_high", "Hypercholesterolemie familiale certaine");
  }
  return {
    score_code: "dutch_lipid_clinic_network",
    score_version: "1.0",
    display_name: "Dutch Lipid Clinic Network Score",
    category: "Risque cardiovasculaire",
    citation: "DLCN",
    inputs,
    compute,
    interpret,
  };
}

function canadianSyncopeRiskScore() {
  const inputs = [
    boolField("predisposition_vasovagal", "Predisposition vasovagale"),
    boolField("heart_disease_history", "Antecedent de cardiopathie"),
    boolField("sbp_extreme", "PAS < 90 ou > 180 mmHg"),
    boolField("troponin_elevated", "Troponine elevee"),
    boolField("abnormal_qrs_axis", "Axe QRS anormal"),
    boolField("qrs_duration_gt_130", "QRS > 130 ms"),
    boolField("qtc_gt_480", "QTc > 480 ms"),
    enumField("ed_diagnosis", "Diagnostic aux urgences", ["vasovagal", "cardiac", "other"]),
  ];
  function compute(v) {
    let points = 0;
    points -= v.predisposition_vasovagal ? 1 : 0;
    points += v.heart_disease_history ? 1 : 0;
    points += v.sbp_extreme ? 2 : 0;
    points += v.troponin_elevated ? 2 : 0;
    points += v.abnormal_qrs_axis ? 1 : 0;
    points += v.qrs_duration_gt_130 ? 1 : 0;
    points += v.qtc_gt_480 ? 2 : 0;
    points += { vasovagal: -2, cardiac: 2, other: 0 }[v.ed_diagnosis];
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= -2) return risk("low", "Risque tres faible");
    if (value <= 0) return risk("low");
    if (value <= 3) return risk("moderate");
    if (value <= 5) return risk("high");
    return risk("very_high");
  }
  return {
    score_code: "canadian_syncope_risk",
    score_version: "1.0",
    display_name: "Canadian Syncope Risk Score",
    category: "Syncope / neurologie",
    citation: "CSRS",
    inputs,
    compute,
    interpret,
  };
}

function mayoClinicStaging() {
  const inputs = [enumField("stage", "Stade Mayo", ["I", "II", "III", "IV"])];
  const values = { I: 1, II: 2, III: 3, IV: 4 };
  function compute(v) {
    return [values[v.stage], `Stade ${v.stage}`];
  }
  function interpret(value) {
    if (value <= 1) return risk("low");
    if (value === 2) return risk("moderate");
    if (value === 3) return risk("high");
    return risk("very_high");
  }
  return {
    score_code: "mayo_clinic_staging",
    score_version: "1.0",
    display_name: "Mayo Clinic staging",
    category: "Cardiomyopathies / autres",
    citation: "Mayo Clinic staging",
    inputs,
    compute,
    interpret,
  };
}

function pesi() {
  const inputs = [
    intField("age", "Age", [18, 120], "patient.age"),
    enumField("sex", "Sexe", ["M", "F"], "patient.sexe"),
    boolField("cancer", "Cancer"),
    boolField("heart_failure", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
    boolField("chronic_lung_disease", "Maladie pulmonaire chronique"),
    boolField("heart_rate_ge_110", "FC >= 110 bpm"),
    boolField("systolic_bp_lt_100", "PAS < 100 mmHg"),
    boolField("respiratory_rate_ge_30", "FR >= 30/min"),
    boolField("temperature_lt_36", "Temperature < 36 C"),
    boolField("altered_mental_status", "Alteration de l'etat mental"),
    boolField("oxygen_sat_lt_90", "SpO2 < 90 %"),
  ];
  function compute(v) {
    let points = v.age | 0;
    points += v.sex === "M" ? 10 : 0;
    points += v.cancer ? 30 : 0;
    points += v.heart_failure ? 10 : 0;
    points += v.chronic_lung_disease ? 10 : 0;
    points += v.heart_rate_ge_110 ? 20 : 0;
    points += v.systolic_bp_lt_100 ? 30 : 0;
    points += v.respiratory_rate_ge_30 ? 20 : 0;
    points += v.temperature_lt_36 ? 20 : 0;
    points += v.altered_mental_status ? 60 : 0;
    points += v.oxygen_sat_lt_90 ? 20 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= 65) return risk("low", "Classe I");
    if (value <= 85) return risk("low", "Classe II");
    if (value <= 105) return risk("moderate", "Classe III");
    if (value <= 125) return risk("high", "Classe IV");
    return risk("very_high", "Classe V");
  }
  return {
    score_code: "pesi",
    score_version: "1.0",
    display_name: "PESI",
    category: "Embolie pulmonaire / TVP",
    citation: "PESI",
    inputs,
    compute,
    interpret,
  };
}

function spesi() {
  const inputs = [
    intField("age", "Age", [18, 120], "patient.age"),
    boolField("cancer", "Cancer"),
    boolField("chronic_cardiopulmonary", "Maladie cardio-pulmonaire chronique"),
    boolField("heart_rate_ge_110", "FC >= 110 bpm"),
    boolField("systolic_bp_lt_100", "PAS < 100 mmHg"),
    boolField("oxygen_sat_lt_90", "SpO2 < 90 %"),
  ];
  function compute(v) {
    let points = (v.age | 0) > 80 ? 1 : 0;
    points += ["cancer", "chronic_cardiopulmonary", "heart_rate_ge_110", "systolic_bp_lt_100", "oxygen_sat_lt_90"].reduce(
      (sum, key) => sum + (v[key] ? 1 : 0),
      0,
    );
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    return value === 0 ? risk("low", "Risque bas") : risk("high", "Risque eleve");
  }
  return {
    score_code: "spesi",
    score_version: "1.0",
    display_name: "sPESI",
    category: "Embolie pulmonaire / TVP",
    citation: "sPESI",
    inputs,
    compute,
    interpret,
  };
}

function wellsScore() {
  const inputs = [
    boolField("clinical_dvt", "Signes cliniques de TVP"),
    boolField("pe_most_likely", "EP diagnostic le plus probable"),
    boolField("hr_gt_100", "FC > 100 bpm"),
    boolField("immobilization_surgery", "Immobilisation/chirurgie recente"),
    boolField("previous_dvt_pe", "ATCD TVP/EP"),
    boolField("hemoptysis", "Hemoptysie"),
    boolField("malignancy", "Cancer actif"),
  ];
  function compute(v) {
    let score = 0;
    score += v.clinical_dvt ? 3.0 : 0;
    score += v.pe_most_likely ? 3.0 : 0;
    score += v.hr_gt_100 ? 1.5 : 0;
    score += v.immobilization_surgery ? 1.5 : 0;
    score += v.previous_dvt_pe ? 1.5 : 0;
    score += v.hemoptysis ? 1.0 : 0;
    score += v.malignancy ? 1.0 : 0;
    return [score, pointsLabel(score)];
  }
  function interpret(value) {
    if (value <= 1.5) return risk("low");
    if (value <= 6) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "wells_score",
    score_version: "1.0",
    display_name: "Wells score",
    category: "Embolie pulmonaire / TVP",
    citation: "Wells PE",
    inputs,
    compute,
    interpret,
  };
}

function genevaScore() {
  const inputs = [
    intField("age", "Age", [18, 120], "patient.age"),
    boolField("previous_dvt_pe", "ATCD TVP/EP"),
    boolField("surgery_fracture_1m", "Chirurgie/fracture < 1 mois"),
    boolField("active_malignancy", "Cancer actif"),
    boolField("unilateral_lower_limb_pain", "Douleur unilaterale MI"),
    boolField("hemoptysis", "Hemoptysie"),
    intField("heart_rate", "Frequence cardiaque (bpm)", [20, 250], "vital_signs.latest.heart_rate"),
    boolField("pain_palpation_unilateral_edema", "Douleur palpation + oedeme unilateral"),
  ];
  function compute(v) {
    const hr = v.heart_rate | 0;
    let points = (v.age | 0) > 65 ? 1 : 0;
    points += v.previous_dvt_pe ? 3 : 0;
    points += v.surgery_fracture_1m ? 2 : 0;
    points += v.active_malignancy ? 2 : 0;
    points += v.unilateral_lower_limb_pain ? 3 : 0;
    points += v.hemoptysis ? 2 : 0;
    points += hr >= 95 ? 5 : hr >= 75 ? 3 : 0;
    points += v.pain_palpation_unilateral_edema ? 4 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= 3) return risk("low");
    if (value <= 10) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "geneva_score",
    score_version: "1.0",
    display_name: "Geneva score",
    category: "Embolie pulmonaire / TVP",
    citation: "Revised Geneva",
    inputs,
    compute,
    interpret,
  };
}

function wellsTvp() {
  const inputs = [
    boolField("active_cancer", "Cancer actif"),
    boolField("paralysis_immobilization", "Paralysie / immobilisation MI"),
    boolField("bedridden_surgery", "Alitement > 3 j ou chirurgie recente"),
    boolField("localized_tenderness", "Douleur trajet veineux profond"),
    boolField("entire_leg_swollen", "Jambe entiere gonflee"),
    boolField("calf_swelling", "Mollet > 3 cm vs cote oppose"),
    boolField("pitting_edema", "Oedeme prenant le godet"),
    boolField("collateral_veins", "Veines superficielles collaterales"),
    boolField("previous_dvt", "ATCD TVP"),
    boolField("alternative_diagnosis", "Diagnostic alternatif aussi probable"),
  ];
  function compute(v) {
    const positive = [
      "active_cancer",
      "paralysis_immobilization",
      "bedridden_surgery",
      "localized_tenderness",
      "entire_leg_swollen",
      "calf_swelling",
      "pitting_edema",
      "collateral_veins",
      "previous_dvt",
    ];
    const points = positive.reduce((sum, key) => sum + (v[key] ? 1 : 0), 0) - (v.alternative_diagnosis ? 2 : 0);
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= 0) return risk("low");
    if (value <= 2) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "wells_tvp",
    score_version: "1.0",
    display_name: "Wells TVP",
    category: "Embolie pulmonaire / TVP",
    citation: "Wells DVT",
    inputs,
    compute,
    interpret,
  };
}

function villaltaScore() {
  const fields = [
    ["pain", "Douleur"],
    ["cramps", "Crampes"],
    ["heaviness", "Lourdeur"],
    ["paresthesia", "Paresthesies"],
    ["pruritus", "Prurit"],
    ["pretibial_edema", "Oedeme pretibial"],
    ["skin_induration", "Induration cutanee"],
    ["hyperpigmentation", "Hyperpigmentation"],
    ["redness", "Rougeur"],
    ["venous_ectasia", "Ectasie veineuse"],
    ["calf_compression_pain", "Douleur compression mollet"],
  ];
  const inputs = fields.map(([key, label]) => intField(key, `${label} (0-3)`, [0, 3]));
  inputs.push(boolField("venous_ulcer", "Ulcere veineux"));
  function compute(v) {
    const total = fields.reduce((sum, [key]) => sum + (v[key] | 0), 0);
    return [total, pointsLabel(total)];
  }
  function interpret(value, v) {
    if (v.venous_ulcer || value >= 15) return risk("very_high", "Syndrome post-thrombotique severe");
    if (value >= 10) return risk("high", "Syndrome post-thrombotique modere");
    if (value >= 5) return risk("moderate", "Syndrome post-thrombotique leger");
    return risk("low", "Absent");
  }
  return {
    score_code: "villalta_score",
    score_version: "1.0",
    display_name: "Villalta score",
    category: "Embolie pulmonaire / TVP",
    citation: "Villalta",
    inputs,
    compute,
    interpret,
  };
}

const EUROSCORE_II_COEFS = {
  intercept: -5.324537,
  age_per_year_over_60: 0.0285181,
  female: 0.2196434,
  extracardiac_arteriopathy: 0.5360268,
  poor_mobility: 0.2407181,
  previous_cardiac_surgery: 1.118599,
  chronic_lung_disease: 0.1886564,
  active_endocarditis: 0.6194522,
  critical_preoperative_state: 1.086517,
  diabetes_on_insulin: 0.3542749,
  ccs_class_4: 0.2226147,
  recent_mi: 0.1528943,
  pulmonary_hypertension: 0.1788899,
  surgery_on_thoracic_aorta: 0.6527205,
  nyha_class: { I: 0.0, II: 0.1070545, III: 0.2958358, IV: 0.5597929 },
  lv_function: { good: 0.0, moderate: 0.3150652, poor: 0.8084096, very_poor: 0.9346919 },
  urgency: { elective: 0.0, urgent: 0.3174673, emergency: 0.7039121, salvage: 1.362947 },
  weight_of_intervention: { isolated_cabg: 0.0, single_non_cabg: 0.0062118, two_procedures: 0.5521478, three_procedures: 0.9724533 },
};

function euroscoreIi() {
  const inputs = [
    intField("age", "Age", [18, 110], "patient.age"),
    enumField("sex", "Sexe", ["M", "F"], "patient.sexe"),
    boolField("extracardiac_arteriopathy", "Arteriopathie extracardiaque"),
    boolField("poor_mobility", "Mobilite reduite"),
    boolField("previous_cardiac_surgery", "ATCD chirurgie cardiaque"),
    boolField("chronic_lung_disease", "Pneumopathie chronique"),
    boolField("active_endocarditis", "Endocardite active"),
    boolField("critical_preoperative_state", "Etat preoperatoire critique"),
    boolField("diabetes_on_insulin", "Diabete insulino-traite"),
    boolField("recent_mi", "IDM recent (< 90 j)"),
    boolField("pulmonary_hypertension", "Hypertension pulmonaire"),
    boolField("ccs_class_4", "Classe CCS 4"),
    boolField("surgery_on_thoracic_aorta", "Chirurgie aorte thoracique"),
    enumField("nyha_class", "Classe NYHA", ["I", "II", "III", "IV"]),
    enumField("lv_function", "Fonction VG", ["good", "moderate", "poor", "very_poor"]),
    enumField("urgency", "Urgence", ["elective", "urgent", "emergency", "salvage"]),
    enumField("weight_of_intervention", "Poids de l'intervention", ["isolated_cabg", "single_non_cabg", "two_procedures", "three_procedures"]),
  ];
  const boolKeys = [
    "extracardiac_arteriopathy",
    "poor_mobility",
    "previous_cardiac_surgery",
    "chronic_lung_disease",
    "active_endocarditis",
    "critical_preoperative_state",
    "diabetes_on_insulin",
    "recent_mi",
    "pulmonary_hypertension",
    "ccs_class_4",
    "surgery_on_thoracic_aorta",
  ];
  function compute(v) {
    const c = EUROSCORE_II_COEFS;
    let y = c.intercept + c.age_per_year_over_60 * (Math.max(v.age | 0, 60) - 59);
    y += v.sex === "F" ? c.female : 0;
    for (const key of boolKeys) y += v[key] ? c[key] : 0;
    y += c.nyha_class[v.nyha_class];
    y += c.lv_function[v.lv_function];
    y += c.urgency[v.urgency];
    y += c.weight_of_intervention[v.weight_of_intervention];
    const riskValue = (Math.exp(y) / (1.0 + Math.exp(y))) * 100.0;
    return [riskValue, pctLabel(riskValue, 2)];
  }
  function interpret(value) {
    if (value < 2) return risk("low");
    if (value < 5) return risk("moderate");
    if (value < 10) return risk("high");
    return risk("very_high");
  }
  return {
    score_code: "euroscore_ii",
    score_version: "1.0",
    display_name: "EuroSCORE II",
    category: "Chirurgie / perioperatoire",
    citation: "Nashef 2012",
    inputs,
    compute,
    interpret,
  };
}

function syntaxScore() {
  const inputs = [floatField("score_value", "Score SYNTAX", [0.0, 100.0])];
  function compute(v) {
    const value = Number(v.score_value);
    return [value, pointsLabel(value)];
  }
  function interpret(value) {
    if (value <= 22) return risk("low");
    if (value <= 32) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "syntax_score",
    score_version: "1.0",
    display_name: "SYNTAX score",
    category: "Syndromes coronaires",
    citation: "SYNTAX",
    inputs,
    compute,
    interpret,
  };
}

function preciseDapt() {
  const inputs = [intField("score_value", "Score PRECISE-DAPT", [0, 100])];
  function compute(v) {
    return [v.score_value, pointsLabel(v.score_value)];
  }
  function interpret(value) {
    if (value < 25) return risk("low", "Risque hemorragique non eleve");
    return risk("high", "Risque hemorragique eleve");
  }
  return {
    score_code: "precise_dapt",
    score_version: "1.0",
    display_name: "PRECISE-DAPT",
    category: "Thrombo-embolie / anticoagulation",
    citation: "PRECISE-DAPT",
    inputs,
    compute,
    interpret,
  };
}

function daptScore() {
  const inputs = [
    enumField("age_group", "Age", ["lt_65", "65_74", "ge_75"]),
    boolField("current_smoker", "Tabagisme actif"),
    boolField("diabetes", "Diabete", "cardio_profile.diabetes"),
    boolField("mi_at_presentation", "IDM a la presentation"),
    boolField("prior_pci_mi", "ATCD PCI ou IDM"),
    boolField("stent_diameter_lt_3", "Diametre stent < 3 mm"),
    boolField("paclitaxel_stent", "Stent au paclitaxel"),
    boolField("chf_lvef_lt_30", "IC ou FEVG < 30 %"),
    boolField("vein_graft_stent", "Stent sur greffon veineux"),
  ];
  function compute(v) {
    let points = { lt_65: 0, "65_74": -1, ge_75: -2 }[v.age_group];
    for (const key of ["current_smoker", "diabetes", "mi_at_presentation", "prior_pci_mi", "stent_diameter_lt_3", "paclitaxel_stent"]) {
      points += v[key] ? 1 : 0;
    }
    points += v.chf_lvef_lt_30 ? 2 : 0;
    points += v.vein_graft_stent ? 2 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value < 2) return risk("moderate", "Benefice prolonge faible");
    return risk("high", "Benefice ischemique potentiel");
  }
  return {
    score_code: "dapt_score",
    score_version: "1.0",
    display_name: "DAPT score",
    category: "Thrombo-embolie / anticoagulation",
    citation: "DAPT",
    inputs,
    compute,
    interpret,
  };
}

function nihss() {
  const fields = [
    ["loc", "Vigilance", 0, 3],
    ["loc_questions", "Questions LOC", 0, 2],
    ["loc_commands", "Commandes LOC", 0, 2],
    ["gaze", "Oculomotricite", 0, 2],
    ["visual", "Champ visuel", 0, 3],
    ["facial_palsy", "Paralysie faciale", 0, 3],
    ["motor_arm_left", "Motricite bras gauche", 0, 4],
    ["motor_arm_right", "Motricite bras droit", 0, 4],
    ["motor_leg_left", "Motricite jambe gauche", 0, 4],
    ["motor_leg_right", "Motricite jambe droite", 0, 4],
    ["limb_ataxia", "Ataxie des membres", 0, 2],
    ["sensory", "Sensibilite", 0, 2],
    ["language", "Langage", 0, 3],
    ["dysarthria", "Dysarthrie", 0, 2],
    ["extinction", "Extinction / inattention", 0, 2],
  ];
  const inputs = fields.map(([key, label, lo, hi]) => intField(key, `${label} (${lo}-${hi})`, [lo, hi]));
  function compute(v) {
    const total = fields.reduce((sum, [key]) => sum + (v[key] | 0), 0);
    return [total, pointsLabel(total)];
  }
  function interpret(value) {
    if (value === 0) return risk("low", "Pas de deficit");
    if (value <= 4) return risk("low", "AVC mineur");
    if (value <= 15) return risk("moderate", "AVC modere");
    if (value <= 20) return risk("high", "AVC modere a severe");
    return risk("very_high", "AVC severe");
  }
  return {
    score_code: "nihss",
    score_version: "1.0",
    display_name: "NIHSS",
    category: "Syncope / neurologie",
    citation: "NIHSS",
    inputs,
    compute,
    interpret,
  };
}

function abcd2() {
  const inputs = [
    boolField("age_ge_60", "Age >= 60 ans"),
    boolField("bp_ge_140_90", "PA >= 140/90 mmHg"),
    enumField("clinical_features", "Clinique", ["unilateral_weakness", "speech_no_weakness", "other"]),
    enumField("duration", "Duree", ["lt_10", "10_59", "ge_60"]),
    boolField("diabetes", "Diabete", "cardio_profile.diabetes"),
  ];
  function compute(v) {
    let points = v.age_ge_60 ? 1 : 0;
    points += v.bp_ge_140_90 ? 1 : 0;
    points += { unilateral_weakness: 2, speech_no_weakness: 1, other: 0 }[v.clinical_features];
    points += { lt_10: 0, "10_59": 1, ge_60: 2 }[v.duration];
    points += v.diabetes ? 1 : 0;
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value <= 3) return risk("low");
    if (value <= 5) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "abcd2",
    score_version: "1.0",
    display_name: "ABCD2",
    category: "Syncope / neurologie",
    citation: "ABCD2",
    inputs,
    compute,
    interpret,
  };
}

function heartFailureSurvivalScore() {
  const inputs = [floatField("score_value", "Heart Failure Survival Score", [0.0, 20.0])];
  function compute(v) {
    const score = Number(v.score_value);
    return [score, pointsLabel(score)];
  }
  function interpret(value) {
    if (value >= 8.10) return risk("low");
    if (value >= 7.20) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "heart_failure_survival_score",
    score_version: "1.0",
    display_name: "Heart Failure Survival Score",
    category: "Insuffisance cardiaque",
    citation: "HFSS",
    inputs,
    compute,
    interpret,
  };
}

function rcri() {
  const inputs = [
    boolField("high_risk_surgery", "Chirurgie a haut risque"),
    boolField("ischemic_heart_disease", "Cardiopathie ischemique"),
    boolField("heart_failure", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
    boolField("cerebrovascular_disease", "Maladie cerebrovasculaire"),
    boolField("insulin_therapy", "Diabete insulino-traite"),
    boolField("creatinine_gt_2", "Creatinine > 2 mg/dL"),
  ];
  function compute(v) {
    const points = ["high_risk_surgery", "ischemic_heart_disease", "heart_failure", "cerebrovascular_disease", "insulin_therapy", "creatinine_gt_2"].reduce(
      (sum, key) => sum + (v[key] ? 1 : 0),
      0,
    );
    return [points, pointsLabel(points)];
  }
  function interpret(value) {
    if (value === 0) return risk("low");
    if (value === 1) return risk("moderate");
    return risk("high");
  }
  return {
    score_code: "rcri",
    score_version: "1.0",
    display_name: "RCRI",
    category: "Chirurgie / perioperatoire",
    citation: "Lee RCRI",
    inputs,
    compute,
    interpret,
  };
}

function ccsAnginaGrade() {
  const inputs = [enumField("class", "Classe CCS", ["I", "II", "III", "IV"])];
  const values = { I: 1, II: 2, III: 3, IV: 4 };
  function compute(v) {
    return [values[v.class], `Classe ${v.class}`];
  }
  function interpret(value) {
    if (value <= 1) return risk("low", "Angor aux efforts intenses");
    if (value === 2) return risk("moderate", "Limitation legere");
    if (value === 3) return risk("high", "Limitation marquee");
    return risk("very_high", "Angor au moindre effort / repos");
  }
  return {
    score_code: "ccs_angina_grade",
    score_version: "1.0",
    display_name: "CCS angina grade",
    category: "Syndromes coronaires",
    citation: "CCS",
    inputs,
    compute,
    interpret,
  };
}

function register(definition) {
  CATALOG[definition.score_code] = definition;
}

[
  cha2ds2Va(),
  nyha(),
  killip(),
  grace(),
  timiStemiNstemi(),
  score2(),
  score2Op(),
  manualScore("score2_diabetes", "SCORE2-DIABETES", { category: "Risque cardiovasculaire", citation: "ESC SCORE2-Diabetes", valueLabel: "Risque calcule (%)", valueRange: [0, 100], unit: " %" }),
  stopBang(),
  dukeScore(),
  manualScore("prevent_2024", "PREVENT (2024)", { category: "Risque cardiovasculaire", citation: "AHA PREVENT 2024", valueLabel: "Risque calcule (%)", valueRange: [0, 100], unit: " %" }),
  dutchLipidClinicNetwork(),
  canadianSyncopeRiskScore(),
  manualScore("hcm_risk_scd", "HCM Risk-SCD", { category: "Cardiomyopathies / autres", citation: "ESC HCM Risk-SCD", valueLabel: "Risque mort subite a 5 ans (%)", valueRange: [0, 100], unit: " %" }),
  mayoClinicStaging(),
  pesi(),
  spesi(),
  wellsScore(),
  genevaScore(),
  wellsTvp(),
  villaltaScore(),
  euroscoreIi(),
  manualScore("sts_score", "STS score", { category: "Chirurgie / perioperatoire", citation: "STS", valueLabel: "Risque calcule (%)", valueRange: [0, 100], unit: " %" }),
  manualCategory("hfa_icos_score", "HFA-ICOS score", { category: "Cardio-oncologie", citation: "HFA-ICOS" }),
  syntaxScore(),
  preciseDapt(),
  daptScore(),
  nihss(),
  abcd2(),
  manualScore("seattle_heart_failure_model", "Seattle Heart Failure Model", { category: "Insuffisance cardiaque", citation: "SHFM", valueLabel: "Risque / mortalite calculee (%)", valueRange: [0, 100], unit: " %" }),
  heartFailureSurvivalScore(),
  manualScore("paradigm_hf", "PARADIGM-HF", { category: "Insuffisance cardiaque", citation: "PARADIGM-HF", valueLabel: "Score / risque calcule", valueRange: [0, 1000] }),
  manualScore("hf_action", "HF-ACTION", { category: "Insuffisance cardiaque", citation: "HF-ACTION", valueLabel: "Score / risque calcule", valueRange: [0, 1000] }),
  manualScore("guide_it", "GUIDE-IT", { category: "Insuffisance cardiaque", citation: "GUIDE-IT", valueLabel: "Score / risque calcule", valueRange: [0, 1000] }),
  rcri(),
  manualScore("aub_has2", "AUB-HAS2", { category: "Chirurgie / perioperatoire", citation: "AUB-HAS2", valueLabel: "Score AUB-HAS2", valueType: "int", valueRange: [0, 20] }),
  manualScore("aap", "AAP", { category: "Cardiomyopathies / autres", citation: "AAP", valueLabel: "Score / valeur AAP", valueRange: [0, 1000] }),
  ccsAnginaGrade(),
].forEach(register);

