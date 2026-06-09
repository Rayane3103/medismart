"""Server-side catalog for patient medical scores.

The frontend score catalog in ``src/scores/catalog.js`` mirrors this module.
FastAPI uses this file as the authority when a score is saved: incoming inputs
are validated, recomputed here, then persisted with the server result.
"""

from __future__ import annotations

import math
from typing import Any, Callable, Literal, TypedDict


SCORE2_REGION = "moderate"


class InputDef(TypedDict, total=False):
    key: str
    label: str
    type: Literal["int", "float", "bool", "enum"]
    range: tuple[float, float] | None
    options: list[str] | None
    prefill: str | None
    required: bool


class ScoreDefinition(TypedDict):
    score_code: str
    score_version: str
    display_name: str
    category: str
    citation: str
    inputs: list[InputDef]
    compute: Callable[..., Any]
    interpret: Callable[..., Any]


CATALOG: dict[str, ScoreDefinition] = {}


RISK_LABELS = {
    "low": "Risque faible",
    "moderate": "Risque modere",
    "high": "Risque eleve",
    "very_high": "Risque tres eleve",
}
RISK_OPTIONS = ["Faible", "Modere", "Eleve", "Tres eleve"]
RISK_OPTION_TO_LEVEL = {
    "Faible": "low",
    "Modere": "moderate",
    "Eleve": "high",
    "Tres eleve": "very_high",
}


def get(score_code: str) -> ScoreDefinition:
    try:
        return CATALOG[score_code]
    except KeyError as exc:
        raise KeyError(f"Score inconnu : {score_code}") from exc


def validate(definition: ScoreDefinition, inputs: dict[str, Any]) -> None:
    safe_inputs = inputs or {}
    for input_def in definition["inputs"]:
        key = input_def["key"]
        required = input_def.get("required", True)
        present = key in safe_inputs and safe_inputs[key] is not None

        if not present:
            if required:
                raise ValueError(f"Champ requis manquant : {key}")
            continue

        value = safe_inputs[key]
        declared_type = input_def["type"]

        if declared_type == "bool":
            if not isinstance(value, bool):
                raise ValueError(f"{key} type invalide")
        elif declared_type == "int":
            if isinstance(value, bool) or not isinstance(value, int):
                raise ValueError(f"{key} type invalide")
        elif declared_type == "float":
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(f"{key} type invalide")
        elif declared_type == "enum":
            if not isinstance(value, str):
                raise ValueError(f"{key} type invalide")
        else:
            raise ValueError(f"{key} type invalide")

        if declared_type in {"int", "float"}:
            rng = input_def.get("range")
            if rng is not None:
                lo, hi = rng
                if value < lo or value > hi:
                    raise ValueError(
                        f"{key} hors plage : valeur {value} en dehors de [{lo}, {hi}]"
                    )
        elif declared_type == "enum":
            options = input_def.get("options")
            if options is not None and value not in options:
                raise ValueError(f"{key} option invalide : {value}")


def compute_and_interpret(score_code: str, inputs: dict[str, Any]) -> dict[str, Any]:
    definition = get(score_code)
    validate(definition, inputs)
    result_value, result_label = definition["compute"](inputs)
    risk_level, risk_label = definition["interpret"](result_value, inputs)
    return {
        "result_value": result_value,
        "result_label": result_label,
        "risk_level": risk_level,
        "risk_label": risk_label,
    }


def _input(
    key: str,
    label: str,
    input_type: Literal["int", "float", "bool", "enum"],
    *,
    range_: tuple[float, float] | None = None,
    options: list[str] | None = None,
    prefill: str | None = None,
    required: bool = True,
) -> InputDef:
    return {
        "key": key,
        "label": label,
        "type": input_type,
        "range": range_,
        "options": options,
        "prefill": prefill,
        "required": required,
    }


def _bool(key: str, label: str, prefill: str | None = None) -> InputDef:
    return _input(key, label, "bool", prefill=prefill)


def _int(
    key: str,
    label: str,
    range_: tuple[int, int],
    prefill: str | None = None,
) -> InputDef:
    return _input(key, label, "int", range_=range_, prefill=prefill)


def _float(
    key: str,
    label: str,
    range_: tuple[float, float],
    prefill: str | None = None,
) -> InputDef:
    return _input(key, label, "float", range_=range_, prefill=prefill)


def _enum(
    key: str,
    label: str,
    options: list[str],
    prefill: str | None = None,
) -> InputDef:
    return _input(key, label, "enum", options=options, prefill=prefill)


def _points_label(points: int | float) -> str:
    if isinstance(points, float) and not points.is_integer():
        return f"{points:.1f} points"
    n = int(points)
    return f"{n} point" + ("" if n == 1 else "s")


def _pct_label(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f} %"


def _risk(level: str, label: str | None = None) -> tuple[str, str]:
    return level, label or RISK_LABELS.get(level, "Risque non classe")


def _manual_score(
    score_code: str,
    display_name: str,
    *,
    category: str,
    citation: str,
    value_label: str = "Score calcule / valeur",
    value_type: Literal["int", "float"] = "float",
    value_range: tuple[float, float] = (0.0, 100.0),
    unit: str = "",
) -> ScoreDefinition:
    value_input = (
        _int("score_value", value_label, (int(value_range[0]), int(value_range[1])))
        if value_type == "int"
        else _float("score_value", value_label, value_range)
    )
    inputs = [
        value_input,
        _enum("risk_category", "Categorie clinique", RISK_OPTIONS),
    ]

    def compute(values: dict[str, Any]) -> tuple[float, str]:
        value = values["score_value"]
        label = f"{value:g}{unit}" if isinstance(value, float) else f"{value}{unit}"
        return value, label

    def interpret(_value: float, values: dict[str, Any]) -> tuple[str, str]:
        level = RISK_OPTION_TO_LEVEL[values["risk_category"]]
        return _risk(level)

    return {
        "score_code": score_code,
        "score_version": "1.0",
        "display_name": display_name,
        "category": category,
        "citation": citation,
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _manual_category(
    score_code: str,
    display_name: str,
    *,
    category: str,
    citation: str,
) -> ScoreDefinition:
    inputs = [_enum("risk_category", "Categorie clinique", RISK_OPTIONS)]

    def compute(values: dict[str, Any]) -> tuple[int, str]:
        label = values["risk_category"]
        return RISK_OPTIONS.index(label), label

    def interpret(_value: float, values: dict[str, Any]) -> tuple[str, str]:
        level = RISK_OPTION_TO_LEVEL[values["risk_category"]]
        return _risk(level)

    return {
        "score_code": score_code,
        "score_version": "1.0",
        "display_name": display_name,
        "category": category,
        "citation": citation,
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _cha2ds2_va() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (0, 120), "patient.age"),
        _bool("chf", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
        _bool("hypertension", "Hypertension arterielle", "cardio_profile.hypertension"),
        _bool("diabetes", "Diabete", "cardio_profile.diabetes"),
        _bool("stroke_tia", "AVC / AIT anterieur", "cardio_profile.previous_stroke"),
        _bool("vascular_disease", "Maladie vasculaire", "cardio_profile.vascular_disease"),
    ]

    def compute(values: dict[str, Any]) -> tuple[int, str]:
        age = int(values["age"])
        points = (
            (1 if values["chf"] else 0)
            + (1 if values["hypertension"] else 0)
            + (2 if age >= 75 else (1 if age >= 65 else 0))
            + (1 if values["diabetes"] else 0)
            + (2 if values["stroke_tia"] else 0)
            + (1 if values["vascular_disease"] else 0)
        )
        return points, _points_label(points)

    def interpret(value: float, _inputs: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 0:
            return _risk("low")
        if points == 1:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "cha2ds2_va",
        "score_version": "1.0",
        "display_name": "CHA2DS2-VA",
        "category": "Thrombo-embolie / anticoagulation",
        "citation": "ESC AF 2024",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _nyha() -> ScoreDefinition:
    inputs = [_enum("class", "Classe fonctionnelle", ["I", "II", "III", "IV"])]
    values = {"I": 1, "II": 2, "III": 3, "IV": 4}

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        cls = v["class"]
        return values[cls], f"Classe {cls}"

    def interpret(value: float, _inputs: dict[str, Any]) -> tuple[str, str]:
        rank = int(value)
        if rank <= 1:
            return _risk("low", "Aucune limitation")
        if rank == 2:
            return _risk("moderate", "Limitation legere")
        if rank == 3:
            return _risk("high", "Limitation marquee")
        return _risk("very_high", "Symptomes au repos")

    return {
        "score_code": "nyha",
        "score_version": "1.0",
        "display_name": "NYHA",
        "category": "Insuffisance cardiaque",
        "citation": "NYHA",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _killip() -> ScoreDefinition:
    inputs = [_enum("class", "Classe Killip", ["I", "II", "III", "IV"])]
    values = {"I": 1, "II": 2, "III": 3, "IV": 4}
    labels = {
        1: "Pas d'insuffisance cardiaque",
        2: "Rales / galop / congestion",
        3: "Oedeme pulmonaire",
        4: "Choc cardiogenique",
    }

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        rank = values[v["class"]]
        return rank, f"Killip {v['class']}"

    def interpret(value: float, _inputs: dict[str, Any]) -> tuple[str, str]:
        rank = int(value)
        if rank == 1:
            return _risk("low", labels[rank])
        if rank == 2:
            return _risk("moderate", labels[rank])
        if rank == 3:
            return _risk("high", labels[rank])
        return _risk("very_high", labels[rank])

    return {
        "score_code": "killip",
        "score_version": "1.0",
        "display_name": "Killip",
        "category": "Syndromes coronaires",
        "citation": "Killip-Kimball",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


_GRACE_AGE_PTS = [(30, 0), (40, 8), (50, 25), (60, 41), (70, 58), (80, 75), (90, 91)]
_GRACE_HR_PTS = [(50, 0), (70, 3), (90, 9), (110, 15), (150, 24), (200, 38)]
_GRACE_SBP_PTS = [(80, 58), (100, 53), (120, 43), (140, 34), (160, 24), (200, 10)]
_GRACE_CREAT_PTS = [(0.40, 1), (0.80, 4), (1.20, 7), (1.60, 10), (2.00, 13), (4.00, 21)]
_GRACE_KILLIP_PTS = {"I": 0, "II": 20, "III": 39, "IV": 59}
_GRACE_MORTALITY = [
    (60, 0.2), (70, 0.3), (80, 0.4), (90, 0.6), (100, 0.8),
    (110, 1.1), (120, 1.6), (130, 2.1), (140, 2.9), (150, 3.9),
    (160, 5.4), (170, 7.3), (180, 9.8), (190, 13.0), (200, 18.0),
    (210, 23.0), (220, 29.0), (230, 35.0), (240, 43.0), (250, 52.0),
]


def _tier_points(value: float, tiers: list[tuple[float, int]], default: int) -> int:
    for upper, points in tiers:
        if value < upper:
            return points
    return default


def _grace_total(values: dict[str, Any]) -> int:
    return (
        _tier_points(int(values["age"]), _GRACE_AGE_PTS, 100)
        + _tier_points(int(values["heart_rate"]), _GRACE_HR_PTS, 46)
        + _tier_points(int(values["systolic_bp"]), _GRACE_SBP_PTS, 0)
        + _tier_points(float(values["creatinine"]), _GRACE_CREAT_PTS, 28)
        + _GRACE_KILLIP_PTS[values["killip_class"]]
        + (39 if values["cardiac_arrest"] else 0)
        + (28 if values["st_deviation"] else 0)
        + (14 if values["elevated_markers"] else 0)
    )


def _grace_mortality(total: int) -> float:
    if total <= _GRACE_MORTALITY[0][0]:
        return _GRACE_MORTALITY[0][1]
    selected = _GRACE_MORTALITY[0][1]
    for threshold, pct in _GRACE_MORTALITY:
        if total >= threshold:
            selected = pct
        else:
            break
    return selected


def _grace() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (18, 120), "patient.age"),
        _int("heart_rate", "Frequence cardiaque (bpm)", (20, 250), "vital_signs.latest.heart_rate"),
        _int("systolic_bp", "PA systolique (mmHg)", (50, 260), "vital_signs.latest.systolic_bp"),
        _float("creatinine", "Creatinine (mg/dL)", (0.1, 15.0), "lab_results.latest.creatinine"),
        _enum("killip_class", "Classe Killip", ["I", "II", "III", "IV"]),
        _bool("cardiac_arrest", "Arret cardiaque a l'admission"),
        _bool("st_deviation", "Deviation du segment ST"),
        _bool("elevated_markers", "Marqueurs cardiaques eleves"),
    ]

    def compute(values: dict[str, Any]) -> tuple[float, str]:
        mortality = _grace_mortality(_grace_total(values))
        return mortality, _pct_label(mortality)

    def interpret(_value: float, values: dict[str, Any]) -> tuple[str, str]:
        total = _grace_total(values)
        if total <= 108:
            return _risk("low", "Risque faible (< 1 %)")
        if total <= 140:
            return _risk("moderate", "Risque intermediaire (1-3 %)")
        return _risk("high", "Risque eleve (> 3 %)")

    return {
        "score_code": "grace",
        "score_version": "1.0",
        "display_name": "GRACE",
        "category": "Syndromes coronaires",
        "citation": "GRACE / ESC NSTE-ACS",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _timi_stemi_nstemi() -> ScoreDefinition:
    inputs = [
        _enum("presentation", "Presentation", ["STEMI", "NSTEMI"]),
        _int("age", "Age", (18, 120), "patient.age"),
        _bool("risk_factors_3", "NSTEMI: >= 3 facteurs de risque CV"),
        _bool("known_cad", "NSTEMI: stenose coronaire >= 50 % connue"),
        _bool("aspirin_7d", "NSTEMI: aspirine dans les 7 derniers jours"),
        _bool("severe_angina", "NSTEMI: angor severe recent"),
        _bool("st_change", "NSTEMI: deviation ST >= 0,5 mm"),
        _bool("elevated_markers", "NSTEMI: marqueurs cardiaques eleves"),
        _bool("diabetes_htn_angina", "STEMI: diabete / HTA / angor"),
        _bool("sbp_lt_100", "STEMI: PAS < 100 mmHg"),
        _bool("hr_gt_100", "STEMI: FC > 100 bpm"),
        _bool("killip_ii_iv", "STEMI: Killip II-IV"),
        _bool("weight_lt_67", "STEMI: poids < 67 kg"),
        _bool("anterior_stemi_lbbb", "STEMI: infarctus anterieur ou BBG"),
        _bool("time_gt_4h", "STEMI: delai traitement > 4 h"),
    ]

    def compute(values: dict[str, Any]) -> tuple[int, str]:
        age = int(values["age"])
        if values["presentation"] == "NSTEMI":
            keys = [
                "risk_factors_3",
                "known_cad",
                "aspirin_7d",
                "severe_angina",
                "st_change",
                "elevated_markers",
            ]
            points = (1 if age >= 65 else 0) + sum(1 for k in keys if values[k])
        else:
            points = 3 if age >= 75 else (2 if age >= 65 else 0)
            points += 1 if values["diabetes_htn_angina"] else 0
            points += 3 if values["sbp_lt_100"] else 0
            points += 2 if values["hr_gt_100"] else 0
            points += 2 if values["killip_ii_iv"] else 0
            points += 1 if values["weight_lt_67"] else 0
            points += 1 if values["anterior_stemi_lbbb"] else 0
            points += 1 if values["time_gt_4h"] else 0
        return points, f"{values['presentation']} - {_points_label(points)}"

    def interpret(value: float, values: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if values["presentation"] == "NSTEMI":
            if points <= 2:
                return _risk("low")
            if points <= 4:
                return _risk("moderate")
            return _risk("high")
        if points <= 3:
            return _risk("low")
        if points <= 6:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "timi_stemi_nstemi",
        "score_version": "1.0",
        "display_name": "TIMI STEMI/NSTEMI",
        "category": "Syndromes coronaires",
        "citation": "TIMI",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


_SCORE2_COEFS = {
    "moderate": {
        "M": {
            "beta_age": 0.3742,
            "beta_sbp": 0.2777,
            "beta_chol": 0.1458,
            "beta_hdl": -0.2698,
            "beta_smoking": 0.6012,
            "S_10": 0.9605,
            "scale1": -0.5699,
            "scale2": 0.7476,
        },
        "F": {
            "beta_age": 0.4648,
            "beta_sbp": 0.3131,
            "beta_chol": 0.1002,
            "beta_hdl": -0.2606,
            "beta_smoking": 0.7744,
            "S_10": 0.9776,
            "scale1": -0.7380,
            "scale2": 0.8009,
        },
    }
}

_SCORE2_OP_COEFS = {
    "moderate": {
        "M": {
            "beta_age": 0.0634,
            "beta_sbp": 0.0093,
            "beta_chol": 0.0850,
            "beta_hdl": -0.3531,
            "beta_smoking": 0.5400,
            "S_10": 0.7576,
            "scale1": -0.34,
            "scale2": 1.0,
        },
        "F": {
            "beta_age": 0.0789,
            "beta_sbp": 0.0102,
            "beta_chol": 0.0438,
            "beta_hdl": -0.2073,
            "beta_smoking": 0.6532,
            "S_10": 0.8082,
            "scale1": -0.52,
            "scale2": 1.0,
        },
    }
}


def _score2_risk_pct(
    coefs: dict[str, float],
    age: float,
    smoking: bool,
    sbp: float,
    chol: float,
    hdl: float,
) -> float:
    lp = (
        coefs["beta_age"] * (age - 60.0)
        + coefs["beta_sbp"] * ((sbp - 120.0) / 20.0)
        + coefs["beta_chol"] * (chol - 6.0)
        + coefs["beta_hdl"] * (hdl - 1.3)
        + coefs["beta_smoking"] * (1.0 if smoking else 0.0)
    )
    risk_uncalibrated = 1.0 - coefs["S_10"] ** math.exp(lp)
    risk_uncalibrated = min(max(risk_uncalibrated, 1e-12), 1.0 - 1e-12)
    risk_calibrated = 1.0 - math.exp(
        -math.exp(
            coefs["scale1"]
            + coefs["scale2"] * math.log(-math.log(1.0 - risk_uncalibrated))
        )
    )
    return risk_calibrated * 100.0


def _score2_inputs(age_range: tuple[int, int]) -> list[InputDef]:
    return [
        _int("age", "Age", age_range, "patient.age"),
        _enum("sex", "Sexe", ["M", "F"], "patient.sexe"),
        _bool("smoking", "Tabagisme actuel", "cardio_profile.smoking"),
        _int("systolic_bp", "PA systolique (mmHg)", (100, 200), "vital_signs.latest.systolic_bp"),
        _float("total_cholesterol", "Cholesterol total (mmol/L)", (3.0, 8.0), "lab_results.latest.total_cholesterol"),
        _float("hdl", "HDL (mmol/L)", (0.5, 3.5), "lab_results.latest.hdl"),
    ]


def _score2() -> ScoreDefinition:
    inputs = _score2_inputs((40, 69))

    def compute(values: dict[str, Any]) -> tuple[float, str]:
        coefs = _SCORE2_COEFS[SCORE2_REGION][values["sex"]]
        risk = _score2_risk_pct(
            coefs,
            float(values["age"]),
            bool(values["smoking"]),
            float(values["systolic_bp"]),
            float(values["total_cholesterol"]),
            float(values["hdl"]),
        )
        return risk, _pct_label(risk)

    def interpret(value: float, values: dict[str, Any]) -> tuple[str, str]:
        if int(values["age"]) < 50:
            if value < 2.5:
                return _risk("low", "Risque faible a modere")
            if value < 7.5:
                return _risk("high")
            return _risk("very_high")
        if value < 5.0:
            return _risk("low", "Risque faible a modere")
        if value < 10.0:
            return _risk("high")
        return _risk("very_high")

    return {
        "score_code": "score2",
        "score_version": "1.0",
        "display_name": "SCORE2",
        "category": "Risque cardiovasculaire",
        "citation": "ESC SCORE2 2021",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _score2_op() -> ScoreDefinition:
    inputs = _score2_inputs((70, 89))

    def compute(values: dict[str, Any]) -> tuple[float, str]:
        coefs = _SCORE2_OP_COEFS[SCORE2_REGION][values["sex"]]
        risk = _score2_risk_pct(
            coefs,
            float(values["age"]),
            bool(values["smoking"]),
            float(values["systolic_bp"]),
            float(values["total_cholesterol"]),
            float(values["hdl"]),
        )
        return risk, _pct_label(risk)

    def interpret(value: float, _values: dict[str, Any]) -> tuple[str, str]:
        if value < 7.5:
            return _risk("low", "Risque faible a modere")
        if value < 15.0:
            return _risk("high")
        return _risk("very_high")

    return {
        "score_code": "score2_op",
        "score_version": "1.0",
        "display_name": "SCORE2-OP",
        "category": "Risque cardiovasculaire",
        "citation": "ESC SCORE2-OP 2021",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _stop_bang() -> ScoreDefinition:
    inputs = [
        _bool("snoring", "Ronflement fort"),
        _bool("tired", "Fatigue / somnolence diurne"),
        _bool("observed_apnea", "Apnees observees"),
        _bool("hypertension", "HTA", "cardio_profile.hypertension"),
        _float("bmi", "IMC (kg/m2)", (10.0, 80.0)),
        _int("age", "Age", (0, 120), "patient.age"),
        _float("neck_cm", "Tour de cou (cm)", (20.0, 80.0)),
        _enum("sex", "Sexe", ["M", "F"], "patient.sexe"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = sum(1 for k in ["snoring", "tired", "observed_apnea", "hypertension"] if v[k])
        points += 1 if float(v["bmi"]) > 35 else 0
        points += 1 if int(v["age"]) > 50 else 0
        points += 1 if float(v["neck_cm"]) > 40 else 0
        points += 1 if v["sex"] == "M" else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 2:
            return _risk("low")
        if points <= 4:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "stop_bang",
        "score_version": "1.0",
        "display_name": "STOP-BANG",
        "category": "Respiratoire / sommeil",
        "citation": "STOP-Bang",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _duke_score() -> ScoreDefinition:
    inputs = [
        _float("exercise_minutes", "Duree d'effort (minutes)", (0.0, 30.0)),
        _float("st_deviation_mm", "Deviation ST maximale (mm)", (0.0, 20.0)),
        _enum("angina", "Angor pendant le test", ["none", "non_limiting", "exercise_limiting"]),
    ]
    angina_index = {"none": 0, "non_limiting": 1, "exercise_limiting": 2}

    def compute(v: dict[str, Any]) -> tuple[float, str]:
        score = float(v["exercise_minutes"]) - 5.0 * float(v["st_deviation_mm"]) - 4.0 * angina_index[v["angina"]]
        return score, _points_label(score)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value >= 5:
            return _risk("low")
        if value >= -10:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "duke_score",
        "score_version": "1.0",
        "display_name": "Duke score",
        "category": "Risque cardiovasculaire",
        "citation": "Duke treadmill score",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _dutch_lipid_clinic_network() -> ScoreDefinition:
    inputs = [
        _bool("family_premature_cvd_or_high_ldl", "ATCD familial CV precoce ou LDL eleve"),
        _bool("family_tendon_xanthoma_child", "Xanthomes tendineux familiaux / enfant LDL eleve"),
        _bool("premature_cad", "Coronaropathie precoce personnelle"),
        _bool("premature_cerebral_pvd", "AVC / arteriopathie precoce personnelle"),
        _bool("tendon_xanthomas", "Xanthomes tendineux"),
        _bool("corneal_arcus_under_45", "Arc corneen avant 45 ans"),
        _enum("ldl_category", "LDL-C", ["lt_155", "155_189", "190_249", "250_329", "330_plus"]),
        _bool("pathogenic_mutation", "Mutation genetique causale"),
    ]
    ldl_points = {"lt_155": 0, "155_189": 1, "190_249": 3, "250_329": 5, "330_plus": 8}

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = 0
        points += 1 if v["family_premature_cvd_or_high_ldl"] else 0
        points += 2 if v["family_tendon_xanthoma_child"] else 0
        points += 2 if v["premature_cad"] else 0
        points += 1 if v["premature_cerebral_pvd"] else 0
        points += 6 if v["tendon_xanthomas"] else 0
        points += 4 if v["corneal_arcus_under_45"] else 0
        points += ldl_points[v["ldl_category"]]
        points += 8 if v["pathogenic_mutation"] else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points < 3:
            return _risk("low", "Hypercholesterolemie familiale improbable")
        if points <= 5:
            return _risk("moderate", "Hypercholesterolemie familiale possible")
        if points <= 8:
            return _risk("high", "Hypercholesterolemie familiale probable")
        return _risk("very_high", "Hypercholesterolemie familiale certaine")

    return {
        "score_code": "dutch_lipid_clinic_network",
        "score_version": "1.0",
        "display_name": "Dutch Lipid Clinic Network Score",
        "category": "Risque cardiovasculaire",
        "citation": "DLCN",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _canadian_syncope_risk_score() -> ScoreDefinition:
    inputs = [
        _bool("predisposition_vasovagal", "Predisposition vasovagale"),
        _bool("heart_disease_history", "Antecedent de cardiopathie"),
        _bool("sbp_extreme", "PAS < 90 ou > 180 mmHg"),
        _bool("troponin_elevated", "Troponine elevee"),
        _bool("abnormal_qrs_axis", "Axe QRS anormal"),
        _bool("qrs_duration_gt_130", "QRS > 130 ms"),
        _bool("qtc_gt_480", "QTc > 480 ms"),
        _enum("ed_diagnosis", "Diagnostic aux urgences", ["vasovagal", "cardiac", "other"]),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = 0
        points -= 1 if v["predisposition_vasovagal"] else 0
        points += 1 if v["heart_disease_history"] else 0
        points += 2 if v["sbp_extreme"] else 0
        points += 2 if v["troponin_elevated"] else 0
        points += 1 if v["abnormal_qrs_axis"] else 0
        points += 1 if v["qrs_duration_gt_130"] else 0
        points += 2 if v["qtc_gt_480"] else 0
        points += {"vasovagal": -2, "cardiac": 2, "other": 0}[v["ed_diagnosis"]]
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= -2:
            return _risk("low", "Risque tres faible")
        if points <= 0:
            return _risk("low")
        if points <= 3:
            return _risk("moderate")
        if points <= 5:
            return _risk("high")
        return _risk("very_high")

    return {
        "score_code": "canadian_syncope_risk",
        "score_version": "1.0",
        "display_name": "Canadian Syncope Risk Score",
        "category": "Syncope / neurologie",
        "citation": "CSRS",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _mayo_clinic_staging() -> ScoreDefinition:
    inputs = [_enum("stage", "Stade Mayo", ["I", "II", "III", "IV"])]
    values = {"I": 1, "II": 2, "III": 3, "IV": 4}

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        return values[v["stage"]], f"Stade {v['stage']}"

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value <= 1:
            return _risk("low")
        if value == 2:
            return _risk("moderate")
        if value == 3:
            return _risk("high")
        return _risk("very_high")

    return {
        "score_code": "mayo_clinic_staging",
        "score_version": "1.0",
        "display_name": "Mayo Clinic staging",
        "category": "Cardiomyopathies / autres",
        "citation": "Mayo Clinic staging",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _pesi() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (18, 120), "patient.age"),
        _enum("sex", "Sexe", ["M", "F"], "patient.sexe"),
        _bool("cancer", "Cancer"),
        _bool("heart_failure", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
        _bool("chronic_lung_disease", "Maladie pulmonaire chronique"),
        _bool("heart_rate_ge_110", "FC >= 110 bpm"),
        _bool("systolic_bp_lt_100", "PAS < 100 mmHg"),
        _bool("respiratory_rate_ge_30", "FR >= 30/min"),
        _bool("temperature_lt_36", "Temperature < 36 C"),
        _bool("altered_mental_status", "Alteration de l'etat mental"),
        _bool("oxygen_sat_lt_90", "SpO2 < 90 %"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = int(v["age"])
        points += 10 if v["sex"] == "M" else 0
        points += 30 if v["cancer"] else 0
        points += 10 if v["heart_failure"] else 0
        points += 10 if v["chronic_lung_disease"] else 0
        points += 20 if v["heart_rate_ge_110"] else 0
        points += 30 if v["systolic_bp_lt_100"] else 0
        points += 20 if v["respiratory_rate_ge_30"] else 0
        points += 20 if v["temperature_lt_36"] else 0
        points += 60 if v["altered_mental_status"] else 0
        points += 20 if v["oxygen_sat_lt_90"] else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 65:
            return _risk("low", "Classe I")
        if points <= 85:
            return _risk("low", "Classe II")
        if points <= 105:
            return _risk("moderate", "Classe III")
        if points <= 125:
            return _risk("high", "Classe IV")
        return _risk("very_high", "Classe V")

    return {
        "score_code": "pesi",
        "score_version": "1.0",
        "display_name": "PESI",
        "category": "Embolie pulmonaire / TVP",
        "citation": "PESI",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _spesi() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (18, 120), "patient.age"),
        _bool("cancer", "Cancer"),
        _bool("chronic_cardiopulmonary", "Maladie cardio-pulmonaire chronique"),
        _bool("heart_rate_ge_110", "FC >= 110 bpm"),
        _bool("systolic_bp_lt_100", "PAS < 100 mmHg"),
        _bool("oxygen_sat_lt_90", "SpO2 < 90 %"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = 1 if int(v["age"]) > 80 else 0
        points += sum(1 for k in ["cancer", "chronic_cardiopulmonary", "heart_rate_ge_110", "systolic_bp_lt_100", "oxygen_sat_lt_90"] if v[k])
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        return _risk("low", "Risque bas") if int(value) == 0 else _risk("high", "Risque eleve")

    return {
        "score_code": "spesi",
        "score_version": "1.0",
        "display_name": "sPESI",
        "category": "Embolie pulmonaire / TVP",
        "citation": "sPESI",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _wells_score() -> ScoreDefinition:
    inputs = [
        _bool("clinical_dvt", "Signes cliniques de TVP"),
        _bool("pe_most_likely", "EP diagnostic le plus probable"),
        _bool("hr_gt_100", "FC > 100 bpm"),
        _bool("immobilization_surgery", "Immobilisation/chirurgie recente"),
        _bool("previous_dvt_pe", "ATCD TVP/EP"),
        _bool("hemoptysis", "Hemoptysie"),
        _bool("malignancy", "Cancer actif"),
    ]

    def compute(v: dict[str, Any]) -> tuple[float, str]:
        score = 0.0
        score += 3.0 if v["clinical_dvt"] else 0.0
        score += 3.0 if v["pe_most_likely"] else 0.0
        score += 1.5 if v["hr_gt_100"] else 0.0
        score += 1.5 if v["immobilization_surgery"] else 0.0
        score += 1.5 if v["previous_dvt_pe"] else 0.0
        score += 1.0 if v["hemoptysis"] else 0.0
        score += 1.0 if v["malignancy"] else 0.0
        return score, _points_label(score)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value <= 1.5:
            return _risk("low")
        if value <= 6:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "wells_score",
        "score_version": "1.0",
        "display_name": "Wells score",
        "category": "Embolie pulmonaire / TVP",
        "citation": "Wells PE",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _geneva_score() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (18, 120), "patient.age"),
        _bool("previous_dvt_pe", "ATCD TVP/EP"),
        _bool("surgery_fracture_1m", "Chirurgie/fracture < 1 mois"),
        _bool("active_malignancy", "Cancer actif"),
        _bool("unilateral_lower_limb_pain", "Douleur unilaterale MI"),
        _bool("hemoptysis", "Hemoptysie"),
        _int("heart_rate", "Frequence cardiaque (bpm)", (20, 250), "vital_signs.latest.heart_rate"),
        _bool("pain_palpation_unilateral_edema", "Douleur palpation + oedeme unilateral"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        hr = int(v["heart_rate"])
        points = 1 if int(v["age"]) > 65 else 0
        points += 3 if v["previous_dvt_pe"] else 0
        points += 2 if v["surgery_fracture_1m"] else 0
        points += 2 if v["active_malignancy"] else 0
        points += 3 if v["unilateral_lower_limb_pain"] else 0
        points += 2 if v["hemoptysis"] else 0
        points += 5 if hr >= 95 else (3 if hr >= 75 else 0)
        points += 4 if v["pain_palpation_unilateral_edema"] else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 3:
            return _risk("low")
        if points <= 10:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "geneva_score",
        "score_version": "1.0",
        "display_name": "Geneva score",
        "category": "Embolie pulmonaire / TVP",
        "citation": "Revised Geneva",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _wells_tvp() -> ScoreDefinition:
    inputs = [
        _bool("active_cancer", "Cancer actif"),
        _bool("paralysis_immobilization", "Paralysie / immobilisation MI"),
        _bool("bedridden_surgery", "Alitement > 3 j ou chirurgie recente"),
        _bool("localized_tenderness", "Douleur trajet veineux profond"),
        _bool("entire_leg_swollen", "Jambe entiere gonflee"),
        _bool("calf_swelling", "Mollet > 3 cm vs cote oppose"),
        _bool("pitting_edema", "Oedeme prenant le godet"),
        _bool("collateral_veins", "Veines superficielles collaterales"),
        _bool("previous_dvt", "ATCD TVP"),
        _bool("alternative_diagnosis", "Diagnostic alternatif aussi probable"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        positive = [
            "active_cancer",
            "paralysis_immobilization",
            "bedridden_surgery",
            "localized_tenderness",
            "entire_leg_swollen",
            "calf_swelling",
            "pitting_edema",
            "collateral_veins",
            "previous_dvt",
        ]
        points = sum(1 for k in positive if v[k]) - (2 if v["alternative_diagnosis"] else 0)
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 0:
            return _risk("low")
        if points <= 2:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "wells_tvp",
        "score_version": "1.0",
        "display_name": "Wells TVP",
        "category": "Embolie pulmonaire / TVP",
        "citation": "Wells DVT",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _villalta_score() -> ScoreDefinition:
    fields = [
        ("pain", "Douleur"),
        ("cramps", "Crampes"),
        ("heaviness", "Lourdeur"),
        ("paresthesia", "Paresthesies"),
        ("pruritus", "Prurit"),
        ("pretibial_edema", "Oedeme pretibial"),
        ("skin_induration", "Induration cutanee"),
        ("hyperpigmentation", "Hyperpigmentation"),
        ("redness", "Rougeur"),
        ("venous_ectasia", "Ectasie veineuse"),
        ("calf_compression_pain", "Douleur compression mollet"),
    ]
    inputs = [_int(key, label + " (0-3)", (0, 3)) for key, label in fields]
    inputs.append(_bool("venous_ulcer", "Ulcere veineux"))

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        total = sum(int(v[key]) for key, _ in fields)
        return total, _points_label(total)

    def interpret(value: float, v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if v["venous_ulcer"] or points >= 15:
            return _risk("very_high", "Syndrome post-thrombotique severe")
        if points >= 10:
            return _risk("high", "Syndrome post-thrombotique modere")
        if points >= 5:
            return _risk("moderate", "Syndrome post-thrombotique leger")
        return _risk("low", "Absent")

    return {
        "score_code": "villalta_score",
        "score_version": "1.0",
        "display_name": "Villalta score",
        "category": "Embolie pulmonaire / TVP",
        "citation": "Villalta",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


_EUROSCORE_II_COEFS = {
    "intercept": -5.324537,
    "age_per_year_over_60": 0.0285181,
    "female": 0.2196434,
    "extracardiac_arteriopathy": 0.5360268,
    "poor_mobility": 0.2407181,
    "previous_cardiac_surgery": 1.118599,
    "chronic_lung_disease": 0.1886564,
    "active_endocarditis": 0.6194522,
    "critical_preoperative_state": 1.086517,
    "diabetes_on_insulin": 0.3542749,
    "ccs_class_4": 0.2226147,
    "recent_mi": 0.1528943,
    "pulmonary_hypertension": 0.1788899,
    "surgery_on_thoracic_aorta": 0.6527205,
    "nyha_class": {"I": 0.0, "II": 0.1070545, "III": 0.2958358, "IV": 0.5597929},
    "lv_function": {"good": 0.0, "moderate": 0.3150652, "poor": 0.8084096, "very_poor": 0.9346919},
    "urgency": {"elective": 0.0, "urgent": 0.3174673, "emergency": 0.7039121, "salvage": 1.362947},
    "weight_of_intervention": {"isolated_cabg": 0.0, "single_non_cabg": 0.0062118, "two_procedures": 0.5521478, "three_procedures": 0.9724533},
}


def _euroscore_ii() -> ScoreDefinition:
    inputs = [
        _int("age", "Age", (18, 110), "patient.age"),
        _enum("sex", "Sexe", ["M", "F"], "patient.sexe"),
        _bool("extracardiac_arteriopathy", "Arteriopathie extracardiaque"),
        _bool("poor_mobility", "Mobilite reduite"),
        _bool("previous_cardiac_surgery", "ATCD chirurgie cardiaque"),
        _bool("chronic_lung_disease", "Pneumopathie chronique"),
        _bool("active_endocarditis", "Endocardite active"),
        _bool("critical_preoperative_state", "Etat preoperatoire critique"),
        _bool("diabetes_on_insulin", "Diabete insulino-traite"),
        _bool("recent_mi", "IDM recent (< 90 j)"),
        _bool("pulmonary_hypertension", "Hypertension pulmonaire"),
        _bool("ccs_class_4", "Classe CCS 4"),
        _bool("surgery_on_thoracic_aorta", "Chirurgie aorte thoracique"),
        _enum("nyha_class", "Classe NYHA", ["I", "II", "III", "IV"]),
        _enum("lv_function", "Fonction VG", ["good", "moderate", "poor", "very_poor"]),
        _enum("urgency", "Urgence", ["elective", "urgent", "emergency", "salvage"]),
        _enum("weight_of_intervention", "Poids de l'intervention", ["isolated_cabg", "single_non_cabg", "two_procedures", "three_procedures"]),
    ]
    bool_keys = [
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
    ]

    def compute(v: dict[str, Any]) -> tuple[float, str]:
        c = _EUROSCORE_II_COEFS
        age_term = c["age_per_year_over_60"] * (max(int(v["age"]), 60) - 59)
        y = c["intercept"] + age_term
        y += c["female"] if v["sex"] == "F" else 0
        for key in bool_keys:
            y += c[key] if v[key] else 0
        y += c["nyha_class"][v["nyha_class"]]
        y += c["lv_function"][v["lv_function"]]
        y += c["urgency"][v["urgency"]]
        y += c["weight_of_intervention"][v["weight_of_intervention"]]
        risk = (math.exp(y) / (1.0 + math.exp(y))) * 100.0
        return risk, _pct_label(risk, 2)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value < 2:
            return _risk("low")
        if value < 5:
            return _risk("moderate")
        if value < 10:
            return _risk("high")
        return _risk("very_high")

    return {
        "score_code": "euroscore_ii",
        "score_version": "1.0",
        "display_name": "EuroSCORE II",
        "category": "Chirurgie / perioperatoire",
        "citation": "Nashef 2012",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _syntax_score() -> ScoreDefinition:
    inputs = [_float("score_value", "Score SYNTAX", (0.0, 100.0))]

    def compute(v: dict[str, Any]) -> tuple[float, str]:
        value = float(v["score_value"])
        return value, _points_label(value)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value <= 22:
            return _risk("low")
        if value <= 32:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "syntax_score",
        "score_version": "1.0",
        "display_name": "SYNTAX score",
        "category": "Syndromes coronaires",
        "citation": "SYNTAX",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _precise_dapt() -> ScoreDefinition:
    inputs = [_int("score_value", "Score PRECISE-DAPT", (0, 100))]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = int(v["score_value"])
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if int(value) < 25:
            return _risk("low", "Risque hemorragique non eleve")
        return _risk("high", "Risque hemorragique eleve")

    return {
        "score_code": "precise_dapt",
        "score_version": "1.0",
        "display_name": "PRECISE-DAPT",
        "category": "Thrombo-embolie / anticoagulation",
        "citation": "PRECISE-DAPT",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _dapt_score() -> ScoreDefinition:
    inputs = [
        _enum("age_group", "Age", ["lt_65", "65_74", "ge_75"]),
        _bool("current_smoker", "Tabagisme actif"),
        _bool("diabetes", "Diabete", "cardio_profile.diabetes"),
        _bool("mi_at_presentation", "IDM a la presentation"),
        _bool("prior_pci_mi", "ATCD PCI ou IDM"),
        _bool("stent_diameter_lt_3", "Diametre stent < 3 mm"),
        _bool("paclitaxel_stent", "Stent au paclitaxel"),
        _bool("chf_lvef_lt_30", "IC ou FEVG < 30 %"),
        _bool("vein_graft_stent", "Stent sur greffon veineux"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = {"lt_65": 0, "65_74": -1, "ge_75": -2}[v["age_group"]]
        for key in ["current_smoker", "diabetes", "mi_at_presentation", "prior_pci_mi", "stent_diameter_lt_3", "paclitaxel_stent"]:
            points += 1 if v[key] else 0
        points += 2 if v["chf_lvef_lt_30"] else 0
        points += 2 if v["vein_graft_stent"] else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if int(value) < 2:
            return _risk("moderate", "Benefice prolonge faible")
        return _risk("high", "Benefice ischemique potentiel")

    return {
        "score_code": "dapt_score",
        "score_version": "1.0",
        "display_name": "DAPT score",
        "category": "Thrombo-embolie / anticoagulation",
        "citation": "DAPT",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _nihss() -> ScoreDefinition:
    fields = [
        ("loc", "Vigilance", 0, 3),
        ("loc_questions", "Questions LOC", 0, 2),
        ("loc_commands", "Commandes LOC", 0, 2),
        ("gaze", "Oculomotricite", 0, 2),
        ("visual", "Champ visuel", 0, 3),
        ("facial_palsy", "Paralysie faciale", 0, 3),
        ("motor_arm_left", "Motricite bras gauche", 0, 4),
        ("motor_arm_right", "Motricite bras droit", 0, 4),
        ("motor_leg_left", "Motricite jambe gauche", 0, 4),
        ("motor_leg_right", "Motricite jambe droite", 0, 4),
        ("limb_ataxia", "Ataxie des membres", 0, 2),
        ("sensory", "Sensibilite", 0, 2),
        ("language", "Langage", 0, 3),
        ("dysarthria", "Dysarthrie", 0, 2),
        ("extinction", "Extinction / inattention", 0, 2),
    ]
    inputs = [_int(key, f"{label} ({lo}-{hi})", (lo, hi)) for key, label, lo, hi in fields]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        total = sum(int(v[key]) for key, *_ in fields)
        return total, _points_label(total)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points == 0:
            return _risk("low", "Pas de deficit")
        if points <= 4:
            return _risk("low", "AVC mineur")
        if points <= 15:
            return _risk("moderate", "AVC modere")
        if points <= 20:
            return _risk("high", "AVC modere a severe")
        return _risk("very_high", "AVC severe")

    return {
        "score_code": "nihss",
        "score_version": "1.0",
        "display_name": "NIHSS",
        "category": "Syncope / neurologie",
        "citation": "NIHSS",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _abcd2() -> ScoreDefinition:
    inputs = [
        _bool("age_ge_60", "Age >= 60 ans"),
        _bool("bp_ge_140_90", "PA >= 140/90 mmHg"),
        _enum("clinical_features", "Clinique", ["unilateral_weakness", "speech_no_weakness", "other"]),
        _enum("duration", "Duree", ["lt_10", "10_59", "ge_60"]),
        _bool("diabetes", "Diabete", "cardio_profile.diabetes"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = 1 if v["age_ge_60"] else 0
        points += 1 if v["bp_ge_140_90"] else 0
        points += {"unilateral_weakness": 2, "speech_no_weakness": 1, "other": 0}[v["clinical_features"]]
        points += {"lt_10": 0, "10_59": 1, "ge_60": 2}[v["duration"]]
        points += 1 if v["diabetes"] else 0
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points <= 3:
            return _risk("low")
        if points <= 5:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "abcd2",
        "score_version": "1.0",
        "display_name": "ABCD2",
        "category": "Syncope / neurologie",
        "citation": "ABCD2",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _heart_failure_survival_score() -> ScoreDefinition:
    inputs = [_float("score_value", "Heart Failure Survival Score", (0.0, 20.0))]

    def compute(v: dict[str, Any]) -> tuple[float, str]:
        score = float(v["score_value"])
        return score, _points_label(score)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value >= 8.10:
            return _risk("low")
        if value >= 7.20:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "heart_failure_survival_score",
        "score_version": "1.0",
        "display_name": "Heart Failure Survival Score",
        "category": "Insuffisance cardiaque",
        "citation": "HFSS",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _rcri() -> ScoreDefinition:
    inputs = [
        _bool("high_risk_surgery", "Chirurgie a haut risque"),
        _bool("ischemic_heart_disease", "Cardiopathie ischemique"),
        _bool("heart_failure", "Insuffisance cardiaque", "cardio_profile.heart_failure"),
        _bool("cerebrovascular_disease", "Maladie cerebrovasculaire"),
        _bool("insulin_therapy", "Diabete insulino-traite"),
        _bool("creatinine_gt_2", "Creatinine > 2 mg/dL"),
    ]

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        points = sum(1 for k in [
            "high_risk_surgery",
            "ischemic_heart_disease",
            "heart_failure",
            "cerebrovascular_disease",
            "insulin_therapy",
            "creatinine_gt_2",
        ] if v[k])
        return points, _points_label(points)

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        points = int(value)
        if points == 0:
            return _risk("low")
        if points == 1:
            return _risk("moderate")
        return _risk("high")

    return {
        "score_code": "rcri",
        "score_version": "1.0",
        "display_name": "RCRI",
        "category": "Chirurgie / perioperatoire",
        "citation": "Lee RCRI",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _ccs_angina_grade() -> ScoreDefinition:
    inputs = [_enum("class", "Classe CCS", ["I", "II", "III", "IV"])]
    values = {"I": 1, "II": 2, "III": 3, "IV": 4}

    def compute(v: dict[str, Any]) -> tuple[int, str]:
        return values[v["class"]], f"Classe {v['class']}"

    def interpret(value: float, _v: dict[str, Any]) -> tuple[str, str]:
        if value <= 1:
            return _risk("low", "Angor aux efforts intenses")
        if value == 2:
            return _risk("moderate", "Limitation legere")
        if value == 3:
            return _risk("high", "Limitation marquee")
        return _risk("very_high", "Angor au moindre effort / repos")

    return {
        "score_code": "ccs_angina_grade",
        "score_version": "1.0",
        "display_name": "CCS angina grade",
        "category": "Syndromes coronaires",
        "citation": "CCS",
        "inputs": inputs,
        "compute": compute,
        "interpret": interpret,
    }


def _register(definition: ScoreDefinition) -> None:
    CATALOG[definition["score_code"]] = definition


for _definition in [
    _cha2ds2_va(),
    _nyha(),
    _killip(),
    _grace(),
    _timi_stemi_nstemi(),
    _score2(),
    _score2_op(),
    _manual_score("score2_diabetes", "SCORE2-DIABETES", category="Risque cardiovasculaire", citation="ESC SCORE2-Diabetes", value_label="Risque calcule (%)", value_range=(0.0, 100.0), unit=" %"),
    _stop_bang(),
    _duke_score(),
    _manual_score("prevent_2024", "PREVENT (2024)", category="Risque cardiovasculaire", citation="AHA PREVENT 2024", value_label="Risque calcule (%)", value_range=(0.0, 100.0), unit=" %"),
    _dutch_lipid_clinic_network(),
    _canadian_syncope_risk_score(),
    _manual_score("hcm_risk_scd", "HCM Risk-SCD", category="Cardiomyopathies / autres", citation="ESC HCM Risk-SCD", value_label="Risque mort subite a 5 ans (%)", value_range=(0.0, 100.0), unit=" %"),
    _mayo_clinic_staging(),
    _pesi(),
    _spesi(),
    _wells_score(),
    _geneva_score(),
    _wells_tvp(),
    _villalta_score(),
    _euroscore_ii(),
    _manual_score("sts_score", "STS score", category="Chirurgie / perioperatoire", citation="STS", value_label="Risque calcule (%)", value_range=(0.0, 100.0), unit=" %"),
    _manual_category("hfa_icos_score", "HFA-ICOS score", category="Cardio-oncologie", citation="HFA-ICOS"),
    _syntax_score(),
    _precise_dapt(),
    _dapt_score(),
    _nihss(),
    _abcd2(),
    _manual_score("seattle_heart_failure_model", "Seattle Heart Failure Model", category="Insuffisance cardiaque", citation="SHFM", value_label="Risque / mortalite calculee (%)", value_range=(0.0, 100.0), unit=" %"),
    _heart_failure_survival_score(),
    _manual_score("paradigm_hf", "PARADIGM-HF", category="Insuffisance cardiaque", citation="PARADIGM-HF", value_label="Score / risque calcule", value_type="float", value_range=(0.0, 1000.0)),
    _manual_score("hf_action", "HF-ACTION", category="Insuffisance cardiaque", citation="HF-ACTION", value_label="Score / risque calcule", value_type="float", value_range=(0.0, 1000.0)),
    _manual_score("guide_it", "GUIDE-IT", category="Insuffisance cardiaque", citation="GUIDE-IT", value_label="Score / risque calcule", value_type="float", value_range=(0.0, 1000.0)),
    _rcri(),
    _manual_score("aub_has2", "AUB-HAS2", category="Chirurgie / perioperatoire", citation="AUB-HAS2", value_label="Score AUB-HAS2", value_type="int", value_range=(0, 20)),
    _manual_score("aap", "AAP", category="Cardiomyopathies / autres", citation="AAP", value_label="Score / valeur AAP", value_type="float", value_range=(0.0, 1000.0)),
    _ccs_angina_grade(),
]:
    _register(_definition)

