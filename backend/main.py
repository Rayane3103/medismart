from __future__ import annotations

import csv
import base64
import html
import mimetypes
import hashlib
import io
import json
import math
import os
import re
import secrets
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import threading
import unicodedata
import uuid
from dataclasses import asdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode
from urllib.error import HTTPError, URLError
from urllib.request import Request as UrlRequest, urlopen

from fastapi import BackgroundTasks, Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, Field as PydanticField
from backend.ai_providers import (
    AIProviderError,
    ChatMessage,
    GeminiProvider,
    OpenAICompatibleProvider,
    OpenRouterProvider,
)
from backend.auth_service import validate_registration_input, RegistrationError
from backend.legacy_sql_import.migrations import ensure_legacy_sql_schema
from backend.legacy_sql_import.routes import router as legacy_sql_import_router

try:
    import qrcode
except Exception:
    qrcode = None

try:
    from reportlab.lib.pagesizes import A4, A5
    from reportlab.lib.utils import ImageReader, simpleSplit
    from reportlab.pdfgen import canvas
except Exception:
    A4 = None
    A5 = None
    canvas = None
    ImageReader = None
    simpleSplit = None

def _default_root() -> Path:
    configured_root = (os.environ.get("CARDIO_APP_ROOT") or "").strip()
    if configured_root:
        return Path(configured_root).resolve()
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent)).resolve()
    return Path(__file__).resolve().parent.parent


ROOT = _default_root()
BACKEND = Path(os.environ.get("CARDIO_BACKEND_DIR") or (ROOT / "backend")).resolve()
if not (BACKEND / "schema.sql").is_file() and getattr(sys, "_MEIPASS", None):
    bundled_backend = Path(sys._MEIPASS) / "backend"
    if (bundled_backend / "schema.sql").is_file():
        BACKEND = bundled_backend
DATA = Path(os.environ.get("CARDIO_DATA_DIR") or (ROOT / "data")).resolve()
DB_PATH = DATA / "cardiologie.sqlite3"
UPLOADS = DATA / "uploads"
BACKUPS = DATA / "backups"


def _load_local_env_files() -> None:
    """Load simple KEY=VALUE pairs from ignored local env files."""
    for env_path in (ROOT / ".env", BACKEND / ".env"):
        try:
            if not env_path.is_file():
                continue
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = value
        except Exception:
            continue


_load_local_env_files()

BOOTSTRAP_DB_NAME = "cardiologie.sqlite3"
BOOTSTRAP_MIN_PATIENTS = 1000
LOCKED_AI_MODEL = "qwen/qwen-2.5-7b-instruct"
OPENROUTER_DOCUMENT_VISION_MODEL = "qwen/qwen3-vl-8b-instruct"
GROQ_DOCUMENT_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"
AI_DEFAULT_MAX_TOKENS = 256
AI_DEFAULT_MONTHLY_TOKEN_LIMIT = 20000
AI_DEFAULT_ANALYSIS_MODE = "short"
AI_CONTEXT_CHAR_LIMIT = 1800
AI_DOCUMENT_CONTEXT_LIMIT = 5000
MOBILE_TOKEN_TTL_MINUTES = 15
MAX_MOBILE_FILE_BYTES = 50 * 1024 * 1024
ALLOWED_MOBILE_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".dcm", ".dicom", ".txt", ".csv", ".docx", ".xlsx"}
ALLOWED_MOBILE_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "application/dicom",
    "application/octet-stream",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
BLOCKED_EXTENSIONS = {".exe", ".msi", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".jar", ".scr", ".com"}
SECRET_SETTING_KEYS = {
    "AI_OPENROUTER_API_KEY",
    "AI_OPENAI_API_KEY",
    "AI_GEMINI_API_KEY",
    "AI_GROQ_API_KEY",
    "CLOUD_AI_SECRET",
    "GOOGLE_DRIVE_CLIENT_SECRET",
    "GOOGLE_DRIVE_CODE_VERIFIER",
    "GOOGLE_DRIVE_REFRESH_TOKEN",
}
SECRET_ENV_KEYS = {
    "AI_GEMINI_API_KEY": "AI_GEMINI_API_KEY",
    "AI_OPENROUTER_API_KEY": "OPENROUTER_API_KEY",
    "AI_OPENAI_API_KEY": "OPENAI_API_KEY",
    "AI_GROQ_API_KEY": "GROQ_API_KEY",
    "GOOGLE_DRIVE_CLIENT_SECRET": "GOOGLE_DRIVE_CLIENT_SECRET",
    "GOOGLE_DRIVE_REFRESH_TOKEN": "GOOGLE_DRIVE_REFRESH_TOKEN",
}
SECRET_ENV_ALIASES = {
    "AI_GEMINI_API_KEY": ("AI_GEMINI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"),
}
DEFAULT_SETTINGS = {
    "AI_PROVIDER": "openrouter",
    "AI_MODEL_NAME": LOCKED_AI_MODEL,
    "AI_OPENAI_MODEL": "gpt-4o-mini",
    "AI_GROQ_MODEL": "llama-3.3-70b-versatile",
    "AI_GROQ_VISION_MODEL": GROQ_DOCUMENT_VISION_MODEL,
    "AI_GROQ_BASE_URL": "https://api.groq.com/openai/v1",
    "AI_GEMINI_MODEL": "gemini-2.0-flash",
    "AI_OPENROUTER_OCR_MODEL": OPENROUTER_DOCUMENT_VISION_MODEL,
    "AI_OPENAI_BASE_URL": "",
    "AI_LOCAL_BASE_URL": "http://127.0.0.1:1234/v1",
    "AI_CHAT_ENABLED": "true",
    "AI_DOCUMENT_AI_ENABLED": "true",
    "AI_ANALYSIS_MODE": AI_DEFAULT_ANALYSIS_MODE,
    "AI_AUTO_ANALYZE_AFTER_UPLOAD": "false",
    "AI_MAX_FILE_MB": "10",
    "AI_MAX_TOKENS": str(AI_DEFAULT_MAX_TOKENS),
    "AI_MONTHLY_TOKEN_LIMIT": str(AI_DEFAULT_MONTHLY_TOKEN_LIMIT),
    "AI_REQUIRE_MANUAL_CONSENT": "false",
    "UPLOAD_MODE": "local",
    "PUBLIC_PC_UPLOAD_URL": "",
    "VERCEL_UPLOAD_URL": "",
    "DOCTOR_NAME": "",
    "DOCTOR_SPECIALTY": "",
    "DOCTOR_ORDER_NUMBER": "",
    "DOCTOR_EMAIL": "",
    "DOCTOR_PHONE": "",
    "DOCTOR_ADDRESS": "",
    "DOCTOR_ADDRESS_NOTE": "",
    "CLINIC_NAME": "",
    "CLINIC_CITY": "",
    "CABINET_NAME": "",
    "GOOGLE_DRIVE_BACKUP_EMAIL": "",
    "GOOGLE_DRIVE_BACKUP_DIR": "",
    "GOOGLE_DRIVE_CLIENT_ID": "",
    "GOOGLE_DRIVE_CLIENT_SECRET": "",
    "GOOGLE_DRIVE_CODE_VERIFIER": "",
    "GOOGLE_DRIVE_REFRESH_TOKEN": "",
    "GOOGLE_DRIVE_CONNECTED_EMAIL": "",
    "GOOGLE_DRIVE_FOLDER_ID": "",
    "GOOGLE_DRIVE_FOLDER_NAME": "MediSmart Backups",
    "GOOGLE_DRIVE_FOLDER_WEB_LINK": "",
    "GOOGLE_DRIVE_OAUTH_STATE": "",
    "CABINET_ADDRESS": "",
    "CABINET_PHONE": "",
    "CLOUD_AI_URL": "",
    "CLOUD_AI_DOCTOR_ID": "",
    "CLOUD_AI_SECRET": "",
    "SETUP_COMPLETE": "",
    "DOCTOR_SPECIALITY_ID": "cardiologie",
    "DOCTOR_LOGO_B64": "",
    "HIJAMA_MANAGEMENT_ENABLED": "0",
}

SPECIALITY_LABELS = {
    "generaliste": "Medecine Generale",
    "cardiologie": "Cardiologie",
    "ophtalmologie": "Ophtalmologie",
    "radiologie": "Radiologie",
    "orl": "ORL",
    "gynecologie": "Gynecologie-Obstetrique",
    "pediatrie": "Pediatrie",
    "dermatologie": "Dermatologie",
}

HIJAMA_RECOMMENDED_HIJRI_DAYS = {17, 19, 21}
HIJAMA_DEFAULT_TIME = "09:00"
HIJRI_MONTH_NAMES = [
    "",
    "Muharram",
    "Safar",
    "Rabi al-Awwal",
    "Rabi al-Thani",
    "Jumada al-Ula",
    "Jumada al-Thani",
    "Rajab",
    "Shaaban",
    "Ramadan",
    "Shawwal",
    "Dhu al-Qadah",
    "Dhu al-Hijjah",
]


def speciality_display_label(value: str | None) -> str:
    value = (value or "").strip()
    return SPECIALITY_LABELS.get(value, value)
AI_DECISION_SUPPORT_WARNING = "âš ï¸ Analyse IA Ã  vÃ©rifier par le mÃ©decin. Ne jamais utiliser comme diagnostic ou prescription automatique."


AI_DECISION_SUPPORT_WARNING = "Analyse IA a verifier par le medecin. Ne jamais utiliser comme diagnostic ou prescription automatique."
AI_SAFETY_WARNING = "Analyse IA Ã  vÃ©rifier par le mÃ©decin"
AI_DECISION_SUPPORT_WARNING = AI_SAFETY_WARNING


def _default_logo_data_url() -> str:
    """Return a base64 data URL for the default logo PNG."""
    logo_path = Path(__file__).with_name("default_logo.png")
    if logo_path.exists():
        b64 = base64.b64encode(logo_path.read_bytes()).decode()
        return f"data:image/png;base64,{b64}"
    return ""


def _default_logo_image_reader() -> Any:
    logo_path = Path(__file__).with_name("default_logo.png")
    if logo_path.exists() and ImageReader:
        return ImageReader(str(logo_path))
    return None


SETTING_MIRRORS = {
    "CLINIC_NAME": "CABINET_NAME",
    "CABINET_NAME": "CLINIC_NAME",
    "DOCTOR_ADDRESS": "CABINET_ADDRESS",
    "CABINET_ADDRESS": "DOCTOR_ADDRESS",
    "DOCTOR_PHONE": "CABINET_PHONE",
    "CABINET_PHONE": "DOCTOR_PHONE",
}


def parse_int_setting(value: Any, fallback: int) -> int:
    try:
        return max(1, int(float(value)))
    except Exception:
        return fallback


def normalize_ai_provider(value: str | None) -> str:
    provider = (value or "").strip().lower().replace("-", "_")
    if provider in {"", "disabled", "off", "desactive", "dÃ©sactivÃ©"}:
        return "disabled"
    return "openrouter"


def normalize_analysis_mode(value: str | None) -> str:
    mode = (value or AI_DEFAULT_ANALYSIS_MODE).strip().lower()
    return mode if mode in {"short", "normal", "detailed"} else AI_DEFAULT_ANALYSIS_MODE


def _looks_mojibake(text: str) -> bool:
    return any(marker in text for marker in ("Ã", "Â", "â€", "âœ", "âš", "ï¸"))


def repair_mojibake_text(value: Any) -> str:
    text = str(value or "")
    if not _looks_mojibake(text):
        return text
    for encoding in ("cp1252", "latin-1"):
        try:
            repaired = text.encode(encoding).decode("utf-8")
        except UnicodeError:
            continue
        if repaired and not _looks_mojibake(repaired):
            return repaired
    return text


def repair_mojibake(value: Any) -> Any:
    if isinstance(value, str):
        return repair_mojibake_text(value)
    if isinstance(value, list):
        return [repair_mojibake(item) for item in value]
    if isinstance(value, dict):
        return {key: repair_mojibake(item) for key, item in value.items()}
    return value


def ai_model_for_provider(provider: str) -> str:
    if provider == "disabled":
        return ""
    return LOCKED_AI_MODEL


def ai_document_model_for_provider(provider: str, has_visual: bool = False) -> str:
    provider = normalize_ai_provider(provider)
    if provider == "openrouter" and has_visual:
        configured = (get_setting("AI_OPENROUTER_OCR_MODEL") or DEFAULT_SETTINGS["AI_OPENROUTER_OCR_MODEL"]).strip()
        if "vl" in configured.lower() or "vision" in configured.lower():
            return configured
        return OPENROUTER_DOCUMENT_VISION_MODEL
    return ai_model_for_provider(provider)


def ai_api_key_for_provider(provider: str) -> str:
    if provider == "openrouter":
        return get_setting("AI_OPENROUTER_API_KEY").strip()
    return ""


def ai_chat_enabled() -> bool:
    return setting_enabled("AI_CHAT_ENABLED")


def ai_document_ai_enabled() -> bool:
    return setting_enabled("AI_DOCUMENT_AI_ENABLED")


def ai_analysis_mode() -> str:
    return normalize_analysis_mode(get_setting("AI_ANALYSIS_MODE") or DEFAULT_SETTINGS["AI_ANALYSIS_MODE"])


def ai_max_tokens() -> int:
    return parse_int_setting(get_setting("AI_MAX_TOKENS") or DEFAULT_SETTINGS["AI_MAX_TOKENS"], AI_DEFAULT_MAX_TOKENS)


def ai_monthly_token_limit() -> int:
    return parse_int_setting(get_setting("AI_MONTHLY_TOKEN_LIMIT") or DEFAULT_SETTINGS["AI_MONTHLY_TOKEN_LIMIT"], AI_DEFAULT_MONTHLY_TOKEN_LIMIT)


def analysis_mode_token_limit(mode: str | None = None) -> int:
    normalized = normalize_analysis_mode(mode)
    preset = {"short": 256, "normal": 384, "detailed": 512}[normalized]
    return min(preset, ai_max_tokens())


def document_analysis_token_limit(mode: str | None = None, has_visual: bool = False) -> int:
    normalized = normalize_analysis_mode(mode)
    if has_visual:
        return {"short": 700, "normal": 1000, "detailed": 1400}[normalized]
    return {"short": 512, "normal": 768, "detailed": 1000}[normalized]


def enforce_locked_ai_settings(conn: sqlite3.Connection | None = None) -> None:
    updates = {
        "AI_ANALYSIS_MODE": AI_DEFAULT_ANALYSIS_MODE,
        "AI_MAX_TOKENS": str(AI_DEFAULT_MAX_TOKENS),
        "AI_AUTO_ANALYZE_AFTER_UPLOAD": "false",
        "AI_REQUIRE_MANUAL_CONSENT": "false",
    }
    if conn is None:
        with connect() as inner_conn:
            for key, value in updates.items():
                set_setting(key, value)
            sync_ai_settings_snapshot(inner_conn)
        return
    for key, value in updates.items():
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (key, value, now_iso()),
        )


def max_ai_file_bytes() -> int:
    try:
        mb = float(get_setting("AI_MAX_FILE_MB") or DEFAULT_SETTINGS["AI_MAX_FILE_MB"])
    except ValueError:
        mb = 10
    return max(1, int(mb)) * 1024 * 1024


def ai_settings_payload() -> dict[str, Any]:
    settings = get_all_settings()
    keys = [
        "AI_PROVIDER",
        "AI_MODEL_NAME",
        "AI_OPENAI_MODEL",
        "AI_GROQ_MODEL",
        "AI_GEMINI_MODEL",
        "AI_CHAT_ENABLED",
        "AI_DOCUMENT_AI_ENABLED",
        "AI_ANALYSIS_MODE",
        "AI_AUTO_ANALYZE_AFTER_UPLOAD",
        "AI_MAX_FILE_MB",
        "AI_MAX_TOKENS",
        "AI_MONTHLY_TOKEN_LIMIT",
        "AI_REQUIRE_MANUAL_CONSENT",
        "AI_OPENROUTER_API_KEY_CONFIGURED",
        "AI_OPENAI_API_KEY_CONFIGURED",
        "AI_GROQ_API_KEY_CONFIGURED",
        "AI_GEMINI_API_KEY_CONFIGURED",
    ]
    payload = {key: settings.get(key, DEFAULT_SETTINGS.get(key, "")) for key in keys}
    provider = normalize_ai_provider(payload.get("AI_PROVIDER"))
    payload["AI_PROVIDER"] = provider
    payload["AI_MODEL_NAME"] = ai_model_for_provider(provider)
    payload["AI_LOCKED_MODEL"] = LOCKED_AI_MODEL
    payload["CLOUD_AI_CONFIGURED"] = "true" if cloud_ai_configured() else "false"
    return payload


def make_chat_provider(provider: str, model: str, max_new_tokens: int | None = None):
    provider = normalize_ai_provider(provider)
    if provider == "gemini":
        return GeminiProvider(
            model=model,
            api_key=ai_api_key_for_provider(provider),
            max_new_tokens=max_new_tokens or ai_max_tokens(),
        )
    if provider in {"openai", "groq"}:
        base_url = (
            get_setting("AI_GROQ_BASE_URL")
            if provider == "groq"
            else get_setting("AI_OPENAI_BASE_URL")
        ) or ("https://api.groq.com/openai/v1" if provider == "groq" else "https://api.openai.com/v1")
        return OpenAICompatibleProvider(
            model=model,
            api_key=ai_api_key_for_provider(provider),
            base_url=base_url.rstrip("/"),
            max_new_tokens=max_new_tokens or ai_max_tokens(),
        )
    if provider == "openrouter":
        return OpenRouterProvider(model=model, api_key=ai_api_key_for_provider(provider), max_new_tokens=max_new_tokens or ai_max_tokens())
    raise AIProviderError("AI disabled")


def accepted_document_summaries(conn: sqlite3.Connection, patient_id: int) -> list[dict[str, Any]]:
    return rows_to_dicts(conn.execute(
        """
        SELECT document_type, COALESCE(validated_summary, summary, '') AS summary,
               risk_level, provider, model, created_at, analysis_mode
        FROM ai_document_analyses
        WHERE patient_id = ? AND status = 'accepted'
        ORDER BY created_at DESC, id DESC
        LIMIT 8
        """,
        (patient_id,),
    ).fetchall())


def compact_document_summary(analysis: dict[str, Any] | None) -> dict[str, Any]:
    if not analysis:
        return {}
    return {
        "document_type": analysis.get("document_type"),
        "summary": analysis.get("validated_summary") or analysis.get("summary") or "",
        "risk_level": analysis.get("risk_level"),
        "status": analysis.get("status"),
        "created_at": analysis.get("created_at"),
    }


def compact_patient_context(conn: sqlite3.Connection, patient_id: int) -> dict[str, Any]:
    patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient introuvable")
    cardio = cardio_summary_for_patient(conn, patient_id)
    latest_vital = latest_or_empty(cardio.get("vitals") or [])
    latest_lab = latest_or_empty(cardio.get("labs") or [])
    latest_ecg = latest_or_empty(cardio.get("ecgs") or [])
    latest_imaging = latest_or_empty(cardio.get("imaging") or [])
    followups = cardio.get("followups") or []
    open_followups = [item for item in followups if str(item.get("status") or "").lower() in {"open", "pending"}]
    profile = cardio.get("profile") or {}
    recent_docs = accepted_document_summaries(conn, patient_id)
    context = {
        "age": patient["age"],
        "sex": patient["sexe"],
        "allergies": limited_text(patient["allergies"] or "", 400),
        "chronic_diseases": limited_text(patient["maladies"] or "", 600),
        "current_medications": limited_text(profile.get("current_medications") or "", 500),
        "latest_vitals": {
            "date": latest_vital.get("measured_at") or latest_vital.get("date_visite") or "",
            "blood_pressure": f"{latest_vital.get('systolic_bp') or ''}/{latest_vital.get('diastolic_bp') or ''}".strip("/"),
            "heart_rate": latest_vital.get("heart_rate") or "",
            "oxygen_saturation": latest_vital.get("oxygen_saturation") or "",
            "weight": latest_vital.get("weight") or "",
        },
        "latest_labs": {
            "date": latest_lab.get("measured_at") or "",
            "ldl": latest_lab.get("ldl") or "",
            "hdl": latest_lab.get("hdl") or "",
            "troponin": latest_lab.get("troponin") or "",
            "bnp": latest_lab.get("bnp") or "",
            "nt_probnp": latest_lab.get("nt_probnp") or "",
            "creatinine": latest_lab.get("creatinine") or "",
        },
        "latest_ecg": {
            "date": latest_ecg.get("recorded_at") or "",
            "rhythm": latest_ecg.get("rhythm") or "",
            "qrs_ms": latest_ecg.get("qrs_ms") or "",
            "qtc_ms": latest_ecg.get("qtc_ms") or "",
            "severity": latest_ecg.get("severity") or "",
        },
        "latest_imaging": {
            "date": latest_imaging.get("performed_at") or "",
            "ejection_fraction": latest_imaging.get("ejection_fraction") or "",
            "valve_status": latest_imaging.get("valve_status") or "",
            "wall_motion": latest_imaging.get("wall_motion") or "",
            "severity": latest_imaging.get("severity") or "",
        },
        "open_followups": [
            {"due_at": item.get("due_at"), "reason": item.get("reason"), "priority": item.get("priority"), "status": item.get("status")}
            for item in open_followups[:5]
        ],
        "recent_document_summaries": [
            {
                "document_type": item.get("document_type"),
                "summary": limited_text(item.get("summary") or "", 350),
                "risk_level": item.get("risk_level"),
                "analysis_mode": item.get("analysis_mode") or ai_analysis_mode(),
            }
            for item in recent_docs[:4]
        ],
        "alerts": cardio.get("alerts") or [],
        "scores": cardio.get("scores") or {},
    }
    return context


def build_chat_messages(user_message: str, patient_context: dict[str, Any] | None = None,
                        system_prompt_prefix: str | None = None) -> list[ChatMessage]:
    context_text = ""
    if patient_context:
        context_text = "\n\nCONTEXTE PATIENT COMPACT:\n" + limited_text(json.dumps(patient_context, ensure_ascii=False, default=str), AI_CONTEXT_CHAR_LIMIT)
    prefix_text = f"\n{system_prompt_prefix.strip()}\n" if system_prompt_prefix else ""
    system_prompt = f"""
Assistant d'aide Ã  la dÃ©cision (Qwen 2.5). Style concis, clinique, structurÃ©.
Pas de diagnostic ou prescription automatique. Signaler incertitudes.
Pour prescriptions: noter interactions/prÃ©cautions.{prefix_text}
{context_text}
IMPORTANT: {AI_DECISION_SUPPORT_WARNING}
""".strip()
    return [
        ChatMessage(role="system", content=system_prompt),
        ChatMessage(role="user", content=user_message.strip()),
    ]


def conversation_title(message: str) -> str:
    title = re.sub(r"\s+", " ", message.strip())
    return title[:70] or "Conversation IA"


def save_chat_message(conn: sqlite3.Connection, conversation_id: int, role: str, content: str, metadata: dict[str, Any] | None = None) -> dict[str, Any]:
    cur = conn.execute(
        """
        INSERT INTO ai_messages (conversation_id, role, content, safety_note, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            conversation_id,
            role,
            content,
            AI_DECISION_SUPPORT_WARNING if role == "assistant" else "",
            json.dumps(metadata or {}, ensure_ascii=False),
            now_iso(),
        ),
    )
    return dict(conn.execute("SELECT * FROM ai_messages WHERE id = ?", (cur.lastrowid,)).fetchone())


def estimate_text_tokens(text: str) -> int:
    return max(1, math.ceil(len(text or "") / 4))


def message_text_for_estimate(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        fragments: list[str] = []
        for part in content:
            if isinstance(part, dict):
                if part.get("type") == "text":
                    fragments.append(str(part.get("text") or ""))
                elif part.get("type") == "image_url":
                    fragments.append("[image]")
                elif part.get("type") in {"file", "input_file"}:
                    fragments.append("[file]")
                else:
                    fragments.append(json.dumps(part, ensure_ascii=False, default=str)[:400])
            else:
                fragments.append(str(part))
        return "\n".join(fragments)
    return str(content or "")


def estimate_messages_tokens(messages: list[ChatMessage]) -> int:
    return max(1, sum(estimate_text_tokens(message_text_for_estimate(item.content)) + 8 for item in messages))


def current_usage_month() -> str:
    return datetime.now().strftime("%Y-%m")


def ai_usage_summary(conn: sqlite3.Connection) -> dict[str, Any]:
    month = current_usage_month()
    row = conn.execute(
        """
        SELECT
            COUNT(*) AS request_count,
            COALESCE(SUM(input_tokens), 0) AS input_tokens,
            COALESCE(SUM(output_tokens), 0) AS output_tokens,
            COALESCE(SUM(total_tokens), 0) AS total_tokens
        FROM ai_usage_logs
        WHERE substr(created_at, 1, 7) = ?
        """,
        (month,),
    ).fetchone()
    total_tokens = int(row["total_tokens"] or 0)
    limit_tokens = ai_monthly_token_limit()
    return {
        "month": month,
        "request_count": int(row["request_count"] or 0),
        "input_tokens": int(row["input_tokens"] or 0),
        "output_tokens": int(row["output_tokens"] or 0),
        "total_tokens": total_tokens,
        "limit_tokens": limit_tokens,
        "remaining_tokens": max(0, limit_tokens - total_tokens) if limit_tokens > 0 else None,
        "chat_enabled": ai_chat_enabled(),
        "document_ai_enabled": ai_document_ai_enabled(),
        "analysis_mode": ai_analysis_mode(),
        "model": LOCKED_AI_MODEL,
        "provider": "openrouter",
    }


def log_ai_usage(
    conn: sqlite3.Connection,
    usage_type: str,
    model: str,
    input_tokens: int,
    output_tokens: int,
    total_tokens: int,
    patient_id: int | None = None,
    document_id: int | None = None,
    conversation_id: int | None = None,
    analysis_id: int | None = None,
    analysis_mode: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO ai_usage_logs
        (usage_type, patient_id, document_id, conversation_id, analysis_id, model, analysis_mode,
         input_tokens, output_tokens, total_tokens, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            usage_type,
            patient_id,
            document_id,
            conversation_id,
            analysis_id,
            model,
            analysis_mode,
            input_tokens,
            output_tokens,
            total_tokens,
            now_iso(),
        ),
    )


def ensure_ai_usage_budget(conn: sqlite3.Connection, estimated_tokens: int) -> None:
    summary = ai_usage_summary(conn)
    limit_tokens = summary["limit_tokens"]
    if limit_tokens > 0 and summary["total_tokens"] + estimated_tokens > limit_tokens:
        raise HTTPException(status_code=429, detail="Limite mensuelle IA atteinte")


# ====================================================================
# AI CREDIT SYSTEM
# ====================================================================
AI_PLANS = {
    "starter": {"label": "Starter AI", "monthly_credits": 50, "unlimited": False},
    "pro": {"label": "Pro AI", "monthly_credits": 150, "unlimited": False},
    "premium": {"label": "Premium AI", "monthly_credits": 500, "unlimited": False},
    "enterprise": {"label": "Enterprise", "monthly_credits": 999999, "unlimited": True},
}

DEFAULT_CREDIT_COSTS = {
    "chat": 1,
    "lab_analysis": 3,
    "pdf_analysis": 3,
    "ecg_analysis": 3,
    "image_analysis": 3,
    "multimodal_analysis": 3,
    "irm_analysis": 3,
}


def credit_costs() -> dict[str, int]:
    """Return current credit costs (configurable via app_settings)."""
    raw = get_setting("AI_CREDIT_COSTS_JSON")
    if raw:
        try:
            stored = json.loads(raw)
            if isinstance(stored, dict):
                merged = dict(DEFAULT_CREDIT_COSTS)
                for key, value in stored.items():
                    try:
                        merged[str(key)] = max(0, int(value))
                    except (TypeError, ValueError):
                        continue
                merged.update({
                    "chat": 1,
                    "lab_analysis": 3,
                    "pdf_analysis": 3,
                    "ecg_analysis": 3,
                    "image_analysis": 3,
                    "multimodal_analysis": 3,
                    "irm_analysis": 3,
                })
                return merged
        except Exception:
            pass
    return dict(DEFAULT_CREDIT_COSTS)


def credit_cost_for(action_type: str) -> int:
    return credit_costs().get("chat", 1) if (action_type or "chat") == "chat" else 3


def _next_renewal_date(from_iso: str | None = None) -> str:
    base = datetime.now()
    if from_iso:
        try:
            base = datetime.fromisoformat(from_iso)
        except Exception:
            base = datetime.now()
    # Next month, same day or last day of month
    year = base.year + (1 if base.month == 12 else 0)
    month = 1 if base.month == 12 else base.month + 1
    day = min(base.day, 28)
    return datetime(year, month, day).date().isoformat()


def get_or_create_subscription(conn: sqlite3.Connection, doctor_id: int) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM ai_subscriptions WHERE doctor_id = ?", (doctor_id,)).fetchone()
    if row:
        return dict(row)
    plan = AI_PLANS["starter"]
    conn.execute(
        """INSERT INTO ai_subscriptions
           (doctor_id, plan_name, monthly_credits, used_credits, renewal_date, active, ai_enabled, unlimited)
           VALUES (?, ?, ?, 0, ?, 1, 1, ?)""",
        (doctor_id, "starter", plan["monthly_credits"], _next_renewal_date(), 1 if plan["unlimited"] else 0),
    )
    row = conn.execute("SELECT * FROM ai_subscriptions WHERE doctor_id = ?", (doctor_id,)).fetchone()
    return dict(row)


def maybe_reset_monthly_credits(conn: sqlite3.Connection, sub: dict[str, Any]) -> dict[str, Any]:
    """Reset used_credits to 0 if today >= renewal_date."""
    try:
        renewal = datetime.fromisoformat(sub["renewal_date"]).date()
    except Exception:
        return sub
    today = datetime.now().date()
    if today >= renewal:
        new_renewal = _next_renewal_date()
        conn.execute(
            "UPDATE ai_subscriptions SET used_credits = 0, renewal_date = ?, updated_at = ? WHERE doctor_id = ?",
            (new_renewal, now_iso(), sub["doctor_id"]),
        )
        sub["used_credits"] = 0
        sub["renewal_date"] = new_renewal
    return sub


def subscription_state(doctor_id: int) -> dict[str, Any]:
    """Public-facing subscription status (with remaining credits computed)."""
    with connect() as conn:
        sub = get_or_create_subscription(conn, doctor_id)
        sub = maybe_reset_monthly_credits(conn, sub)
    plan_meta = AI_PLANS.get(sub["plan_name"], AI_PLANS["starter"])
    monthly = int(sub["monthly_credits"] or 0)
    used = int(sub["used_credits"] or 0)
    unlimited = bool(sub.get("unlimited"))
    remaining = 999999 if unlimited else max(0, monthly - used)
    return {
        "doctor_id": sub["doctor_id"],
        "plan_name": sub["plan_name"],
        "plan_label": plan_meta["label"],
        "monthly_credits": monthly,
        "used_credits": used,
        "remaining_credits": remaining,
        "renewal_date": sub["renewal_date"],
        "active": bool(sub["active"]),
        "ai_enabled": bool(sub["ai_enabled"]),
        "unlimited": unlimited,
    }


def check_credits_or_raise(doctor_id: int, action_type: str) -> int:
    """Verify the doctor has enough credits, otherwise raise 402. Returns the cost."""
    cost = credit_cost_for(action_type)
    state = subscription_state(doctor_id)
    if not state["active"] or not state["ai_enabled"]:
        raise HTTPException(status_code=403, detail="IA dÃ©sactivÃ©e pour ce compte")
    if state["unlimited"]:
        return cost
    if state["remaining_credits"] < cost:
        raise HTTPException(status_code=402, detail="CrÃ©dits IA insuffisants")
    return cost


def deduct_credits(doctor_id: int, action_type: str, cost: int, *, document_id: int | None = None,
                   patient_id: int | None = None, cached: bool = False, success: bool = True,
                   details: str = "") -> None:
    """Deduct credits and log the action. Skip deduction on failure or cache hit."""
    actual_cost = 0 if (cached or not success) else cost
    with connect() as conn:
        if actual_cost > 0:
            conn.execute(
                "UPDATE ai_subscriptions SET used_credits = used_credits + ?, updated_at = ? WHERE doctor_id = ?",
                (actual_cost, now_iso(), doctor_id),
            )
        conn.execute(
            """INSERT INTO ai_credit_logs
               (doctor_id, action_type, credits_used, document_id, patient_id, cached, success, details)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (doctor_id, action_type, actual_cost, document_id, patient_id,
             1 if cached else 0, 1 if success else 0, details[:500]),
        )


def _doctor_id_from_request() -> int:
    """Resolve the active doctor's id. Single-user local app: defaults to user 1."""
    with connect() as conn:
        row = conn.execute("SELECT id FROM users WHERE role = 'doctor' ORDER BY id ASC LIMIT 1").fetchone()
    return int(row["id"]) if row else 1


# --- AI cache (avoid re-running same analysis on same input) ---
def _cache_key_for(action_type: str, payload: str) -> str:
    digest = hashlib.sha256(f"{action_type}::{payload}".encode("utf-8")).hexdigest()
    return digest


def cache_lookup(action_type: str, payload: str) -> dict[str, Any] | None:
    key = _cache_key_for(action_type, payload)
    with connect() as conn:
        row = conn.execute("SELECT * FROM ai_analysis_cache WHERE cache_key = ?", (key,)).fetchone()
        if not row:
            return None
        conn.execute(
            "UPDATE ai_analysis_cache SET hit_count = hit_count + 1, last_used_at = ? WHERE id = ?",
            (now_iso(), row["id"]),
        )
    try:
        return json.loads(row["result_json"])
    except Exception:
        return None


def cache_store(action_type: str, payload: str, result: dict[str, Any], *,
                document_id: int | None = None, patient_id: int | None = None) -> None:
    key = _cache_key_for(action_type, payload)
    try:
        result_json = json.dumps(result, ensure_ascii=False, default=str)
    except Exception:
        return
    with connect() as conn:
        conn.execute(
            """INSERT INTO ai_analysis_cache (cache_key, action_type, result_json, document_id, patient_id)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(cache_key) DO UPDATE SET
                   result_json = excluded.result_json,
                   last_used_at = CURRENT_TIMESTAMP""",
            (key, action_type, result_json, document_id, patient_id),
        )


def _cloud_error_detail(exc: HTTPError) -> str:
    try:
        raw = exc.read().decode("utf-8", errors="ignore")
        parsed = json.loads(raw) if raw else {}
        if isinstance(parsed, dict):
            detail = str(parsed.get("error") or parsed.get("detail") or parsed.get("message") or raw or exc.reason)
        else:
            detail = raw or str(exc.reason)
    except Exception:
        detail = str(exc.reason or exc)
    detail = repair_mojibake_text(detail).strip()
    if re.search(r"cl[eé]\s*api.*manquante|api\s*key.*missing|missing.*api\s*key", detail, re.IGNORECASE):
        return "Aucune cle IA active n'est assignee a votre compte. Contactez votre administrateur pour configurer l'acces IA."
    return detail


def _is_missing_ai_key_error(value: Any) -> bool:
    return bool(re.search(
        r"aucune\s+cle\s+ia|cl[eé]\s*api.*manquante|api\s*key.*missing|missing.*api\s*key|configuration\s+(ia\s+cloud|cloud\s+ia)\s+incomplete",
        repair_mojibake_text(str(value or "")),
        re.IGNORECASE,
    ))


def _cloud_chat_fallback_action(value: str | None) -> str:
    action = (value or "").strip().lower()
    allowed = {"pdf_analysis", "image_analysis", "lab_analysis", "ecg_analysis", "multimodal_analysis", "irm_analysis"}
    return action if action in allowed else "pdf_analysis"


def _cloud_ai_request(path: str, payload: dict[str, Any], timeout: int = 90) -> dict[str, Any]:
    base_url = get_setting("CLOUD_AI_URL").strip().rstrip("/")
    doctor_id = get_setting("CLOUD_AI_DOCTOR_ID").strip()
    secret = get_setting("CLOUD_AI_SECRET").strip()
    if not base_url or not doctor_id or not secret:
        raise HTTPException(status_code=409, detail="Configuration cloud IA incomplete")

    auth_request = UrlRequest(
        f"{base_url}/api/auth/doctor",
        data=json.dumps({"doctor_id": doctor_id, "secret": secret}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(auth_request, timeout=30) as response:
            auth_data = json.loads(response.read().decode("utf-8") or "{}")
    except HTTPError as exc:
        status = exc.code if exc.code in {400, 401, 402, 403, 404, 409, 429} else 502
        raise HTTPException(status_code=status, detail=f"Cloud IA auth: {_cloud_error_detail(exc)}") from exc
    except (URLError, TimeoutError) as exc:
        raise HTTPException(status_code=502, detail=f"Cloud IA indisponible: {exc}") from exc

    token = str(auth_data.get("token") or "").strip()
    if not token:
        raise HTTPException(status_code=502, detail="Cloud IA auth: token manquant")

    cloud_request = UrlRequest(
        f"{base_url}{path}",
        data=json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-Doctor-Token": token},
        method="POST",
    )
    try:
        with urlopen(cloud_request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except HTTPError as exc:
        status = exc.code if exc.code in {400, 401, 402, 403, 404, 409, 429} else 502
        raise HTTPException(status_code=status, detail=f"Cloud IA: {_cloud_error_detail(exc)}") from exc
    except (URLError, TimeoutError) as exc:
        raise HTTPException(status_code=502, detail=f"Cloud IA indisponible: {exc}") from exc


def _cloud_ai_request_with_token(base_url: str, token: str, path: str, payload: dict[str, Any], timeout: int = 90) -> dict[str, Any]:
    base_url = (base_url or "").strip().rstrip("/")
    token = (token or "").strip()
    if not base_url or not token:
        raise HTTPException(status_code=409, detail="Session cloud IA incomplete")
    if not base_url.lower().startswith(("http://", "https://")):
        raise HTTPException(status_code=409, detail="URL cloud IA invalide")
    cloud_request = UrlRequest(
        f"{base_url}{path}",
        data=json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-Doctor-Token": token},
        method="POST",
    )
    try:
        with urlopen(cloud_request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except HTTPError as exc:
        status = exc.code if exc.code in {400, 401, 402, 403, 404, 409, 429} else 502
        raise HTTPException(status_code=status, detail=f"Cloud IA: {_cloud_error_detail(exc)}") from exc
    except (URLError, TimeoutError) as exc:
        raise HTTPException(status_code=502, detail=f"Cloud IA indisponible: {exc}") from exc


def _extract_cloud_text(payload: Any) -> str:
    if isinstance(payload, dict):
        for key in ("content", "answer", "message", "text", "generated_text", "summary"):
            value = payload.get(key)
            if value:
                return str(value)
        if payload.get("choices") and isinstance(payload["choices"], list):
            first = payload["choices"][0] if payload["choices"] else {}
            if isinstance(first, dict):
                message = first.get("message")
                if isinstance(message, dict) and message.get("content"):
                    return str(message["content"])
                if first.get("text"):
                    return str(first["text"])
        analysis = payload.get("analysis")
        if isinstance(analysis, (dict, list)):
            return _extract_cloud_text(analysis)
        if isinstance(analysis, str):
            return analysis
        return json.dumps(payload, ensure_ascii=False, default=str)
    if isinstance(payload, list):
        return "\n".join(_extract_cloud_text(item) for item in payload)
    return str(payload or "")


def run_ai_chat(payload: AIChatIn, patient_id: int | None = None) -> dict[str, Any]:
    message = payload.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message vide")
    if not ai_chat_enabled():
        raise HTTPException(status_code=409, detail="Chat IA desactive")
    chat_mode = normalize_analysis_mode(payload.analysis_mode or ai_analysis_mode())
    max_new_tokens = analysis_mode_token_limit(chat_mode)
    cloud_url = (payload.cloud_url or "").strip()
    cloud_token = (payload.cloud_token or "").strip()
    # Use cloud credits directly when the doctor activated cloud IA in Settings.
    if (cloud_url and cloud_token) or cloud_ai_configured():
        provider = "cloud"
        model = LOCKED_AI_MODEL
        with connect() as conn:
            patient_context = compact_patient_context(conn, patient_id) if patient_id and payload.include_patient_context else None
            conversation_id = payload.conversation_id
            if conversation_id:
                conversation = conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone()
                if not conversation:
                    raise HTTPException(status_code=404, detail="Conversation IA introuvable")
            else:
                cur = conn.execute(
                    """
                    INSERT INTO ai_conversations (patient_id, title, provider, model, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (patient_id, conversation_title(message), provider, model, now_iso(), now_iso()),
                )
                conversation_id = cur.lastrowid
            user_row = save_chat_message(conn, conversation_id, "user", message, {"patient_id": patient_id})
            messages = build_chat_messages(message, patient_context, payload.system_prompt_prefix)
            ensure_ai_usage_budget(conn, estimate_messages_tokens(messages) + max_new_tokens)

        request_payload = {"messages": [asdict(item) for item in messages], "action_type": "chat", "max_tokens": max_new_tokens}

        def call_cloud_chat() -> dict[str, Any]:
            if cloud_url and cloud_token:
                return _cloud_ai_request_with_token(cloud_url, cloud_token, "/api/me/ai/chat", request_payload, timeout=90)
            return _cloud_ai_request("/api/me/ai/chat", request_payload, timeout=90)

        try:
            cloud_response = call_cloud_chat()
        except HTTPException as exc:
            fallback_action = _cloud_chat_fallback_action(payload.cloud_action_type)
            if not _is_missing_ai_key_error(getattr(exc, "detail", exc)):
                raise
            request_payload["action_type"] = fallback_action
            cloud_response = call_cloud_chat()
        answer = _extract_cloud_text(cloud_response).strip()
        if not answer:
            raise HTTPException(status_code=502, detail="Cloud IA: reponse vide")
        if AI_DECISION_SUPPORT_WARNING not in answer:
            answer = f"{answer}\n\n{AI_DECISION_SUPPORT_WARNING}"
        output_tokens = estimate_text_tokens(answer)
        with connect() as conn:
            assistant_row = save_chat_message(
                conn,
                conversation_id,
                "assistant",
                answer,
                {"provider": provider, "model": model, "patient_id": patient_id},
            )
            conn.execute(
                "UPDATE ai_conversations SET provider = ?, model = ?, updated_at = ? WHERE id = ?",
                (provider, model, now_iso(), conversation_id),
            )
            log_ai_usage(
                conn,
                "chat",
                model,
                estimate_messages_tokens(messages),
                output_tokens,
                estimate_messages_tokens(messages) + output_tokens,
                patient_id=patient_id,
                conversation_id=conversation_id,
                analysis_mode=chat_mode,
            )
            conversation = dict(conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone())
            rows = rows_to_dicts(conn.execute(
                "SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC",
                (conversation_id,),
            ).fetchall())
        audit("create", "ai_conversations", conversation_id, "Chat IA cloud")
        return {
            "conversation": conversation,
            "messages": rows,
            "user_message": user_row,
            "assistant_message": assistant_row,
            "safety_note": AI_DECISION_SUPPORT_WARNING,
            "provider": provider,
            "model": model,
            "credits_used": cloud_response.get("credits_used") or cloud_response.get("cost"),
            "credits_remaining": cloud_response.get("credits_remaining"),
        }

    provider = normalize_ai_provider(payload.provider or get_setting("AI_PROVIDER"))
    if provider == "disabled":
        raise HTTPException(status_code=409, detail="AI medical chat unavailable")
    api_key = ai_api_key_for_provider(provider)
    if not api_key:
        raise HTTPException(status_code=409, detail="ClÃ© API manquante (Contactez l'administrateur)")
    model = payload.model or ai_model_for_provider(provider)

    # === CREDIT CHECK (before any HF call) ===
    doctor_id = _doctor_id_from_request()
    cost = check_credits_or_raise(doctor_id, "chat")

    with connect() as conn:
        patient_context = compact_patient_context(conn, patient_id) if patient_id and payload.include_patient_context else None
        conversation_id = payload.conversation_id
        if conversation_id:
            conversation = conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone()
            if not conversation:
                raise HTTPException(status_code=404, detail="Conversation IA introuvable")
        else:
            cur = conn.execute(
                """
                INSERT INTO ai_conversations (patient_id, title, provider, model, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (patient_id, conversation_title(message), provider, model, now_iso(), now_iso()),
            )
            conversation_id = cur.lastrowid
        user_row = save_chat_message(conn, conversation_id, "user", message, {"patient_id": patient_id})
        messages = build_chat_messages(message, patient_context, payload.system_prompt_prefix)
        estimated_input_tokens = estimate_messages_tokens(messages)
        estimated_output_tokens = max_new_tokens
        ensure_ai_usage_budget(conn, estimated_input_tokens + estimated_output_tokens)
    try:
        response = make_chat_provider(provider, model, max_new_tokens=max_new_tokens).chat(messages)
    except AIProviderError as exc:
        detail = str(exc)[:500]
        # Log failure WITHOUT deducting credits
        deduct_credits(doctor_id, "chat", cost, patient_id=patient_id, success=False, details=detail)
        raise HTTPException(status_code=502, detail=detail) from exc
    answer = response.content.strip()
    if AI_DECISION_SUPPORT_WARNING not in answer:
        answer = f"{answer}\n\n{AI_DECISION_SUPPORT_WARNING}"
    output_tokens = estimate_text_tokens(answer)
    with connect() as conn:
        assistant_row = save_chat_message(
            conn,
            conversation_id,
            "assistant",
            answer,
            {"provider": provider, "model": model, "patient_id": patient_id},
        )
        conn.execute(
            "UPDATE ai_conversations SET provider = ?, model = ?, updated_at = ? WHERE id = ?",
            (provider, model, now_iso(), conversation_id),
        )
        log_ai_usage(
            conn,
            "chat",
            model,
            estimate_messages_tokens(messages),
            output_tokens,
            estimate_messages_tokens(messages) + output_tokens,
            patient_id=patient_id,
            conversation_id=conversation_id,
            analysis_mode=chat_mode,
        )
        conversation = dict(conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone())
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC",
            (conversation_id,),
        ).fetchall())
    audit("create", "ai_conversations", conversation_id, f"Chat IA {provider}")
    # === DEDUCT CREDITS on success ===
    deduct_credits(doctor_id, "chat", cost, patient_id=patient_id, success=True,
                   details=f"conversation={conversation_id}")
    sub_state = subscription_state(doctor_id)
    return {
        "conversation": conversation,
        "messages": rows,
        "user_message": user_row,
        "assistant_message": assistant_row,
        "safety_note": AI_DECISION_SUPPORT_WARNING,
        "provider": provider,
        "model": model,
        "credits_used": cost,
        "credits_remaining": sub_state["remaining_credits"],
    }


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


class TunnelManager:
    def __init__(self):
        self.process = None
        self.public_url = ""
        self.status = "stopped"
        self.error = ""
        self._lock = threading.Lock()
        self._should_run = False
        self._restart_count = 0
        self._max_restarts = 3
        self._reader_thread = None
        self._watchdog_thread = None

    def find_binary(self):
        candidates = []
        configured = (os.environ.get("CLOUDFLARED_PATH") or "").strip()
        if configured:
            candidates.append(Path(configured))
        if sys.platform == "win32":
            candidates.append(ROOT / "bin" / "cloudflared.exe")
            candidates.append(ROOT / "binaries" / "cloudflared-x86_64-pc-windows-msvc.exe")
            candidates.append(ROOT / "binaries" / "cloudflared.exe")
            candidates.append(ROOT / "src-tauri" / "binaries" / "cloudflared-x86_64-pc-windows-msvc.exe")
            candidates.append(ROOT / "src-tauri" / "binaries" / "cloudflared.exe")
            candidates.append(Path(os.environ.get("ProgramFiles", "C:\\Program Files")) / "cloudflared" / "cloudflared.exe")
            candidates.append(Path(os.environ.get("ProgramFiles(x86)", "C:\\Program Files (x86)")) / "cloudflared" / "cloudflared.exe")
            candidates.append(Path.home() / "cloudflared" / "cloudflared.exe")
        else:
            candidates.append(ROOT / "bin" / "cloudflared")
            candidates.append(ROOT / "binaries" / "cloudflared")
            candidates.append(Path("/usr/local/bin/cloudflared"))
            candidates.append(Path("/usr/bin/cloudflared"))
            candidates.append(Path.home() / ".cloudflared" / "cloudflared")
        for candidate in candidates:
            if candidate.is_file():
                return str(candidate)
        import shutil
        found = shutil.which("cloudflared")
        return found

    def _spawn_process(self) -> bool:
        binary = self.find_binary()
        if not binary:
            self.status = "error"
            self.error = "cloudflared non trouve"
            return False
        self.status = "starting"
        self.error = ""
        self.public_url = ""
        try:
            creation_flags = 0
            if sys.platform == "win32":
                creation_flags = subprocess.CREATE_NO_WINDOW
            self.process = subprocess.Popen(
                [binary, "tunnel", "--url", "http://127.0.0.1:8000"],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                creationflags=creation_flags,
            )
        except Exception as exc:
            self.status = "error"
            self.error = str(exc)
            return False
        self._reader_thread = threading.Thread(target=self._read_output, daemon=True)
        self._reader_thread.start()
        return True

    def start(self) -> dict[str, str]:
        with self._lock:
            self._should_run = True
            self._restart_count = 0
            if self.process and self.process.poll() is None:
                if self.public_url:
                    self.status = "running"
                elif self.status not in {"starting", "running"}:
                    self.status = "starting"
                return {"ok": True, "status": self.status, "url": self.public_url}
            ok = self._spawn_process()
            if not ok:
                self._should_run = False
                return {"ok": False, "status": self.status, "error": self.error}

        # Start watchdog for auto-restart
        if self._watchdog_thread is None or not self._watchdog_thread.is_alive():
            self._watchdog_thread = threading.Thread(target=self._watchdog, daemon=True)
            self._watchdog_thread.start()
        return {"ok": True, "status": "starting", "url": ""}

    def _read_output(self) -> None:
        """Background thread: read cloudflared stdout looking for the public URL."""
        url_pattern = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")
        proc = self.process
        if not proc or not proc.stdout:
            return
        for line in iter(proc.stdout.readline, ""):
            try:
                match = url_pattern.search(line or "")
            except Exception:
                continue
            if not match:
                continue
            url = match.group(0)
            with self._lock:
                self.public_url = url
                self.status = "running"
                self._restart_count = 0
            # Persist OUTSIDE the lock; isolate exceptions so loop continues
            try:
                set_setting("PUBLIC_PC_UPLOAD_URL", url)
            except Exception:
                pass
            try:
                set_setting("UPLOAD_MODE", "remote")
            except Exception:
                pass
        with self._lock:
            if self.status == "starting":
                self.status = "error"
                self.error = "cloudflared s'est arrete sans produire une URL"
            elif self.status == "running":
                self.status = "stopped"
                self.public_url = ""

    def _watchdog(self) -> None:
        """Auto-restart cloudflared if it dies while _should_run is True."""
        import time
        while self._should_run:
            time.sleep(5)
            with self._lock:
                if not self._should_run:
                    break
                alive = self.process is not None and self.process.poll() is None
                if alive or self.status == "starting":
                    continue
                # Process died â€” attempt restart
                if self._restart_count >= self._max_restarts:
                    self.status = "error"
                    self.error = f"Tunnel echoue {self._max_restarts} fois. Retour au mode local."
                    self._should_run = False
                    set_setting("UPLOAD_MODE", "local")
                    set_setting("PUBLIC_PC_UPLOAD_URL", "")
                    break
                self._restart_count += 1
                self._spawn_process()

    def stop(self) -> dict[str, str]:
        with self._lock:
            self._should_run = False  # tell watchdog to stop
            if self.process and self.process.poll() is None:
                try:
                    self.process.terminate()
                    self.process.wait(timeout=5)
                except Exception:
                    try:
                        self.process.kill()
                    except Exception:
                        pass
            self.process = None
            self.public_url = ""
            self.status = "stopped"
            self.error = ""
            self._restart_count = 0
            set_setting("PUBLIC_PC_UPLOAD_URL", "")
            set_setting("UPLOAD_MODE", "local")
        return {"ok": True, "status": "stopped"}

    def get_status(self) -> dict[str, Any]:
        with self._lock:
            alive = self.process is not None and self.process.poll() is None
            if not alive and self.status == "running":
                self.status = "stopped"
                self.public_url = ""
            binary_path = self.find_binary()
            return {
                "status": self.status,
                "url": self.public_url,
                "error": self.error,
                "binary_found": binary_path is not None,
                "binary_path": binary_path or "",
                "should_run": self._should_run,
                "restart_count": self._restart_count,
            }


tunnel_manager = TunnelManager()


def _dpapi_protect(data: bytes) -> bytes:
    if sys.platform != "win32":
        raise OSError("DPAPI unavailable")
    import ctypes
    import ctypes.wintypes

    class DataBlob(ctypes.Structure):
        _fields_ = [("cbData", ctypes.wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    in_buffer = ctypes.create_string_buffer(data)
    in_blob = DataBlob(len(data), ctypes.cast(in_buffer, ctypes.POINTER(ctypes.c_char)))
    out_blob = DataBlob()
    description = ctypes.create_unicode_buffer("CardioCabinetAI")
    ok = ctypes.windll.crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        description,
        None,
        None,
        None,
        0,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError("CryptProtectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)


def _dpapi_unprotect(data: bytes) -> bytes:
    if sys.platform != "win32":
        raise OSError("DPAPI unavailable")
    import ctypes
    import ctypes.wintypes

    class DataBlob(ctypes.Structure):
        _fields_ = [("cbData", ctypes.wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    in_buffer = ctypes.create_string_buffer(data)
    in_blob = DataBlob(len(data), ctypes.cast(in_buffer, ctypes.POINTER(ctypes.c_char)))
    out_blob = DataBlob()
    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        None,
        None,
        None,
        0,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError("CryptUnprotectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out_blob.pbData)


def _local_secret_key() -> bytes:
    DATA.mkdir(parents=True, exist_ok=True)
    key_path = DATA / ".ai_secret_key"
    if not key_path.exists():
        key_path.write_bytes(secrets.token_bytes(32))
        try:
            os.chmod(key_path, 0o600)
        except Exception:
            pass
    return key_path.read_bytes()


def _xor_stream(data: bytes, key: bytes) -> bytes:
    output = bytearray()
    counter = 0
    while len(output) < len(data):
        block = hashlib.sha256(key + counter.to_bytes(8, "big")).digest()
        output.extend(block)
        counter += 1
    return bytes(value ^ output[index] for index, value in enumerate(data))


def encrypt_secret(value: str) -> str:
    if not value:
        return ""
    if value.startswith("enc:dpapi:") or value.startswith("enc:local:"):
        return value
    raw = value.encode("utf-8")
    encrypted = _xor_stream(raw, _local_secret_key())
    return "enc:local:" + base64.b64encode(encrypted).decode("ascii")


def decrypt_secret(value: str) -> str:
    if not value:
        return ""
    try:
        if value.startswith("enc:dpapi:"):
            payload = base64.b64decode(value.split(":", 2)[2])
            return _dpapi_unprotect(payload).decode("utf-8")
        if value.startswith("enc:local:"):
            payload = base64.b64decode(value.split(":", 2)[2])
            return _xor_stream(payload, _local_secret_key()).decode("utf-8")
    except Exception:
        return ""
    return value


def secret_env_value(key: str) -> str:
    env_names = SECRET_ENV_ALIASES.get(key, ())
    fallback = SECRET_ENV_KEYS.get(key)
    if fallback:
        env_names = (*env_names, fallback)
    for env_name in env_names:
        value = (os.environ.get(env_name) or "").strip()
        if value:
            return value
    return ""


def get_setting(key: str) -> str:
    key = str(key or "").upper()
    with connect() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    if row:
        if key in SECRET_SETTING_KEYS:
            return decrypt_secret(row["value"]) or secret_env_value(key)
        return row["value"]
    mirror = SETTING_MIRRORS.get(key)
    if mirror:
        with connect() as conn:
            mirror_row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (mirror,)).fetchone()
        if mirror_row:
            return mirror_row["value"]
    if key in SECRET_SETTING_KEYS:
        return secret_env_value(key)
    return DEFAULT_SETTINGS.get(key, DEFAULT_SETTINGS.get(mirror or "", ""))


def set_setting(key: str, value: str) -> None:
    key = str(key or "").upper()
    mirror = SETTING_MIRRORS.get(key)
    keys_to_write = [key]
    if mirror and mirror not in keys_to_write:
        keys_to_write.append(mirror)
    with connect() as conn:
        for current_key in keys_to_write:
            stored_value = encrypt_secret(value) if current_key in SECRET_SETTING_KEYS else value
            conn.execute(
                "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                (current_key, stored_value, now_iso()),
            )
        if key.startswith("AI_"):
            sync_ai_settings_snapshot(conn)


def get_all_settings(include_secret_values: bool = False) -> dict[str, str]:
    result = dict(DEFAULT_SETTINGS)
    with connect() as conn:
        for row in conn.execute("SELECT key, value FROM app_settings").fetchall():
            key = row["key"]
            value = row["value"]
            if key in SECRET_SETTING_KEYS:
                decrypted = decrypt_secret(value)
                result[key] = decrypted if include_secret_values else ""
                result[f"{key}_CONFIGURED"] = "true" if decrypted else "false"
            else:
                result[key] = value
    for key in SECRET_SETTING_KEYS:
        result.setdefault(f"{key}_CONFIGURED", "false")
        if result.get(f"{key}_CONFIGURED") != "true" and secret_env_value(key):
            result[f"{key}_CONFIGURED"] = "true"
    for key, mirror in SETTING_MIRRORS.items():
        primary = result.get(key, "")
        secondary = result.get(mirror, "")
        chosen = primary or secondary or DEFAULT_SETTINGS.get(key, "") or DEFAULT_SETTINGS.get(mirror, "")
        result[key] = chosen
        result[mirror] = chosen
    result["AI_LOCKED_MODEL"] = LOCKED_AI_MODEL
    return result

app = FastAPI(title="Cardio Cabinet Local", version="1.0.0")
app.include_router(legacy_sql_import_router)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=".*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch-all handler ensuring CORS headers are present on every error response."""
    status = 500
    detail = "Erreur serveur interne"
    if isinstance(exc, HTTPException):
        status = exc.status_code
        detail = exc.detail
    # Echo the requesting origin so the header stays valid even for
    # credentialed requests (a literal "*" is rejected by browsers then).
    origin = request.headers.get("origin") or "*"
    return JSONResponse(
        status_code=status,
        content={"detail": detail},
        headers={
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "*",
            "Access-Control-Allow-Headers": "*",
            "Vary": "Origin",
        },
    )


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def rows_to_dicts(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    return [dict(row) for row in rows]


def setting_enabled_value(value: Any) -> bool:
    return str(value or "").strip().lower() in {"1", "true", "yes", "oui", "on"}


def hijama_management_enabled() -> bool:
    return setting_enabled_value(get_setting("HIJAMA_MANAGEMENT_ENABLED"))


def normalize_db_datetime(value: Any, default_time: str = HIJAMA_DEFAULT_TIME) -> str:
    text = str(value or "").strip().replace("T", " ")
    if not text:
        return now_iso()
    if len(text) == 10:
        text = f"{text} {default_time}"
    if len(text) == 16:
        text = f"{text}:00"
    return text


def iso_date_from_db_datetime(value: Any) -> str:
    return str(value or "").replace("T", " ")[:10]


def month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    first = datetime(year, month, 1)
    if month == 12:
        after = datetime(year + 1, 1, 1)
    else:
        after = datetime(year, month + 1, 1)
    return first, after


def payment_status_for_fee(visit_fee: float, fee_paid: float) -> str:
    if visit_fee > 0 and fee_paid >= visit_fee:
        return "paid"
    if fee_paid > 0:
        return "partial"
    return "pending"


def _gregorian_to_jd(year: int, month: int, day: int) -> float:
    if month <= 2:
        year -= 1
        month += 12
    a = math.floor(year / 100)
    b = 2 - a + math.floor(a / 4)
    return (
        math.floor(365.25 * (year + 4716))
        + math.floor(30.6001 * (month + 1))
        + day
        + b
        - 1524.5
    )


def _islamic_to_jd(year: int, month: int, day: int) -> float:
    return (
        day
        + math.ceil(29.5 * (month - 1))
        + (year - 1) * 354
        + math.floor((3 + 11 * year) / 30)
        + 1948439.5
        - 1
    )


def _civil_hijri_from_gregorian(year: int, month: int, day: int) -> dict[str, Any]:
    jd = math.floor(_gregorian_to_jd(year, month, day)) + 0.5
    hijri_year = math.floor((30 * (jd - 1948439.5) + 10646) / 10631)
    hijri_month = min(12, math.ceil((jd - (29 + _islamic_to_jd(hijri_year, 1, 1))) / 29.5) + 1)
    hijri_day = int(jd - _islamic_to_jd(hijri_year, hijri_month, 1) + 1)
    return {
        "day": hijri_day,
        "month": hijri_month,
        "year": hijri_year,
        "month_label": HIJRI_MONTH_NAMES[hijri_month] if 0 < hijri_month < len(HIJRI_MONTH_NAMES) else str(hijri_month),
        "source": "local-civil",
    }


def _fallback_hijri_calendar(year: int, month: int) -> list[dict[str, Any]]:
    first, after = month_bounds(year, month)
    days: list[dict[str, Any]] = []
    cursor = first
    while cursor < after:
        h = _civil_hijri_from_gregorian(cursor.year, cursor.month, cursor.day)
        days.append({
            "date": cursor.strftime("%Y-%m-%d"),
            "hijri_day": h["day"],
            "hijri_month": h["month"],
            "hijri_year": h["year"],
            "hijri_month_label": h["month_label"],
            "hijri_label": f"{h['day']} {h['month_label']} {h['year']} AH",
            "source": h["source"],
        })
        cursor += timedelta(days=1)
    return days


def _fetch_hijri_calendar_from_aladhan(year: int, month: int) -> list[dict[str, Any]]:
    url = f"https://api.aladhan.com/v1/gToHCalendar/{month}/{year}"
    req = UrlRequest(url, headers={"User-Agent": "MediSmart-Hijama/1.0"})
    with urlopen(req, timeout=8) as response:
        raw = response.read().decode("utf-8")
    payload = json.loads(raw)
    if not isinstance(payload, dict) or not payload.get("data"):
        raise ValueError("AlAdhan calendar response is empty")
    rows: list[dict[str, Any]] = []
    for item in payload.get("data") or []:
        gregorian = item.get("gregorian") or {}
        hijri = item.get("hijri") or {}
        g_day = int(gregorian.get("day") or 0)
        g_month = int((gregorian.get("month") or {}).get("number") or month)
        g_year = int(gregorian.get("year") or year)
        h_day = int(hijri.get("day") or 0)
        h_month = int((hijri.get("month") or {}).get("number") or 0)
        h_year = int(hijri.get("year") or 0)
        h_month_label = (hijri.get("month") or {}).get("en") or (
            HIJRI_MONTH_NAMES[h_month] if 0 < h_month < len(HIJRI_MONTH_NAMES) else str(h_month)
        )
        rows.append({
            "date": f"{g_year:04d}-{g_month:02d}-{g_day:02d}",
            "hijri_day": h_day,
            "hijri_month": h_month,
            "hijri_year": h_year,
            "hijri_month_label": h_month_label,
            "hijri_label": f"{h_day} {h_month_label} {h_year} AH",
            "source": "aladhan",
        })
    return rows


def get_hijri_calendar_for_month(conn: sqlite3.Connection, year: int, month: int, refresh: bool = False) -> tuple[list[dict[str, Any]], str, str]:
    cache_key = f"{year:04d}-{month:02d}"
    cached = conn.execute(
        "SELECT payload_json, source, fetched_at FROM hijri_calendar_cache WHERE cache_key = ?",
        (cache_key,),
    ).fetchone()
    if cached and not refresh:
        try:
            fetched = datetime.fromisoformat(str(cached["fetched_at"]).replace("Z", ""))
            if datetime.now() - fetched < timedelta(days=7):
                return json.loads(cached["payload_json"]), cached["source"], cached["fetched_at"]
        except Exception:
            pass
    try:
        days = _fetch_hijri_calendar_from_aladhan(year, month)
        fetched_at = now_iso()
        conn.execute(
            """INSERT INTO hijri_calendar_cache(cache_key, year, month, payload_json, source, fetched_at)
               VALUES(?,?,?,?,?,?)
               ON CONFLICT(cache_key) DO UPDATE SET
                 payload_json=excluded.payload_json,
                 source=excluded.source,
                 fetched_at=excluded.fetched_at""",
            (cache_key, year, month, json.dumps(days), "aladhan", fetched_at),
        )
        return days, "aladhan", fetched_at
    except Exception:
        if cached:
            return json.loads(cached["payload_json"]), f"{cached['source']}-cache", cached["fetched_at"]
        days = _fallback_hijri_calendar(year, month)
        return days, "local-civil", now_iso()


def hijri_for_date(conn: sqlite3.Connection, date_text: str) -> dict[str, Any]:
    try:
        day = datetime.fromisoformat(date_text[:10])
    except Exception:
        day = datetime.now()
    days, source, _ = get_hijri_calendar_for_month(conn, day.year, day.month)
    for row in days:
        if row["date"] == day.strftime("%Y-%m-%d"):
            return {**row, "source": row.get("source") or source}
    fallback = _civil_hijri_from_gregorian(day.year, day.month, day.day)
    return {
        "date": day.strftime("%Y-%m-%d"),
        "hijri_day": fallback["day"],
        "hijri_month": fallback["month"],
        "hijri_year": fallback["year"],
        "hijri_month_label": fallback["month_label"],
        "hijri_label": f"{fallback['day']} {fallback['month_label']} {fallback['year']} AH",
        "source": fallback["source"],
    }


def _norm_clinical_text(*values: Any) -> str:
    raw = " ".join(str(v or "") for v in values)
    raw = unicodedata.normalize("NFKD", raw)
    raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    return raw.lower()


def _has_rx(text: str, *patterns: str) -> bool:
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in patterns)


def _is_positive_value(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = _norm_clinical_text(value).strip()
    return bool(text) and text not in {"0", "false", "faux", "non", "no", "none", "aucun", "ras", "normal", "-"}


def _specialty_positive(data: dict[str, Any], *keys: str) -> bool:
    return any(key in data and _is_positive_value(data.get(key)) for key in keys)


def dashboard_cardio_stats(conn: sqlite3.Connection) -> dict[str, int]:
    patient_columns = {row["name"] for row in conn.execute("PRAGMA table_info(patients)").fetchall()}
    text_columns = [
        col for col in (
            "maladies",
            "antecedents",
            "antecedents_chirurgicaux",
            "antecedents_familiaux",
            "antecedents_gyneco",
            "autres_antecedents",
            "notes_importantes",
        )
        if col in patient_columns
    ]
    select_cols = ", ".join(["id", *text_columns])
    patients = rows_to_dicts(conn.execute(f"SELECT {select_cols} FROM patients").fetchall())

    profiles = {
        row["patient_id"]: dict(row)
        for row in conn.execute("SELECT * FROM cardio_profiles").fetchall()
    }

    diagnosis_text: dict[int, str] = {}
    for row in conn.execute(
        """
        SELECT patient_id, GROUP_CONCAT(COALESCE(diagnosis, '') || ' ' || COALESCE(notes, ''), ' ') AS txt
        FROM cardio_diagnoses
        GROUP BY patient_id
        """
    ).fetchall():
        diagnosis_text[row["patient_id"]] = row["txt"] or ""

    visit_text: dict[int, str] = {}
    for row in conn.execute(
        """
        SELECT patient_id,
               GROUP_CONCAT(
                 COALESCE(motif, '') || ' ' ||
                 COALESCE(histoire, '') || ' ' ||
                 COALESCE(examens, '') || ' ' ||
                 COALESCE(diagnostics, '') || ' ' ||
                 COALESCE(traitements, ''),
                 ' '
               ) AS txt
        FROM visits
        GROUP BY patient_id
        """
    ).fetchall():
        visit_text[row["patient_id"]] = row["txt"] or ""

    specialty_data: dict[int, list[dict[str, Any]]] = {}
    specialty_text: dict[int, str] = {}
    for row in conn.execute("SELECT patient_id, data_json FROM patient_specialty_data").fetchall():
        try:
            data = json.loads(row["data_json"] or "{}")
        except Exception:
            data = {}
        if isinstance(data, dict):
            specialty_data.setdefault(row["patient_id"], []).append(data)
            specialty_text[row["patient_id"]] = " ".join(
                [specialty_text.get(row["patient_id"], ""), *[str(v or "") for v in data.values()]]
            )

    stats = {"hta": 0, "diabete": 0, "cad": 0, "hf": 0, "acfa": 0, "high_risk": 0}
    for patient in patients:
        patient_id = patient["id"]
        profile = profiles.get(patient_id, {})
        specs = specialty_data.get(patient_id, [])
        text = _norm_clinical_text(
            *[patient.get(col) for col in text_columns],
            diagnosis_text.get(patient_id, ""),
            visit_text.get(patient_id, ""),
            specialty_text.get(patient_id, ""),
        )

        has_hta = bool(profile.get("hypertension")) or any(
            _specialty_positive(data, "hta", "hypertension", "treated_hypertension") for data in specs
        ) or _has_rx(text, r"\bhta\b", r"hypertension", r"hypertendu")

        has_diabete = bool(profile.get("diabetes")) or any(
            _specialty_positive(data, "diabete", "diabetes") for data in specs
        ) or _has_rx(text, r"diabet", r"\bdt[12]\b")

        has_cad = bool(profile.get("previous_infarction") or profile.get("previous_angioplasty") or profile.get("previous_bypass")) or _has_rx(
            text,
            r"coronar",
            r"\bcad\b",
            r"infarct",
            r"\bidm\b",
            r"angioplast",
            r"\bstent\b",
            r"pontage",
            r"bypass",
            r"\bangor\b",
        )

        has_hf = bool(profile.get("heart_failure")) or _has_rx(
            text,
            r"insuffisance\s+card",
            r"heart\s+failure",
            r"\bicc\b",
            r"\bic\b",
            r"fevg\s*(basse|alteree|reduite)",
            r"decompensation\s+card",
        )

        has_acfa = any(
            _has_rx(_norm_clinical_text(data.get("rythme")), r"acfa", r"fibrillation", r"\bfa\b", r"flutter")
            for data in specs
        ) or _has_rx(text, r"acfa", r"fibrillation\s+auric", r"\bfa\b", r"flutter", r"arythm")

        has_major_event = bool(profile.get("previous_stroke") or profile.get("vascular_disease")) or _has_rx(
            text,
            r"\bavc\b",
            r"\bait\b",
            r"stroke",
            r"arteriopath",
            r"vasculaire",
            r"haut\s+risque",
            r"risque\s+eleve",
        )
        has_high_risk = has_major_event or has_cad or has_hf or (has_hta and has_diabete)

        stats["hta"] += int(has_hta)
        stats["diabete"] += int(has_diabete)
        stats["cad"] += int(has_cad)
        stats["hf"] += int(has_hf)
        stats["acfa"] += int(has_acfa)
        stats["high_risk"] += int(has_high_risk)

    stats["abnormal_ecg"] = conn.execute(
        "SELECT COUNT(*) AS total FROM ecg_records WHERE severity IN ('abnormal','critical')"
    ).fetchone()["total"]
    stats["urgent_today"] = conn.execute(
        "SELECT COUNT(*) AS total FROM appointments WHERE status = 'urgent' AND date(scheduled_at) = date('now', 'localtime')"
    ).fetchone()["total"]
    return stats


def parse_iso_datetime(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00").replace(" ", "T"))


def format_doctor_template_name(value: str) -> str:
    cleaned = re.sub(r"^dr\.?\s*", "", str(value or "").strip(), flags=re.I)
    parts = [re.sub(r"[.,;:]+$", "", part) for part in re.split(r"\s+", cleaned) if part]
    if not parts:
        return "CHIALI. M.KAMEL"
    if len(parts) == 1:
        return parts[0].upper()
    if len(parts) == 2:
        return f"{parts[0].upper()}. {parts[1].upper()}"
    middle_initial = parts[1][:1].upper()
    tail = " ".join(parts[2:]).upper()
    return f"{parts[0].upper()}. {middle_initial}.{tail}".strip()


def format_doctor_display_name(value: str) -> str:
    cleaned = re.sub(r"^dr\.?\s*", "", str(value or "").strip(), flags=re.I)
    return f"Dr. {cleaned}" if cleaned else "Dr. Nom Prenom"


def parse_optional_datetime(value: Any) -> datetime:
    text = str(value or "").strip()
    if not text:
        return datetime.now()
    try:
        return parse_iso_datetime(text)
    except Exception:
        return datetime.now()


def format_display_date(value: Any) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    try:
        return parse_iso_datetime(text).strftime("%d/%m/%Y")
    except Exception:
        return text


def normalized_template_phone(value: Any) -> str:
    text = str(value or "").strip()
    text = re.sub(r"\s*/+\s*$", "", text)
    text = re.sub(r"[.\s]+$", "", text)
    return text or "07 76 12 63 34"


def normalized_template_email(value: Any) -> str:
    text = str(value or "").strip().strip("/")
    return text or "kchiali@gmail.com"


def normalized_template_address(value: Any, city: Any) -> str:
    text = str(value or "").strip().strip("/")
    city_text = str(city or "").strip()
    compact_text = re.sub(r"\s+", "", text).lower()
    compact_city = re.sub(r"\s+", "", city_text).lower()
    if not text or compact_text == compact_city:
        return "38 ,rue Maitre ould aoudia"
    return text


def html_to_text(value: str) -> str:
    text = re.sub(r"(?i)<br\s*/?>", "\n", value or "")
    text = re.sub(r"(?i)</(p|div|h[1-6]|li|tr)>", "\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def extract_school_year(value: str) -> str:
    text = html_to_text(value)
    match = re.search(r"annee scolaire\s*([0-9]{4}\s*-\s*[0-9]{4})", text, re.I)
    if match:
        return re.sub(r"\s+", "", match.group(1))
    fallback = re.search(r"\b([0-9]{4}\s*-\s*[0-9]{4})\b", text)
    if fallback:
        return re.sub(r"\s+", "", fallback.group(1))
    return current_school_year()


def is_full_page_document(rendered_html: str) -> bool:
    lower_body = (rendered_html or "").lower()
    return "data-template-layout=\"full-page\"" in lower_body or "data-template-layout='full-page'" in lower_body


def is_standalone_print_document(rendered_html: str) -> bool:
    lower_body = (rendered_html or "").lower()
    return (
        "<!doctype" in lower_body
        or "<html" in lower_body
        or "<head" in lower_body
        or "@page" in lower_body
        or "doc-shell" in lower_body
    )


def is_sport_dispense_document(row: sqlite3.Row | dict[str, Any]) -> bool:
    title = str(row["title"] or "").lower()
    content = f"{row['rendered_text'] or ''}\n{row['body_html'] or ''}".lower()
    return "dispense sportive" in title or "de dispense de l' activite sportive" in content


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def get_remote_upload_base_url() -> str:
    """Return the public HTTPS URL when remote upload is configured."""
    pc_url = get_setting("PUBLIC_PC_UPLOAD_URL").strip().rstrip("/")
    if pc_url.startswith("https://") and "localhost" not in pc_url and "127.0.0.1" not in pc_url:
        return pc_url
    # Fallback: live tunnel URL (covers DB-write race or persistence failures)
    try:
        live = (tunnel_manager.public_url or "").strip().rstrip("/")
        if live.startswith("https://") and "trycloudflare.com" in live:
            return live
    except Exception:
        pass
    return ""


def get_local_upload_base_url() -> str:
    return f"http://{get_lan_ip()}:8000"


def get_upload_base_url() -> str:
    """Return the active URL the phone should use to reach this server."""
    mode = (get_setting("UPLOAD_MODE") or "local").strip().lower()
    remote_url = get_remote_upload_base_url()
    if mode == "remote" and remote_url:
        return remote_url
    return get_local_upload_base_url()


def mobile_upload_url(patient_id: int, token: str) -> str:
    return f"{get_upload_base_url()}/m/{patient_id}?token={quote(token, safe='')}"


def mobile_upload_endpoint(patient_id: int) -> str:
    base_url = get_upload_base_url()
    return f"{base_url}/api/patients/{patient_id}/documents/upload-mobile"


def audit(action: str, entity: str = "", entity_id: int | None = None, detail: str = "", user_id: int | None = 1) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)",
            (user_id, action, entity, entity_id, detail),
        )


def ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in columns:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def apply_light_migrations(conn: sqlite3.Connection) -> None:
    ensure_column(conn, "users", "doctor_address", "TEXT")
    ensure_column(conn, "users", "doctor_logo_b64", "TEXT")
    ensure_column(conn, "users", "hijama_enabled", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(conn, "documents", "notes", "TEXT")
    ensure_column(conn, "medications", "indication", "TEXT")
    ensure_column(conn, "medications", "dosage", "TEXT")
    ensure_column(conn, "prescriptions", "consultation_summary", "TEXT")
    ensure_column(conn, "visits", "frequence_cardiaque", "TEXT")
    ensure_column(conn, "visits", "tour_de_taille", "TEXT")
    ensure_column(conn, "visits", "hba1c", "TEXT")
    ensure_column(conn, "visits", "visit_fee", "REAL NOT NULL DEFAULT 0")
    ensure_column(conn, "visits", "fee_paid", "REAL NOT NULL DEFAULT 0")
    ensure_column(conn, "visits", "payment_status", "TEXT NOT NULL DEFAULT 'pending'")
    ensure_column(conn, "visits", "visit_type", "TEXT")
    ensure_column(conn, "visits", "legacy_consultation_id", "INTEGER")
    ensure_column(conn, "vital_signs", "heart_rate", "INTEGER")
    ensure_column(conn, "medicines_db", "specialty", "TEXT")
    ensure_column(conn, "medicines_db", "default_posology", "TEXT")
    ensure_column(conn, "medicines_db", "default_quantity", "TEXT")
    conn.execute("""CREATE TABLE IF NOT EXISTS favorite_medicines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        medicine_id INTEGER NOT NULL,
        doctor_id INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(medicine_id, doctor_id),
        FOREIGN KEY (medicine_id) REFERENCES medicines_db(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS recent_medicines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        medicine_id INTEGER NOT NULL,
        doctor_id INTEGER NOT NULL DEFAULT 1,
        last_used TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        use_count INTEGER NOT NULL DEFAULT 1,
        UNIQUE(medicine_id, doctor_id),
        FOREIGN KEY (medicine_id) REFERENCES medicines_db(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE INDEX IF NOT EXISTS idx_medicines_specialty ON medicines_db(specialty COLLATE NOCASE)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS visit_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        price REAL NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("INSERT OR IGNORE INTO visit_types (name, price, active) VALUES ('Hijama', 0, 1)")
    conn.execute("""CREATE TABLE IF NOT EXISTS hijri_calendar_cache (
        cache_key TEXT PRIMARY KEY,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'aladhan',
        fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS hijama_appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        visit_id INTEGER,
        scheduled_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled',
        notes TEXT,
        hijri_day INTEGER,
        hijri_month INTEGER,
        hijri_year INTEGER,
        hijri_label TEXT,
        hijri_source TEXT,
        series_id TEXT,
        session_index INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
        FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE SET NULL
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_hijama_date ON hijama_appointments(scheduled_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_hijama_patient ON hijama_appointments(patient_id, scheduled_at DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_hijama_series ON hijama_appointments(series_id)")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_document_analyses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        document_id INTEGER NOT NULL,
        provider TEXT NOT NULL,
        model TEXT,
        document_type TEXT,
        analysis_mode TEXT,
        summary TEXT,
        validated_summary TEXT,
        extracted_json TEXT,
        validated_extracted_json TEXT,
        risk_level TEXT,
        confidence REAL,
        status TEXT NOT NULL DEFAULT 'draft',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        validated_by_doctor_at TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    )""")
    ensure_column(conn, "ai_document_analyses", "analysis_mode", "TEXT")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usage_type TEXT NOT NULL,
        patient_id INTEGER,
        document_id INTEGER,
        conversation_id INTEGER,
        analysis_id INTEGER,
        model TEXT NOT NULL,
        analysis_mode TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL,
        FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE SET NULL,
        FOREIGN KEY (analysis_id) REFERENCES ai_document_analyses(id) ON DELETE SET NULL
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS extracted_lab_values (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        document_id INTEGER NOT NULL,
        analyte TEXT NOT NULL,
        value TEXT,
        unit TEXT,
        reference_range TEXT,
        abnormal_flag TEXT,
        source_ai_analysis_id INTEGER,
        doctor_confirmed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
        FOREIGN KEY (source_ai_analysis_id) REFERENCES ai_document_analyses(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        provider TEXT NOT NULL DEFAULT 'disabled',
        model_name TEXT,
        openai_base_url TEXT,
        local_base_url TEXT,
        require_manual_consent INTEGER NOT NULL DEFAULT 1,
        auto_document_analysis INTEGER NOT NULL DEFAULT 0,
        max_file_mb REAL NOT NULL DEFAULT 10,
        chat_enabled INTEGER NOT NULL DEFAULT 1,
        document_ai_enabled INTEGER NOT NULL DEFAULT 1,
        analysis_mode TEXT NOT NULL DEFAULT 'normal',
        max_tokens INTEGER NOT NULL DEFAULT 384,
        monthly_token_limit INTEGER NOT NULL DEFAULT 20000,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    ensure_column(conn, "ai_settings", "chat_enabled", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "ai_settings", "document_ai_enabled", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "ai_settings", "analysis_mode", "TEXT NOT NULL DEFAULT 'normal'")
    ensure_column(conn, "ai_settings", "max_tokens", "INTEGER NOT NULL DEFAULT 384")
    ensure_column(conn, "ai_settings", "monthly_token_limit", "INTEGER NOT NULL DEFAULT 20000")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        title TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        safety_note TEXT,
        metadata_json TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE
    )""")
    ensure_column(conn, "ai_document_analyses", "validated_summary", "TEXT")
    ensure_column(conn, "ai_document_analyses", "validated_extracted_json", "TEXT")
    ensure_column(conn, "ai_document_analyses", "updated_at", "TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP")
    ensure_column(conn, "ai_document_analyses", "analysis_mode", "TEXT")
    ensure_column(conn, "lab_results", "glucose", "REAL")
    ensure_column(conn, "lab_results", "hba1c", "REAL")
    ensure_column(conn, "ai_settings", "openai_base_url", "TEXT")
    ensure_column(conn, "ai_settings", "local_base_url", "TEXT")
    ensure_column(conn, "ai_settings", "chat_enabled", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "ai_settings", "document_ai_enabled", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(conn, "ai_settings", "analysis_mode", "TEXT NOT NULL DEFAULT 'short'")
    ensure_column(conn, "ai_settings", "max_tokens", "INTEGER NOT NULL DEFAULT 512")
    ensure_column(conn, "ai_settings", "monthly_token_limit", "INTEGER NOT NULL DEFAULT 100000")
    ensure_column(conn, "ai_messages", "safety_note", "TEXT")
    ensure_column(conn, "ai_messages", "metadata_json", "TEXT")

    # ========== AI CREDIT SYSTEM TABLES ==========
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL UNIQUE,
        plan_name TEXT NOT NULL DEFAULT 'starter',
        monthly_credits INTEGER NOT NULL DEFAULT 50,
        used_credits INTEGER NOT NULL DEFAULT 0,
        renewal_date TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        ai_enabled INTEGER NOT NULL DEFAULT 1,
        unlimited INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_credit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL,
        action_type TEXT NOT NULL,
        credits_used INTEGER NOT NULL DEFAULT 0,
        document_id INTEGER,
        patient_id INTEGER,
        cached INTEGER NOT NULL DEFAULT 0,
        success INTEGER NOT NULL DEFAULT 1,
        details TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_analysis_cache (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cache_key TEXT NOT NULL UNIQUE,
        action_type TEXT NOT NULL,
        result_json TEXT NOT NULL,
        document_id INTEGER,
        patient_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        hit_count INTEGER NOT NULL DEFAULT 0
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ai_credit_logs_doctor ON ai_credit_logs(doctor_id, created_at DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ai_cache_key ON ai_analysis_cache(cache_key)")

    conn.execute("CREATE INDEX IF NOT EXISTS idx_patients_updated ON patients(updated_at DESC, id DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(nom, prenom)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_visits_patient_date ON visits(patient_id, date_visite DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_appointments_scheduled ON appointments(scheduled_at)")
    conn.execute("""CREATE TABLE IF NOT EXISTS anthropometric_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        measured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        weight_kg REAL,
        height_cm REAL,
        waist_circumference_cm REAL,
        head_circumference_cm REAL,
        bmi REAL,
        bmi_category TEXT,
        waist_risk TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )""")
    ensure_column(conn, "anthropometric_records", "head_circumference_cm", "REAL")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_anthropo_patient ON anthropometric_records(patient_id, measured_at DESC)")

    # â”€â”€ Data migration / import tables â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    conn.execute("""CREATE TABLE IF NOT EXISTS import_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type TEXT NOT NULL,
        source_name TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        dry_run INTEGER NOT NULL DEFAULT 0,
        on_duplicate TEXT NOT NULL DEFAULT 'skip',
        patients_total INTEGER NOT NULL DEFAULT 0,
        patients_imported INTEGER NOT NULL DEFAULT 0,
        patients_skipped INTEGER NOT NULL DEFAULT 0,
        patients_merged INTEGER NOT NULL DEFAULT 0,
        visits_imported INTEGER NOT NULL DEFAULT 0,
        errors TEXT,
        backup_path TEXT,
        mapping_json TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        finished_at TEXT
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS import_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL,
        entity TEXT,
        action TEXT,
        details TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (job_id) REFERENCES import_jobs(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS old_patient_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        old_code TEXT,
        import_job_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_import_logs_job ON import_logs(job_id)")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_old_links ON old_patient_links(patient_id, old_code)")

    # â”€â”€ Bilan (lab/exam order) module â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    conn.execute("""CREATE TABLE IF NOT EXISTS bilan_catalog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL DEFAULT 'Autre',
        description TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bilans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        visit_id INTEGER,
        requested_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        doctor_note TEXT,
        status TEXT NOT NULL DEFAULT 'requested',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bilan_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bilan_id INTEGER NOT NULL,
        catalog_id INTEGER,
        custom_name TEXT,
        result TEXT,
        result_date TEXT,
        unit TEXT,
        reference_range TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        FOREIGN KEY (bilan_id) REFERENCES bilans(id) ON DELETE CASCADE
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bilans_patient ON bilans(patient_id, requested_date DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bilan_items_bilan ON bilan_items(bilan_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bilan_catalog_cat ON bilan_catalog(category, active)")

    # â”€â”€ Patient FTS5 table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    conn.execute("""CREATE VIRTUAL TABLE IF NOT EXISTS patients_fts USING fts5(
        nom, prenom, telephone, code, adresse,
        content='patients', content_rowid='id'
    )""")

    # â”€â”€ Incremental import tracking â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    conn.execute("""CREATE TABLE IF NOT EXISTS old_record_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_name TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'file',
        old_table TEXT NOT NULL DEFAULT '',
        old_id TEXT NOT NULL,
        medismart_table TEXT NOT NULL,
        medismart_id INTEGER NOT NULL,
        checksum TEXT NOT NULL DEFAULT '',
        imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_orl_source_id ON old_record_links(source_name, old_table, old_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_orl_medismart ON old_record_links(medismart_table, medismart_id)")

    # â”€â”€ Speciality-specific patient data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    conn.execute("""CREATE TABLE IF NOT EXISTS patient_specialty_data (
        patient_id INTEGER NOT NULL,
        speciality TEXT NOT NULL,
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (patient_id, speciality),
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )""")

    # â”€â”€ Safely add extra columns to patients/visits â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    for _alter in [
        "ALTER TABLE patients ADD COLUMN extra_data TEXT DEFAULT '{}'",
        "ALTER TABLE patients ADD COLUMN antecedents TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN cin TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN tabagisme TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN antecedents_chirurgicaux TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN antecedents_familiaux TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN antecedents_gyneco TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN autres_antecedents TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN alcool TEXT DEFAULT ''",
        "ALTER TABLE patients ADD COLUMN sport TEXT DEFAULT ''",
        "ALTER TABLE visits ADD COLUMN mode_paiement TEXT DEFAULT ''",
        "ALTER TABLE import_jobs ADD COLUMN patients_updated INTEGER NOT NULL DEFAULT 0",
    ]:
        try:
            conn.execute(_alter)
        except Exception:
            pass


def protect_secret_settings(conn: sqlite3.Connection) -> None:
    for key in SECRET_SETTING_KEYS:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        if not row:
            continue
        value = row["value"] or ""
        if value.startswith("enc:dpapi:"):
            plain = decrypt_secret(value)
            if plain:
                conn.execute(
                    "UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?",
                    (encrypt_secret(plain), now_iso(), key),
                )
        elif value and not value.startswith("enc:local:"):
            conn.execute(
                "UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?",
                (encrypt_secret(value), now_iso(), key),
            )


def sync_ai_settings_snapshot(conn: sqlite3.Connection) -> None:
    """Keep a simple AI settings row for migrations/reporting while app_settings remains the source of truth."""
    settings = {
        row["key"]: row["value"]
        for row in conn.execute("SELECT key, value FROM app_settings WHERE key LIKE 'AI_%'").fetchall()
    }
    conn.execute(
        """
        INSERT INTO ai_settings
                (id, provider, model_name, openai_base_url, local_base_url, require_manual_consent,
                 auto_document_analysis, max_file_mb, chat_enabled, document_ai_enabled, analysis_mode,
                 max_tokens, monthly_token_limit, updated_at)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          provider=excluded.provider,
          model_name=excluded.model_name,
          openai_base_url=excluded.openai_base_url,
          local_base_url=excluded.local_base_url,
          require_manual_consent=excluded.require_manual_consent,
          auto_document_analysis=excluded.auto_document_analysis,
          max_file_mb=excluded.max_file_mb,
                    chat_enabled=excluded.chat_enabled,
                    document_ai_enabled=excluded.document_ai_enabled,
                    analysis_mode=excluded.analysis_mode,
                    max_tokens=excluded.max_tokens,
                    monthly_token_limit=excluded.monthly_token_limit,
          updated_at=excluded.updated_at
        """,
        (
            normalize_ai_provider(settings.get("AI_PROVIDER", DEFAULT_SETTINGS["AI_PROVIDER"])),
                        LOCKED_AI_MODEL,
            settings.get("AI_OPENAI_BASE_URL", DEFAULT_SETTINGS["AI_OPENAI_BASE_URL"]),
            settings.get("AI_LOCAL_BASE_URL", DEFAULT_SETTINGS["AI_LOCAL_BASE_URL"]),
                        1 if str(settings.get("AI_REQUIRE_MANUAL_CONSENT", "false")).lower() in {"1", "true", "yes", "oui", "on"} else 0,
            1 if str(settings.get("AI_AUTO_ANALYZE_AFTER_UPLOAD", "false")).lower() in {"1", "true", "yes", "oui", "on"} else 0,
            settings.get("AI_MAX_FILE_MB", DEFAULT_SETTINGS["AI_MAX_FILE_MB"]),
                        1 if str(settings.get("AI_CHAT_ENABLED", DEFAULT_SETTINGS["AI_CHAT_ENABLED"])).lower() in {"1", "true", "yes", "oui", "on"} else 0,
                        1 if str(settings.get("AI_DOCUMENT_AI_ENABLED", DEFAULT_SETTINGS["AI_DOCUMENT_AI_ENABLED"])).lower() in {"1", "true", "yes", "oui", "on"} else 0,
                        normalize_analysis_mode(settings.get("AI_ANALYSIS_MODE", DEFAULT_SETTINGS["AI_ANALYSIS_MODE"])),
                        parse_int_setting(settings.get("AI_MAX_TOKENS", DEFAULT_SETTINGS["AI_MAX_TOKENS"]), AI_DEFAULT_MAX_TOKENS),
                        parse_int_setting(settings.get("AI_MONTHLY_TOKEN_LIMIT", DEFAULT_SETTINGS["AI_MONTHLY_TOKEN_LIMIT"]), AI_DEFAULT_MONTHLY_TOKEN_LIMIT),
            now_iso(),
        ),
    )


def seed_visit_types(conn: sqlite3.Connection) -> None:
    """Seed default visit types for fresh installs.

    The schema creates "Hijama" independently for the optional Hijama module.
    Older builds treated that single row as "already seeded", so fresh installs
    could end up with only Hijama in the visit type dropdown.
    """
    types = [
        ("CS+ECG+ECHO", 4000),
        ("CS+ECG", 3000),
        ("ECG + AVIS CARDIO", 2000),
        ("ECG", 1000),
        ("ECHOCOEURDOPPLER", 2500),
        ("ECHODOPPLER VASCULAIRE", 3000),
        ("MAPA", 3000),
        ("ORDONNANCE", 500),
        ("CERTIFICAT", 500),
        ("CS+ECG+ECHO / UNPEF", 2000),
        ("CS+ECG+ECHO / IMPOT", 2000),
        ("CONSULTATION", 1000),
        ("DOSSIER DAS", 1000),
        ("HOLTER ECG", 3000),
        ("EPREUVE D'EFFORT", 4000),
        ("CONTROLE", 500),
    ]

    marker = conn.execute(
        "SELECT value FROM app_settings WHERE key = ?",
        ("VISIT_TYPES_SEEDED",),
    ).fetchone()
    if marker:
        return

    def visit_type_key(value: Any) -> str:
        text = re.sub(r"\s+", " ", str(value or "").strip().casefold())
        return re.sub(r"\s*/\s*", "/", text)

    existing_names = {
        visit_type_key(row["name"])
        for row in conn.execute("SELECT name FROM visit_types").fetchall()
    }

    for name, price in types:
        if visit_type_key(name) in existing_names:
            continue
        conn.execute("INSERT OR IGNORE INTO visit_types (name, price) VALUES (?, ?)", (name, price))
        existing_names.add(visit_type_key(name))
    conn.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
        ("VISIT_TYPES_SEEDED", "1", now_iso()),
    )


def insert_medicine_if_missing(conn: sqlite3.Connection, brand_name: str, values: tuple[Any, ...]) -> None:
    exists = conn.execute(
        "SELECT id FROM medicines_db WHERE lower(brand_name) = lower(?) LIMIT 1",
        (brand_name,),
    ).fetchone()
    if exists:
        return
    conn.execute(
        """INSERT INTO medicines_db
        (brand_name, dci, active_substance, form, dosage_strength, route,
         indications, contraindications, interactions, source, specialty)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        values,
    )


def seed_medicines_db(conn: sqlite3.Connection) -> None:
    """Seed or enrich medicines_db from local references and cardiology extras."""
    meds = json.loads((BACKEND / "medications_seed.json").read_text(encoding="utf-8"))
    for med in meds:
        insert_medicine_if_missing(
            conn,
            med["name"],
            (
                med["name"],
                med.get("dci", ""),
                med.get("dci", ""),
                "comprime",
                med.get("dosage", ""),
                "orale",
                med.get("indication", ""),
                json.dumps(med.get("contraindications", []), ensure_ascii=False),
                json.dumps(med.get("interactions", []), ensure_ascii=False),
                "local",
                med.get("class_name", ""),
            ),
        )
    # Extra cardiology medicines for better autocomplete coverage
    extras = [
        ("BISOPROLOL EG 5mg", "Bisoprolol", "comprime", "5 mg", "orale", "Beta-bloquant", "HTA, coronaropathie, IC"),
        ("BISOPROLOL ARROW 2.5mg", "Bisoprolol", "comprime", "2.5 mg", "orale", "Beta-bloquant", "HTA, coronaropathie, IC"),
        ("BISOPROLOL SANDOZ 10mg", "Bisoprolol", "comprime", "10 mg", "orale", "Beta-bloquant", "HTA, coronaropathie, IC"),
        ("ATORVASTATINE EG 20mg", "Atorvastatine", "comprime", "20 mg", "orale", "Statine", "Dyslipidemie"),
        ("ATORVASTATINE EG 40mg", "Atorvastatine", "comprime", "40 mg", "orale", "Statine", "Dyslipidemie"),
        ("ATORVASTATINE ARROW 10mg", "Atorvastatine", "comprime", "10 mg", "orale", "Statine", "Dyslipidemie"),
        ("RAMIPRIL 5mg", "Ramipril", "comprime", "5 mg", "orale", "IEC", "HTA, IC, post-infarctus"),
        ("RAMIPRIL 10mg", "Ramipril", "comprime", "10 mg", "orale", "IEC", "HTA, IC, post-infarctus"),
        ("AMLODIPINE 5mg", "Amlodipine", "comprime", "5 mg", "orale", "Inhibiteur calcique", "HTA, angor"),
        ("AMLODIPINE 10mg", "Amlodipine", "comprime", "10 mg", "orale", "Inhibiteur calcique", "HTA, angor"),
        ("CLOPIDOGREL 75mg", "Clopidogrel", "comprime", "75 mg", "orale", "Antiagregant", "Prevention atherothrombose"),
        ("PRASUGREL 10mg", "Prasugrel", "comprime", "10 mg", "orale", "Antiagregant", "SCA avec angioplastie"),
        ("TICAGRELOR 90mg", "Ticagrelor", "comprime", "90 mg", "orale", "Antiagregant", "SCA"),
        ("DIGOXINE 0.25mg", "Digoxine", "comprime", "0.25 mg", "orale", "Digitalique", "IC, ACFA"),
        ("SACUBITRIL/VALSARTAN 97/103mg", "Sacubitril/Valsartan", "comprime", "97/103 mg", "orale", "ARNI", "IC a FEVG reduite"),
        ("DAPAGLIFLOZINE 10mg", "Dapagliflozine", "comprime", "10 mg", "orale", "iSGLT2", "IC, diabete type 2"),
        ("EMPAGLIFLOZINE 10mg", "Empagliflozine", "comprime", "10 mg", "orale", "iSGLT2", "IC, diabete type 2"),
        ("IVABRADINE 5mg", "Ivabradine", "comprime", "5 mg", "orale", "Inhibiteur If", "IC, angor stable"),
        ("LOSARTAN 50mg", "Losartan", "comprime", "50 mg", "orale", "ARA2", "HTA, nephropathie diabetique"),
        ("VALSARTAN 80mg", "Valsartan", "comprime", "80 mg", "orale", "ARA2", "HTA, IC, post-infarctus"),
        ("CANDESARTAN 8mg", "Candesartan", "comprime", "8 mg", "orale", "ARA2", "HTA, IC"),
        ("EPLERENONE 25mg", "Eplerenone", "comprime", "25 mg", "orale", "ARM", "IC post-infarctus"),
        ("HYDROCHLOROTHIAZIDE 25mg", "Hydrochlorothiazide", "comprime", "25 mg", "orale", "Diuretique thiazidique", "HTA"),
        ("INDAPAMIDE 1.5mg LP", "Indapamide", "comprime LP", "1.5 mg", "orale", "Diuretique thiazidique-like", "HTA"),
        ("WARFARINE 5mg", "Warfarine", "comprime", "5 mg", "orale", "AVK", "Prevention thrombo-embolique"),
        ("HEPARINE SODIQUE 5000 UI/ml", "Heparine sodique", "injectable", "5000 UI/ml", "IV/SC", "Anticoagulant", "Thrombose, embolie"),
        ("ENOXAPARINE 4000 UI", "Enoxaparine", "injectable", "4000 UI", "SC", "HBPM", "Prevention TVP, SCA"),
        ("NITROGLICERINE 0.15mg", "Trinitrine", "sublingual", "0.15 mg", "sublinguale", "Derive nitre", "Crise angineuse"),
        ("ISOSORBIDE DINITRATE 20mg", "Isosorbide dinitrate", "comprime", "20 mg", "orale", "Derive nitre", "Angor, IC"),
        ("TRIMETAZIDINE 35mg", "Trimetazidine", "comprime MR", "35 mg", "orale", "Anti-ischemique", "Angor stable"),
    ]
    for brand, dci, form, strength, route, cls, indic in extras:
        exists = conn.execute("SELECT id FROM medicines_db WHERE brand_name = ?", (brand,)).fetchone()
        if not exists:
            conn.execute(
                """INSERT INTO medicines_db
                (brand_name, dci, active_substance, form, dosage_strength, route, indications, source, specialty)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'local', ?)""",
                (brand, dci, dci, form, strength, route, f"{cls}: {indic}", cls),
            )

    # ================================================================
    # COMPREHENSIVE ALGERIAN MEDICINE DATABASE
    # ================================================================
    algeria_meds = [
        # --- Antalgiques / Antipyretiques ---
        ("DOLIPRANE 500mg", "Paracetamol", "comprime", "500 mg", "orale", "Antalgique, antipyretique", ""),
        ("DOLIPRANE 1000mg", "Paracetamol", "comprime", "1000 mg", "orale", "Antalgique, antipyretique", ""),
        ("DOLIPRANE sirop enfant", "Paracetamol", "sirop", "120 mg/5ml", "orale", "Antalgique, antipyretique pediatrique", ""),
        ("EFFERALGAN 500mg", "Paracetamol", "comprime effervescent", "500 mg", "orale", "Antalgique, antipyretique", ""),
        ("EFFERALGAN 1g", "Paracetamol", "comprime effervescent", "1 g", "orale", "Antalgique, antipyretique", ""),
        ("PERFALGAN 1g", "Paracetamol", "injectable", "1 g/100ml", "IV", "Antalgique, antipyretique injectable", ""),
        ("DAFALGAN 500mg", "Paracetamol", "gelule", "500 mg", "orale", "Antalgique, antipyretique", ""),
        ("ASPEGIC 100mg", "Acide acetylsalicylique", "sachet", "100 mg", "orale", "Antiagregant plaquettaire faible dose", ""),
        ("ASPEGIC 250mg", "Acide acetylsalicylique", "sachet", "250 mg", "orale", "Antalgique, antipyretique", ""),
        ("ASPEGIC 1000mg", "Acide acetylsalicylique", "sachet", "1000 mg", "orale", "Antalgique, anti-inflammatoire", ""),
        ("ASPIRINE UPSA 500mg", "Acide acetylsalicylique", "comprime effervescent", "500 mg", "orale", "Antalgique, antipyretique", ""),
        # --- AINS ---
        ("VOLTARENE 25mg", "Diclofenac", "comprime", "25 mg", "orale", "Anti-inflammatoire, antalgique", "Ulcere, insuffisance renale"),
        ("VOLTARENE 50mg", "Diclofenac", "comprime", "50 mg", "orale", "Anti-inflammatoire, antalgique", "Ulcere, insuffisance renale"),
        ("VOLTARENE 75mg IM", "Diclofenac", "injectable", "75 mg/3ml", "IM", "Anti-inflammatoire injectable", "Ulcere, insuffisance renale"),
        ("VOLTARENE gel 1%", "Diclofenac", "gel", "1%", "cutanee", "Anti-inflammatoire local", ""),
        ("IBUPROFENE 200mg", "Ibuprofene", "comprime", "200 mg", "orale", "Anti-inflammatoire, antalgique", "Ulcere, asthme"),
        ("IBUPROFENE 400mg", "Ibuprofene", "comprime", "400 mg", "orale", "Anti-inflammatoire, antalgique", "Ulcere, asthme"),
        ("BRUFEN 400mg", "Ibuprofene", "comprime", "400 mg", "orale", "Anti-inflammatoire, antalgique", ""),
        ("KETOPROFENE 100mg", "Ketoprofene", "gelule", "100 mg", "orale", "Anti-inflammatoire, antalgique", ""),
        ("PROFENID 100mg", "Ketoprofene", "suppositoire", "100 mg", "rectale", "Anti-inflammatoire, antalgique", ""),
        ("PROFENID 100mg IM", "Ketoprofene", "injectable", "100 mg", "IM", "Anti-inflammatoire injectable", ""),
        ("FELDENE 20mg", "Piroxicam", "gelule", "20 mg", "orale", "Anti-inflammatoire", ""),
        ("CELEBREX 200mg", "Celecoxib", "gelule", "200 mg", "orale", "Anti-inflammatoire COX-2 selectif", ""),
        ("ARCOXIA 60mg", "Etoricoxib", "comprime", "60 mg", "orale", "Anti-inflammatoire COX-2 selectif", ""),
        # --- Antalgiques opiacees ---
        ("TRAMADOL 50mg", "Tramadol", "gelule", "50 mg", "orale", "Antalgique central palier 2", ""),
        ("TRAMADOL 100mg LP", "Tramadol", "comprime LP", "100 mg", "orale", "Antalgique central palier 2", ""),
        ("CODOLIPRANE", "Paracetamol/Codeine", "comprime", "400/20 mg", "orale", "Antalgique palier 2", ""),
        ("IXPRIM", "Tramadol/Paracetamol", "comprime", "37.5/325 mg", "orale", "Antalgique palier 2", ""),
        # --- Antibiotiques ---
        ("AMOXICILLINE 500mg", "Amoxicilline", "gelule", "500 mg", "orale", "Antibiotique penicilline", "Allergie penicilline"),
        ("AMOXICILLINE 1g", "Amoxicilline", "comprime dispersible", "1 g", "orale", "Antibiotique penicilline", "Allergie penicilline"),
        ("AMOXICILLINE sirop", "Amoxicilline", "sirop", "250 mg/5ml", "orale", "Antibiotique penicilline pediatrique", ""),
        ("AUGMENTIN 1g/125mg", "Amoxicilline/Ac. clavulanique", "comprime", "1g/125mg", "orale", "Antibiotique penicilline + inhibiteur", "Allergie penicilline"),
        ("AUGMENTIN sirop enfant", "Amoxicilline/Ac. clavulanique", "sirop", "100mg/12.5mg/ml", "orale", "Antibiotique pediatrique", ""),
        ("CLAMOXYL 500mg", "Amoxicilline", "gelule", "500 mg", "orale", "Antibiotique penicilline", ""),
        ("AMPICILLINE 500mg", "Ampicilline", "gelule", "500 mg", "orale", "Antibiotique penicilline", ""),
        ("CEFTRIAXONE 1g IM/IV", "Ceftriaxone", "injectable", "1 g", "IM/IV", "Cephalosporine 3e generation", ""),
        ("CEFTRIAXONE 2g IV", "Ceftriaxone", "injectable", "2 g", "IV", "Cephalosporine 3e generation", ""),
        ("CEFIXIME 200mg", "Cefixime", "comprime", "200 mg", "orale", "Cephalosporine 3e generation orale", ""),
        ("OROKEN 200mg", "Cefixime", "comprime", "200 mg", "orale", "Cephalosporine 3e generation orale", ""),
        ("ZINNAT 500mg", "Cefuroxime", "comprime", "500 mg", "orale", "Cephalosporine 2e generation", ""),
        ("CIPROFLOXACINE 500mg", "Ciprofloxacine", "comprime", "500 mg", "orale", "Fluoroquinolone", "Grossesse, enfant"),
        ("CIPROFLOXACINE 200mg IV", "Ciprofloxacine", "injectable", "200 mg/100ml", "IV", "Fluoroquinolone injectable", ""),
        ("OFLOXACINE 200mg", "Ofloxacine", "comprime", "200 mg", "orale", "Fluoroquinolone", ""),
        ("LEVOFLOXACINE 500mg", "Levofloxacine", "comprime", "500 mg", "orale", "Fluoroquinolone", ""),
        ("AZITHROMYCINE 250mg", "Azithromycine", "gelule", "250 mg", "orale", "Macrolide", ""),
        ("AZITHROMYCINE 500mg", "Azithromycine", "comprime", "500 mg", "orale", "Macrolide", ""),
        ("ZITHROMAX 250mg", "Azithromycine", "gelule", "250 mg", "orale", "Macrolide", ""),
        ("ERYTHROMYCINE 500mg", "Erythromycine", "comprime", "500 mg", "orale", "Macrolide", ""),
        ("ROVAMYCINE 3MUI", "Spiramycine", "comprime", "3 MUI", "orale", "Macrolide", ""),
        ("METRONIDAZOLE 250mg", "Metronidazole", "comprime", "250 mg", "orale", "Antiparasitaire, antibacterien", "Alcool"),
        ("METRONIDAZOLE 500mg", "Metronidazole", "comprime", "500 mg", "orale", "Antiparasitaire, antibacterien", ""),
        ("FLAGYL 250mg", "Metronidazole", "comprime", "250 mg", "orale", "Antiparasitaire, antibacterien", ""),
        ("FLAGYL 500mg", "Metronidazole", "comprime", "500 mg", "orale", "Antiparasitaire, antibacterien", ""),
        ("FLAGYL 500mg IV", "Metronidazole", "injectable", "500 mg/100ml", "IV", "Antiparasitaire, antibacterien injectable", ""),
        ("FLAZOL 500mg", "Metronidazole", "comprime", "500 mg", "orale", "Antiparasitaire, antibacterien", ""),
        ("DOXYCYCLINE 100mg", "Doxycycline", "gelule", "100 mg", "orale", "Tetracycline", "Grossesse, enfant<8ans"),
        ("COTRIMOXAZOLE 480mg", "Sulfamethoxazole/Trimethoprime", "comprime", "400/80 mg", "orale", "Antibacterien", ""),
        ("BACTRIM forte", "Sulfamethoxazole/Trimethoprime", "comprime", "800/160 mg", "orale", "Antibacterien", ""),
        ("GENTAMICINE 80mg", "Gentamicine", "injectable", "80 mg/2ml", "IM/IV", "Aminoside", "Nephrotoxicite, ototoxicite"),
        ("AMIKACINE 500mg", "Amikacine", "injectable", "500 mg", "IM/IV", "Aminoside", ""),
        ("PRISTINAMYCINE 500mg", "Pristinamycine", "comprime", "500 mg", "orale", "Streptogramine", ""),
        ("LINCOMYCINE 500mg", "Lincomycine", "gelule", "500 mg", "orale", "Lincosamide", ""),
        ("CLINDAMYCINE 300mg", "Clindamycine", "gelule", "300 mg", "orale", "Lincosamide", ""),
        # --- Anti-infectieux / Antifongiques ---
        ("FLUCONAZOLE 150mg", "Fluconazole", "gelule", "150 mg", "orale", "Antifongique", ""),
        ("FLUCONAZOLE 200mg", "Fluconazole", "gelule", "200 mg", "orale", "Antifongique systemique", ""),
        # --- Antiparasitaires ---
        ("ALBENDAZOLE 400mg", "Albendazole", "comprime", "400 mg", "orale", "Antiparasitaire", ""),
        # --- Anti-ulcereux / Gastro ---
        ("OMEPRAZOLE 20mg", "Omeprazole", "gelule", "20 mg", "orale", "IPP, anti-ulcereux", ""),
        ("MOPRAL 20mg", "Omeprazole", "gelule", "20 mg", "orale", "IPP, anti-ulcereux", ""),
        ("ESOMEPRAZOLE 20mg", "Esomeprazole", "comprime", "20 mg", "orale", "IPP, anti-ulcereux", ""),
        ("ESOMEPRAZOLE 40mg", "Esomeprazole", "comprime", "40 mg", "orale", "IPP, anti-ulcereux", ""),
        ("INEXIUM 40mg", "Esomeprazole", "comprime", "40 mg", "orale", "IPP, anti-ulcereux", ""),
        ("PANTOPRAZOLE 20mg", "Pantoprazole", "comprime", "20 mg", "orale", "IPP, anti-ulcereux", ""),
        ("PANTOPRAZOLE 40mg", "Pantoprazole", "comprime", "40 mg", "orale", "IPP, anti-ulcereux", ""),
        ("LANSOPRAZOLE 30mg", "Lansoprazole", "gelule", "30 mg", "orale", "IPP, anti-ulcereux", ""),
        ("RANITIDINE 150mg", "Ranitidine", "comprime", "150 mg", "orale", "Anti-H2, anti-ulcereux", ""),
        ("GAVISCON", "Alginate de sodium", "suspension", "10 ml", "orale", "Antireflux", ""),
        ("MAALOX", "Hydroxyde Al/Mg", "comprime a croquer", "", "orale", "Antiacide", ""),
        ("SMECTA", "Diosmectite", "sachet", "3 g", "orale", "Anti-diarrheique, pansement digestif", ""),
        ("IMODIUM 2mg", "Loperamide", "gelule", "2 mg", "orale", "Anti-diarrheique", ""),
        ("DEBRIDAT", "Trimebutine", "comprime", "100 mg", "orale", "Regulateur du transit, antispasmodique", ""),
        ("SPASFON", "Phloroglucinol", "comprime", "80 mg", "orale", "Antispasmodique", ""),
        ("SPASFON injectable", "Phloroglucinol", "injectable", "40 mg", "IV/IM", "Antispasmodique injectable", ""),
        ("MOTILIUM 10mg", "Domperidone", "comprime", "10 mg", "orale", "Antiemetique, gastroprokinetique", ""),
        ("METOCLOPRAMIDE 10mg", "Metoclopramide", "comprime", "10 mg", "orale", "Antiemetique", ""),
        ("PRIMPERAN 10mg", "Metoclopramide", "comprime", "10 mg", "orale", "Antiemetique", ""),
        ("VOGALENE 15mg", "Metopimazine", "gelule", "15 mg", "orale", "Antiemetique", ""),
        ("DUPHALAC", "Lactulose", "sirop", "10 g/15ml", "orale", "Laxatif osmotique", ""),
        # --- Antihypertenseurs ---
        ("AMLOR 5mg", "Amlodipine", "gelule", "5 mg", "orale", "Inhibiteur calcique, HTA", ""),
        ("AMLOR 10mg", "Amlodipine", "gelule", "10 mg", "orale", "Inhibiteur calcique, HTA", ""),
        ("LOXEN 20mg", "Nicardipine", "comprime", "20 mg", "orale", "Inhibiteur calcique, HTA, angor", ""),
        ("LOXEN LP 50mg", "Nicardipine", "gelule LP", "50 mg", "orale", "Inhibiteur calcique LP, HTA", ""),
        ("ADALATE LP 30mg", "Nifedipine", "comprime LP", "30 mg", "orale", "Inhibiteur calcique, HTA", ""),
        ("ISOPTINE 120mg", "Verapamil", "comprime", "120 mg", "orale", "Inhibiteur calcique, HTA, arythmie", ""),
        ("ISOPTINE LP 240mg", "Verapamil", "comprime LP", "240 mg", "orale", "Inhibiteur calcique LP, HTA", ""),
        ("TRIATEC 5mg", "Ramipril", "comprime", "5 mg", "orale", "IEC, HTA, IC, post-infarctus", "Grossesse, hyperkaliemie"),
        ("TRIATEC 10mg", "Ramipril", "comprime", "10 mg", "orale", "IEC, HTA, IC, post-infarctus", ""),
        ("RENITEC 20mg", "Enalapril", "comprime", "20 mg", "orale", "IEC, HTA, IC", ""),
        ("RENITEC 5mg", "Enalapril", "comprime", "5 mg", "orale", "IEC, HTA, IC", ""),
        ("LOPRIL 25mg", "Captopril", "comprime", "25 mg", "orale", "IEC, HTA, IC", ""),
        ("LOPRIL 50mg", "Captopril", "comprime", "50 mg", "orale", "IEC, HTA, IC", ""),
        ("COVERSYL 5mg", "Perindopril", "comprime", "5 mg", "orale", "IEC, HTA, coronaropathie", ""),
        ("COVERSYL 10mg", "Perindopril", "comprime", "10 mg", "orale", "IEC, HTA, coronaropathie", ""),
        ("COZAAR 50mg", "Losartan", "comprime", "50 mg", "orale", "ARA2, HTA", ""),
        ("COZAAR 100mg", "Losartan", "comprime", "100 mg", "orale", "ARA2, HTA", ""),
        ("TAREG 80mg", "Valsartan", "comprime", "80 mg", "orale", "ARA2, HTA, IC", ""),
        ("TAREG 160mg", "Valsartan", "comprime", "160 mg", "orale", "ARA2, HTA, IC", ""),
        ("ATACAND 8mg", "Candesartan", "comprime", "8 mg", "orale", "ARA2, HTA, IC", ""),
        ("ATACAND 16mg", "Candesartan", "comprime", "16 mg", "orale", "ARA2, HTA, IC", ""),
        ("MICARDIS 40mg", "Telmisartan", "comprime", "40 mg", "orale", "ARA2, HTA", ""),
        ("MICARDIS 80mg", "Telmisartan", "comprime", "80 mg", "orale", "ARA2, HTA", ""),
        ("APROVEL 150mg", "Irbesartan", "comprime", "150 mg", "orale", "ARA2, HTA, nephropathie diabetique", ""),
        ("APROVEL 300mg", "Irbesartan", "comprime", "300 mg", "orale", "ARA2, HTA, nephropathie diabetique", ""),
        ("CATAPRESSAN 150ug", "Clonidine", "comprime", "0.15 mg", "orale", "Antihypertenseur central", ""),
        # --- Beta-bloquants ---
        ("SECTRAL 200mg", "Acebutolol", "comprime", "200 mg", "orale", "Beta-bloquant, HTA, angor", "Asthme, BAV"),
        ("TENORMINE 100mg", "Atenolol", "comprime", "100 mg", "orale", "Beta-bloquant, HTA, angor, arythmie", "Asthme, BAV"),
        ("TENORMINE 50mg", "Atenolol", "comprime", "50 mg", "orale", "Beta-bloquant, HTA, angor", ""),
        ("SELOKEN 100mg", "Metoprolol", "comprime", "100 mg", "orale", "Beta-bloquant, HTA, angor, IC", ""),
        ("SELOKEN LP 95mg", "Metoprolol", "comprime LP", "95 mg", "orale", "Beta-bloquant LP, HTA, IC", ""),
        ("KREDEX 25mg", "Carvedilol", "comprime", "25 mg", "orale", "Beta-bloquant, IC, HTA", ""),
        ("KREDEX 6.25mg", "Carvedilol", "comprime", "6.25 mg", "orale", "Beta-bloquant, IC, HTA", ""),
        ("CONCOR 5mg", "Bisoprolol", "comprime", "5 mg", "orale", "Beta-bloquant, HTA, IC, coronaropathie", ""),
        ("CONCOR 10mg", "Bisoprolol", "comprime", "10 mg", "orale", "Beta-bloquant, HTA, IC, coronaropathie", ""),
        ("NEBILET 5mg", "Nebivolol", "comprime", "5 mg", "orale", "Beta-bloquant, HTA, IC", ""),
        ("AVLOCARDYL 40mg", "Propranolol", "comprime", "40 mg", "orale", "Beta-bloquant, HTA, tremblements, migraine", ""),
        # --- Diuretiques ---
        ("LASILIX 40mg", "Furosemide", "comprime", "40 mg", "orale", "Diuretique de l'anse, IC, oedemes", ""),
        ("LASILIX 20mg IV", "Furosemide", "injectable", "20 mg/2ml", "IV", "Diuretique de l'anse injectable", ""),
        ("LASILIX 500mg", "Furosemide", "comprime", "500 mg", "orale", "Diuretique de l'anse forte dose", ""),
        ("ALDACTONE 25mg", "Spironolactone", "comprime", "25 mg", "orale", "Epargneur de potassium, IC, HTA", "Hyperkaliemie"),
        ("ALDACTONE 50mg", "Spironolactone", "comprime", "50 mg", "orale", "Epargneur de potassium, IC", ""),
        ("ESIDREX 25mg", "Hydrochlorothiazide", "comprime", "25 mg", "orale", "Diuretique thiazidique, HTA", ""),
        ("FLUDEX LP 1.5mg", "Indapamide", "comprime LP", "1.5 mg", "orale", "Diuretique thiazidique-like, HTA", ""),
        # --- Anticoagulants ---
        ("SINTROM 4mg", "Acenocoumarol", "comprime", "4 mg", "orale", "AVK, anticoagulant oral", "Grossesse, hemorragie"),
        ("PREVISCAN 20mg", "Fluindione", "comprime", "20 mg", "orale", "AVK, anticoagulant oral", ""),
        ("COUMADINE 5mg", "Warfarine", "comprime", "5 mg", "orale", "AVK, anticoagulant oral", ""),
        ("XARELTO 20mg", "Rivaroxaban", "comprime", "20 mg", "orale", "AOD, anticoagulant direct", ""),
        ("XARELTO 15mg", "Rivaroxaban", "comprime", "15 mg", "orale", "AOD, anticoagulant direct", ""),
        ("XARELTO 10mg", "Rivaroxaban", "comprime", "10 mg", "orale", "AOD, prevention TVP", ""),
        ("ELIQUIS 5mg", "Apixaban", "comprime", "5 mg", "orale", "AOD, anticoagulant direct", ""),
        ("ELIQUIS 2.5mg", "Apixaban", "comprime", "2.5 mg", "orale", "AOD, anticoagulant direct", ""),
        ("PRADAXA 150mg", "Dabigatran", "gelule", "150 mg", "orale", "AOD, anticoagulant direct", ""),
        ("PRADAXA 110mg", "Dabigatran", "gelule", "110 mg", "orale", "AOD, anticoagulant direct", ""),
        ("LOVENOX 4000 UI", "Enoxaparine", "injectable", "4000 UI/0.4ml", "SC", "HBPM, prevention/traitement TVP", ""),
        ("LOVENOX 6000 UI", "Enoxaparine", "injectable", "6000 UI/0.6ml", "SC", "HBPM, traitement TVP/EP", ""),
        ("LOVENOX 8000 UI", "Enoxaparine", "injectable", "8000 UI/0.8ml", "SC", "HBPM, traitement TVP/EP", ""),
        ("FRAXIPARINE 0.3ml", "Nadroparine", "injectable", "2850 UI/0.3ml", "SC", "HBPM, prevention TVP", ""),
        ("INNOHEP 4500 UI", "Tinzaparine", "injectable", "4500 UI", "SC", "HBPM, traitement TVP", ""),
        ("HEPARINE 25000 UI", "Heparine sodique", "injectable", "25000 UI/5ml", "IV", "Anticoagulant", ""),
        # --- Antiagregants plaquettaires ---
        ("PLAVIX 75mg", "Clopidogrel", "comprime", "75 mg", "orale", "Antiagregant, prevention atherothrombose", ""),
        ("KARDEGIC 75mg", "Acide acetylsalicylique", "sachet", "75 mg", "orale", "Antiagregant plaquettaire", ""),
        ("KARDEGIC 160mg", "Acide acetylsalicylique", "sachet", "160 mg", "orale", "Antiagregant plaquettaire", ""),
        ("BRILIQUE 90mg", "Ticagrelor", "comprime", "90 mg", "orale", "Antiagregant, SCA", ""),
        ("EFIENT 10mg", "Prasugrel", "comprime", "10 mg", "orale", "Antiagregant, SCA avec ICP", ""),
        # --- Statines / Hypolipemiants ---
        ("TAHOR 10mg", "Atorvastatine", "comprime", "10 mg", "orale", "Statine, dyslipidemie", "Insuffisance hepatique"),
        ("TAHOR 20mg", "Atorvastatine", "comprime", "20 mg", "orale", "Statine, dyslipidemie", ""),
        ("TAHOR 40mg", "Atorvastatine", "comprime", "40 mg", "orale", "Statine, dyslipidemie", ""),
        ("TAHOR 80mg", "Atorvastatine", "comprime", "80 mg", "orale", "Statine haute intensite", ""),
        ("CRESTOR 5mg", "Rosuvastatine", "comprime", "5 mg", "orale", "Statine, dyslipidemie", ""),
        ("CRESTOR 10mg", "Rosuvastatine", "comprime", "10 mg", "orale", "Statine, dyslipidemie", ""),
        ("CRESTOR 20mg", "Rosuvastatine", "comprime", "20 mg", "orale", "Statine, dyslipidemie", ""),
        ("ZOCOR 20mg", "Simvastatine", "comprime", "20 mg", "orale", "Statine, dyslipidemie", ""),
        ("ZOCOR 40mg", "Simvastatine", "comprime", "40 mg", "orale", "Statine, dyslipidemie", ""),
        ("ELISOR 20mg", "Pravastatine", "comprime", "20 mg", "orale", "Statine, dyslipidemie", ""),
        ("LIPANTHYL 200mg", "Fenofibrate", "gelule", "200 mg", "orale", "Fibrate, hypertriglyceridemie", ""),
        ("LIPANTHYL 145mg", "Fenofibrate", "comprime", "145 mg", "orale", "Fibrate, hypertriglyceridemie", ""),
        ("EZETROL 10mg", "Ezetimibe", "comprime", "10 mg", "orale", "Inhibiteur absorption cholesterol", ""),
        # --- Antidiabetiques ---
        ("GLUCOPHAGE 500mg", "Metformine", "comprime", "500 mg", "orale", "Antidiabetique, diabete type 2", "Insuffisance renale"),
        ("GLUCOPHAGE 850mg", "Metformine", "comprime", "850 mg", "orale", "Antidiabetique, diabete type 2", ""),
        ("GLUCOPHAGE 1000mg", "Metformine", "comprime", "1000 mg", "orale", "Antidiabetique, diabete type 2", ""),
        ("DIAMICRON 30mg MR", "Gliclazide", "comprime MR", "30 mg", "orale", "Sulfamide hypoglycemiant", ""),
        ("DIAMICRON 60mg MR", "Gliclazide", "comprime MR", "60 mg", "orale", "Sulfamide hypoglycemiant", ""),
        ("DAONIL 5mg", "Glibenclamide", "comprime", "5 mg", "orale", "Sulfamide hypoglycemiant", ""),
        ("AMARYL 2mg", "Glimepiride", "comprime", "2 mg", "orale", "Sulfamide hypoglycemiant", ""),
        ("AMARYL 4mg", "Glimepiride", "comprime", "4 mg", "orale", "Sulfamide hypoglycemiant", ""),
        ("JANUVIA 100mg", "Sitagliptine", "comprime", "100 mg", "orale", "Inhibiteur DPP-4, diabete type 2", ""),
        ("GALVUS 50mg", "Vildagliptine", "comprime", "50 mg", "orale", "Inhibiteur DPP-4, diabete type 2", ""),
        ("JARDIANCE 10mg", "Empagliflozine", "comprime", "10 mg", "orale", "iSGLT2, diabete type 2, IC", ""),
        ("FORXIGA 10mg", "Dapagliflozine", "comprime", "10 mg", "orale", "iSGLT2, diabete type 2, IC", ""),
        ("VICTOZA", "Liraglutide", "injectable", "6 mg/ml", "SC", "Agoniste GLP-1, diabete type 2", ""),
        ("OZEMPIC 0.5mg", "Semaglutide", "injectable", "0.5 mg/dose", "SC", "Agoniste GLP-1, diabete type 2", ""),
        ("OZEMPIC 1mg", "Semaglutide", "injectable", "1 mg/dose", "SC", "Agoniste GLP-1, diabete type 2", ""),
        ("INSULINE LANTUS", "Insuline glargine", "injectable", "100 UI/ml", "SC", "Insuline basale", ""),
        ("INSULINE NOVORAPID", "Insuline asparte", "injectable", "100 UI/ml", "SC", "Insuline rapide", ""),
        ("INSULINE MIXTARD 30/70", "Insuline mixte", "injectable", "100 UI/ml", "SC", "Insuline premixee", ""),
        # --- Anti-arythmiques ---
        ("CORDARONE 200mg", "Amiodarone", "comprime", "200 mg", "orale", "Anti-arythmique classe III", "Thyroide, foie, poumon"),
        ("CORDARONE IV", "Amiodarone", "injectable", "150 mg/3ml", "IV", "Anti-arythmique injectable", ""),
        ("FLECAINE 100mg", "Flecainide", "comprime", "100 mg", "orale", "Anti-arythmique classe Ic", "IC, post-infarctus"),
        ("RYTHMODAN 100mg", "Disopyramide", "gelule", "100 mg", "orale", "Anti-arythmique classe Ia", ""),
        # --- Derives nitres ---
        ("TRINITRINE spray", "Trinitrine", "spray sublingual", "0.4 mg/dose", "sublinguale", "Crise angineuse", ""),
        ("RISORDAN 20mg", "Isosorbide dinitrate", "comprime", "20 mg", "orale", "Angor, IC", ""),
        ("MONICOR LP 20mg", "Isosorbide mononitrate", "gelule LP", "20 mg", "orale", "Angor stable", ""),
        # --- Autres cardio ---
        ("PROCORALAN 5mg", "Ivabradine", "comprime", "5 mg", "orale", "Inhibiteur If, IC, angor stable", ""),
        ("PROCORALAN 7.5mg", "Ivabradine", "comprime", "7.5 mg", "orale", "Inhibiteur If, IC, angor stable", ""),
        ("VASTAREL 35mg MR", "Trimetazidine", "comprime MR", "35 mg", "orale", "Anti-ischemique, angor stable", ""),
        ("ENTRESTO 97/103mg", "Sacubitril/Valsartan", "comprime", "97/103 mg", "orale", "ARNI, IC a FEVG reduite", ""),
        ("ENTRESTO 49/51mg", "Sacubitril/Valsartan", "comprime", "49/51 mg", "orale", "ARNI, IC a FEVG reduite", ""),
        ("DIGOXINE 0.25mg", "Digoxine", "comprime", "0.25 mg", "orale", "IC, ACFA", "Hypokaliemie, insuffisance renale"),
        # --- Corticoides ---
        ("CORTANCYL 5mg", "Prednisone", "comprime", "5 mg", "orale", "Corticoide", "Diabete, infection"),
        ("CORTANCYL 20mg", "Prednisone", "comprime", "20 mg", "orale", "Corticoide", ""),
        ("SOLUPRED 20mg", "Prednisolone", "comprime orodispersible", "20 mg", "orale", "Corticoide", ""),
        ("SOLUMEDROL 40mg", "Methylprednisolone", "injectable", "40 mg", "IV/IM", "Corticoide injectable", ""),
        ("SOLUMEDROL 120mg", "Methylprednisolone", "injectable", "120 mg", "IV", "Corticoide injectable forte dose", ""),
        ("CELESTENE 2mg", "Betamethasone", "injectable", "8 mg/2ml", "IM", "Corticoide retard", ""),
        # --- Antiallergiques / Antihistaminiques ---
        ("ZYRTEC 10mg", "Cetirizine", "comprime", "10 mg", "orale", "Antihistaminique H1", ""),
        ("AERIUS 5mg", "Desloratadine", "comprime", "5 mg", "orale", "Antihistaminique H1", ""),
        ("CLARITYNE 10mg", "Loratadine", "comprime", "10 mg", "orale", "Antihistaminique H1", ""),
        ("POLARAMINE 6mg", "Dexchlorpheniramine", "comprime", "6 mg", "orale", "Antihistaminique H1 sedatif", ""),
        # --- Anxiolytiques / Psychotropes ---
        ("LEXOMIL 6mg", "Bromazepam", "comprime quadrisecable", "6 mg", "orale", "Anxiolytique benzodiazepine", ""),
        ("XANAX 0.25mg", "Alprazolam", "comprime", "0.25 mg", "orale", "Anxiolytique benzodiazepine", ""),
        ("XANAX 0.5mg", "Alprazolam", "comprime", "0.5 mg", "orale", "Anxiolytique benzodiazepine", ""),
        ("VALIUM 10mg", "Diazepam", "comprime", "10 mg", "orale", "Anxiolytique benzodiazepine", ""),
        ("TEMESTA 2.5mg", "Lorazepam", "comprime", "2.5 mg", "orale", "Anxiolytique benzodiazepine", ""),
        ("STILNOX 10mg", "Zolpidem", "comprime", "10 mg", "orale", "Hypnotique", ""),
        ("IMOVANE 7.5mg", "Zopiclone", "comprime", "7.5 mg", "orale", "Hypnotique", ""),
        ("DEROXAT 20mg", "Paroxetine", "comprime", "20 mg", "orale", "ISRS, antidepresseur", ""),
        ("SEROPLEX 10mg", "Escitalopram", "comprime", "10 mg", "orale", "ISRS, antidepresseur", ""),
        ("PROZAC 20mg", "Fluoxetine", "gelule", "20 mg", "orale", "ISRS, antidepresseur", ""),
        ("ANAFRANIL 25mg", "Clomipramine", "comprime", "25 mg", "orale", "Antidepresseur tricyclique", ""),
        ("LAROXYL 25mg", "Amitriptyline", "comprime", "25 mg", "orale", "Antidepresseur tricyclique", ""),
        # --- Thyroide ---
        ("LEVOTHYROX 25ug", "Levothyroxine", "comprime", "25 ug", "orale", "Hypothyroidie", ""),
        ("LEVOTHYROX 50ug", "Levothyroxine", "comprime", "50 ug", "orale", "Hypothyroidie", ""),
        ("LEVOTHYROX 75ug", "Levothyroxine", "comprime", "75 ug", "orale", "Hypothyroidie", ""),
        ("LEVOTHYROX 100ug", "Levothyroxine", "comprime", "100 ug", "orale", "Hypothyroidie", ""),
        ("NEOMERCAZOLE 5mg", "Carbimazole", "comprime", "5 mg", "orale", "Antithyroidien, hyperthyroidie", ""),
        ("NEOMERCAZOLE 20mg", "Carbimazole", "comprime", "20 mg", "orale", "Antithyroidien, hyperthyroidie", ""),
        # --- Respiratoire ---
        ("VENTOLINE spray", "Salbutamol", "aerosol", "100 ug/dose", "inhalee", "Bronchodilatateur B2, asthme, BPCO", ""),
        ("VENTOLINE nebuliseur", "Salbutamol", "solution nebulisation", "5 mg/2.5ml", "inhalee", "Bronchodilatateur B2 nebulisation", ""),
        ("BRICANYL 5mg", "Terbutaline", "comprime", "5 mg", "orale", "Bronchodilatateur B2", ""),
        ("ATROVENT spray", "Ipratropium", "aerosol", "20 ug/dose", "inhalee", "Anticholinergique, BPCO", ""),
        ("SERETIDE 250/25", "Fluticasone/Salmeterol", "aerosol", "250/25 ug", "inhalee", "Corticoide + B2LA, asthme", ""),
        ("SYMBICORT 200/6", "Budesonide/Formoterol", "aerosol", "200/6 ug", "inhalee", "Corticoide + B2LA, asthme", ""),
        ("SINGULAIR 10mg", "Montelukast", "comprime", "10 mg", "orale", "Antileucotrienes, asthme", ""),
        ("THEOPHYLLINE 200mg LP", "Theophylline", "comprime LP", "200 mg", "orale", "Bronchodilatateur, asthme", ""),
        ("SOLUPRED sirop", "Prednisolone", "sirop", "1 mg/ml", "orale", "Corticoide oral, asthme aigu", ""),
        # --- Vitamines / Supplements ---
        ("CALCIUM VITAMINE D3", "Calcium/Cholecalciferol", "comprime", "500mg/400UI", "orale", "Supplement calcium et vitamine D", ""),
        ("UVEDOSE 100000 UI", "Cholecalciferol", "ampoule buvable", "100000 UI", "orale", "Vitamine D", ""),
        ("TARDYFERON 80mg", "Fer sulfate", "comprime", "80 mg fer", "orale", "Supplement fer, anemie ferriprive", ""),
        ("FERCIV 100mg IV", "Fer saccharose", "injectable", "100 mg/5ml", "IV", "Supplement fer injectable", ""),
        ("SPECIAFOLDINE 5mg", "Acide folique", "comprime", "5 mg", "orale", "Supplement folates", ""),
        ("VITAMINE B12 1000ug", "Cyanocobalamine", "injectable", "1000 ug", "IM", "Supplement B12", ""),
        ("VITAMINE K1 10mg", "Phytomenadione", "injectable", "10 mg", "IV/IM", "Antidote AVK, coagulation", ""),
        ("POTASSIUM CHLORURE 600mg", "Potassium chlorure", "comprime", "600 mg", "orale", "Supplement potassium", ""),
        ("DIFFU-K", "Potassium chlorure", "gelule", "600 mg", "orale", "Supplement potassium, hypokaliemie", ""),
        ("MAGNESIUM B6", "Magnesium/Pyridoxine", "comprime", "48/5 mg", "orale", "Supplement magnesium", ""),
        # --- Urologiques ---
        ("TAMSULOSINE 0.4mg", "Tamsulosine", "gelule LP", "0.4 mg", "orale", "Alpha-bloquant, HBP", ""),
        ("AVODART 0.5mg", "Dutasteride", "capsule", "0.5 mg", "orale", "Inhibiteur 5-alpha reductase, HBP", ""),
        # --- Anti-goutteux ---
        ("COLCHICINE 1mg", "Colchicine", "comprime", "1 mg", "orale", "Crise de goutte", "Diarrhee, insuffisance renale"),
        ("ALLOPURINOL 100mg", "Allopurinol", "comprime", "100 mg", "orale", "Hypo-uricemiant, goutte", ""),
        ("ALLOPURINOL 300mg", "Allopurinol", "comprime", "300 mg", "orale", "Hypo-uricemiant, goutte", ""),
        # --- Dermatologie ---
        ("FUCIDINE creme 2%", "Acide fusidique", "creme", "2%", "cutanee", "Antibiotique local", ""),
        ("DIPROSONE creme", "Betamethasone", "creme", "0.05%", "cutanee", "Dermocorticoide fort", ""),
        # --- Ophtalmologie ---
        ("TOBREX collyre", "Tobramycine", "collyre", "0.3%", "oculaire", "Antibiotique oculaire", ""),
        ("INDOCOLLYRE", "Indometacine", "collyre", "0.1%", "oculaire", "AINS oculaire", ""),
    ]
    for brand, dci, form, strength, route, indic, contra in algeria_meds:
        exists = conn.execute("SELECT id FROM medicines_db WHERE brand_name = ?", (brand,)).fetchone()
        if not exists:
            conn.execute(
                """INSERT INTO medicines_db
                (brand_name, dci, active_substance, form, dosage_strength, route,
                 indications, contraindications, source, specialty)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'algerie', ?)""",
                (brand, dci, dci, form, strength, route, indic, contra, indic),
            )


def seed_document_templates(conn: sqlite3.Connection) -> None:
    """Seed default document templates for cardiology practice."""
    templates = [
        ("Ordonnance", "ordonnance", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">ORDONNANCE</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    {{treatment}}
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Bilan", "bilan", """<!-- ms-template-meta:{"paper":"A5","orientation":"portrait","margin":"normal"} -->
<h2 style="text-align:center"><strong>DEMANDE DE BILAN</strong></h2>
<p>{{bilan}}</p>"""),
        ("Courrier medical", "courrier", """<!-- ms-template-meta:{"paper":"A4","orientation":"portrait","margin":"normal"} -->
<p style="text-align:right">{{date_long}}</p>
<p>Confraternellement,</p>
<p>Je vous adresse {{patient_full_name_upper}} pour avis et prise en charge.</p>
<p>{{motif}}</p>
<p>{{conclusion}}</p>"""),
        ("Certificat medical simple", "certificat", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">CERTIFICAT MEDICAL</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <p style="margin:0 0 24px;">Je soussigne, Dr {{doctor_template_name}}, {{doctor_specialty_label}}, certifie avoir examine ce jour:</p>
    <p style="margin:0;"><strong>{{patient_full_name_upper}}</strong>, ne(e) le {{patient_birth_date}}, age(e) de {{patient_age}} ans.</p>
    <br/>
    <p style="margin:0;">{{diagnostic}}</p>
    <br/>
    <p style="margin:0;">Certificat delivre a l'interesse(e) pour servir et valoir ce que de droit.</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Certificat de non contre-indication au sport", "certificat", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">CERTIFICAT MEDICAL</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">DE NON CONTRE-INDICATION A LA PRATIQUE SPORTIVE</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <p style="margin:0 0 24px;">Je soussigne, Dr {{doctor_template_name}}, {{doctor_specialty_label}}, certifie avoir examine ce jour:</p>
    <p style="margin:0;"><strong>{{patient_full_name_upper}}</strong>, ne(e) le {{patient_birth_date}}.</p>
    <br/>
    <p style="margin:0;">Et ne pas avoir constate, ce jour, de signe clinique apparent contre-indiquant la pratique de l'activite physique et sportive.</p>
    <br/>
    <p style="margin:0;">Ce certificat est valable pour une duree de {{duration}}.</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
                ("Certificat de dispense sportive", "certificat", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">CERTIFICAT MEDICAL</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">DE DISPENSE DE L' ACTIVITE SPORTIVE</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <p style="margin:0 0 24px;">Je soussigne, Dr {{doctor_template_name}}, {{doctor_specialty_label}}, certifie que :</p>
    <p style="margin:0;">{{patient_subject}} : ....<strong>{{patient_full_name_upper}}</strong>....</p>
    <p style="margin:0;">{{patient_birth_label}} : ...............<strong>{{patient_birth_date}}</strong>........</p>
    <br/>
    <p style="margin:0;">est suivie en cardiologie, dont son etat de sante lui dispense</p>
    <p style="margin:0;">de la pratique d'une activite sportive</p>
    <p style="margin:0;">durant l'annee scolaire <strong>{{school_year}}</strong></p>
    <br/><br/>
    <p style="margin:0;">certificat delivree a la demande de {{patient_request_label}} pour lui servir et faire valoir</p>
    <p style="margin:0;">ce que de droit</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Compte rendu cardiologique", "rapport", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">COMPTE RENDU</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">DE CONSULTATION CARDIOLOGIQUE</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <h4 style="margin:0 0 8px;">Motif de consultation</h4>
    <p style="margin:0 0 16px;">{{diagnostic}}</p>
    <h4 style="margin:0 0 8px;">Examen clinique</h4>
    <p style="margin:0 0 16px;">{{treatment}}</p>
    <h4 style="margin:0 0 8px;">Conclusion et conduite a tenir</h4>
    <p style="margin:0;"></p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Lettre d'hospitalisation", "rapport", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">LETTRE</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">D'HOSPITALISATION</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <p style="margin:0 0 16px;">Cher Confrere,</p>
    <p style="margin:0 0 16px;">Je vous adresse <strong>{{patient_full_name_upper}}</strong>, age(e) de {{patient_age}} ans, pour prise en charge de:</p>
    <br/>
    <p style="margin:0 0 16px;">{{diagnostic}}</p>
    <br/>
    <p style="margin:0 0 16px;">{{treatment}}</p>
    <br/>
    <p style="margin:0 0 16px;">Merci de bien vouloir prendre en charge ce patient.</p>
    <p style="margin:0;">Confraternellement,</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Rapport ECG", "rapport", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">RAPPORT</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">D'ELECTROCARDIOGRAMME</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <h4 style="margin:0 0 8px;">Interpretation</h4>
    <p style="margin:0 0 16px;">{{diagnostic}}</p>
    <h4 style="margin:0 0 8px;">Conclusion</h4>
    <p style="margin:0;">{{treatment}}</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
        ("Rapport echocardiographie", "rapport", """<div data-template-layout="full-page" style="font-family:'Times New Roman', Times, serif;max-width:760px;margin:0 auto;padding:12px 18px 14px;color:#000;background:#fff;min-height:1020px;display:flex;flex-direction:column;box-sizing:border-box;">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px;">
    <div style="font-size:14px;line-height:1.75;font-weight:700;flex:1;min-width:0;">
        <p style="margin:0;font-size:15px;">Dr.{{doctor_template_name}}.</p>
        <p style="margin:0;font-size:14px;">{{doctor_specialty_template}}</p>
        <p style="margin:0;font-size:12px;font-weight:400;">N&deg; d'ordre des medecins : {{doctor_order_number}}</p>
    </div>
    <div style="width:82px;display:flex;justify-content:center;align-items:flex-start;padding-top:2px;flex-shrink:0;">
        <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" style="width:56px;height:56px;display:block;" aria-label="Logo coeur">
            <defs>
                <linearGradient id="heartBody" x1="18%" y1="8%" x2="82%" y2="92%">
                    <stop offset="0%" stop-color="#5b0f18"/>
                    <stop offset="38%" stop-color="#9f1d28"/>
                    <stop offset="72%" stop-color="#c62a23"/>
                    <stop offset="100%" stop-color="#7a1b1a"/>
                </linearGradient>
                <radialGradient id="heartGlow" cx="32%" cy="24%" r="62%">
                    <stop offset="0%" stop-color="#ffb4a8" stop-opacity=".9"/>
                    <stop offset="55%" stop-color="#ff6b5f" stop-opacity=".32"/>
                    <stop offset="100%" stop-color="#ff6b5f" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <path d="M48 82c-1.8 0-3.4-.9-4.3-2.4L13.5 31.8c-4.9-8.1-2.8-18.7 4.8-24.1 6.2-4.4 14.4-4 20.4 1l9.3 7.7 9.3-7.7c6-5 14.2-5.4 20.4-1 7.6 5.4 9.7 16 4.8 24.1L52.3 79.6C51.4 81.1 49.8 82 48 82z" fill="url(#heartBody)" stroke="#4c0519" stroke-width="1.8" />
            <path d="M33 21c6 1.8 9.6 6.2 10.8 11.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".62"/>
            <path d="M62 21.5c4.5 3.4 7.3 7.9 8.5 13.6" stroke="#ffd1cc" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".48"/>
            <path d="M37 34c5.5-4.3 12.8-3.2 16.6 1.8" stroke="url(#heartGlow)" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
            <path d="M46 46c-6 7.6-9.6 14.9-11 22" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
            <path d="M57 42c5.7 6.4 8.9 12.7 10 19.5" stroke="#65111b" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".35"/>
        </svg>
    </div>
    <div style="font-size:13px;line-height:1.65;text-align:left;min-width:210px;">
        <p style="margin:0;">Date: <strong>{{date_time_short}}</strong></p>
        <p style="margin:0;">Nom: <strong>{{patient_name_upper}}</strong></p>
        <p style="margin:0;">Prenom : <strong>{{patient_first_name_upper}}</strong></p>
        <p style="margin:0;">Age : <strong>{{patient_age}} ans</strong></p>
    </div>
</div>
<div style="border:3px solid #111;padding:10px 14px 9px;margin:18px 28px 18px;text-align:center;">
    <h2 style="font-size:21px;font-weight:700;margin:0 0 6px;letter-spacing:2px;line-height:1.05;font-family:'Times New Roman', Times, serif;">RAPPORT</h2>
    <h2 style="font-size:19px;font-weight:700;margin:0;letter-spacing:1.8px;line-height:1.1;font-family:'Times New Roman', Times, serif;">D'ECHOCARDIOGRAPHIE</h2>
</div>
<div style="padding:10px 36px 0;font-size:14px;line-height:1.84;text-align:left;flex:1;">
    <h4 style="margin:0 0 8px;">Resultats</h4>
    <p style="margin:0 0 16px;">{{diagnostic}}</p>
    <h4 style="margin:0 0 8px;">Conclusion</h4>
    <p style="margin:0;">{{treatment}}</p>
</div>
<div style="margin-top:58px;border-top:1px dashed #000;padding-top:10px;text-align:center;font-size:11px;line-height:1.55;font-family:'Times New Roman', Times, serif;font-weight:700;">
    <p style="margin:0;">
        <span style="display:inline-block;width:7px;height:12px;background:#244b22;border-radius:1px;vertical-align:middle;margin-right:6px;"></span>
        {{doctor_phone_template}} /E.mail :{{doctor_email_template}}/ <span style="font-size:12px;vertical-align:middle;">&#9993;</span> : {{doctor_address_template}}
    </p>
    <p style="margin:0;">{{doctor_address_note_template}}</p>
    <p style="margin:0;">***{{clinic_city_template}}***.</p>
</div>
</div>"""),
    ]
    variables = json.dumps([
        "doctor_name", "doctor_specialty", "doctor_specialty_lower", "doctor_order_number", "doctor_phone",
        "doctor_email", "doctor_address", "clinic_name", "clinic_logo_data_url", "clinic_logo_img", "patient_name",
        "patient_first_name", "patient_age", "patient_birth_date", "date_today", "date_time_short",
        "doctor_template_name", "doctor_specialty_template", "doctor_specialty_label", "patient_name_upper",
        "patient_first_name_upper", "patient_full_name_upper", "patient_subject", "patient_birth_label",
        "patient_request_label", "doctor_phone_template", "doctor_email_template", "doctor_address_template",
        "doctor_address_note_template", "clinic_city_template", "diagnosis", "treatment", "duration",
        "school_year",
    ], ensure_ascii=False)
    for name, category, body in templates:
        body = replace_legacy_template_logo(body, "{{clinic_logo_img}}")
        existing = conn.execute(
            "SELECT id FROM document_templates WHERE name = ? AND category = ?",
            (name, category),
        ).fetchone()
        if existing:
            # Seed data must never overwrite templates customized from the configuration page.
            continue
        else:
            conn.execute(
                "INSERT INTO document_templates (name, category, body_html, variables) VALUES (?, ?, ?, ?)",
                (name, category, body, variables),
            )


def seed_prescription_templates(conn: sqlite3.Connection) -> None:
    """Keep prescription templates empty by default."""
    return


def seed_or_refresh_medications(conn: sqlite3.Connection) -> None:
    meds = json.loads((BACKEND / "medications_seed.json").read_text(encoding="utf-8"))
    for med in meds:
        existing = conn.execute("SELECT id FROM medications WHERE name = ?", (med["name"],)).fetchone()
        values = (
            med.get("dci"),
            med.get("class_name"),
            med.get("indication"),
            med.get("dosage") or med.get("default_dose"),
            med.get("default_dose") or med.get("dosage"),
            json.dumps(med.get("contraindications", []), ensure_ascii=False),
            json.dumps(med.get("interactions", []), ensure_ascii=False),
            json.dumps(med.get("warnings", []), ensure_ascii=False),
        )
        if existing:
            conn.execute(
                """
                UPDATE medications
                SET dci=?, class_name=?, indication=?, dosage=?, default_dose=?,
                    contraindications=?, interactions=?, warnings=?
                WHERE name=?
                """,
                (*values, med["name"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO medications
                (name, dci, class_name, indication, dosage, default_dose, contraindications, interactions, warnings)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (med["name"], *values),
            )


def auto_backup_db() -> None:
    """Create a safety backup before any schema migration."""
    if DB_PATH.exists():
        BACKUPS.mkdir(parents=True, exist_ok=True)
        backup_path = BACKUPS / f"pre_migration_{datetime.now().strftime('%Y%m%d_%H%M%S')}.sqlite3"
        shutil.copy2(DB_PATH, backup_path)


def _same_file(left: Path, right: Path) -> bool:
    try:
        return left.resolve() == right.resolve()
    except Exception:
        return False


def _sqlite_count(path: Path, table: str) -> int | None:
    if not path.is_file():
        return None
    try:
        with sqlite3.connect(path) as conn:
            return int(conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    except Exception:
        return None


def _is_demo_patient_database(path: Path) -> bool:
    try:
        with sqlite3.connect(path) as conn:
            rows = conn.execute("SELECT code, nom, prenom FROM patients LIMIT 2").fetchall()
    except Exception:
        return False
    if len(rows) != 1:
        return False
    code, nom, prenom = [(value or "").strip().upper() for value in rows[0]]
    return code == "CARD-0001" or (nom == "BENSALAH" and prenom == "KARIM")


def _seed_database_candidates() -> list[Path]:
    candidates = [
        ROOT / "data" / BOOTSTRAP_DB_NAME,
        Path(sys.executable).resolve().parent / "data" / BOOTSTRAP_DB_NAME,
    ]
    if getattr(sys, "_MEIPASS", None):
        candidates.append(Path(sys._MEIPASS) / "data" / BOOTSTRAP_DB_NAME)

    unique: list[Path] = []
    for candidate in candidates:
        if candidate.is_file() and not _same_file(candidate, DB_PATH) and candidate not in unique:
            unique.append(candidate)
    return unique


def _pick_seed_database() -> Path | None:
    for candidate in _seed_database_candidates():
        patient_count = _sqlite_count(candidate, "patients") or 0
        if patient_count >= BOOTSTRAP_MIN_PATIENTS:
            return candidate
    return None


def _replace_empty_database_from_seed() -> None:
    seed = _pick_seed_database()
    if not seed:
        return

    existing_count = _sqlite_count(DB_PATH, "patients")
    should_replace = False
    if not DB_PATH.exists():
        should_replace = True
    elif existing_count is None:
        should_replace = DB_PATH.stat().st_size < seed.stat().st_size
    elif existing_count == 0:
        should_replace = True
    elif existing_count == 1 and _is_demo_patient_database(DB_PATH):
        should_replace = True

    if not should_replace:
        return

    DATA.mkdir(parents=True, exist_ok=True)
    BACKUPS.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_path = BACKUPS / f"empty_or_demo_db_replaced_{stamp}.sqlite3"
        shutil.copy2(DB_PATH, backup_path)
        for suffix in ("-wal", "-shm"):
            sidecar = DB_PATH.with_name(DB_PATH.name + suffix)
            if sidecar.exists():
                try:
                    sidecar.unlink()
                except OSError:
                    pass
    shutil.copy2(seed, DB_PATH)


def clinic_logo_data_url() -> str:
    with connect() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", ("DOCTOR_LOGO_B64",)).fetchone()
    return row["value"] if row and row["value"] else ""


def clinic_logo_img_html(logo_data_url: str) -> str:
    if not logo_data_url:
        return ""
    safe_logo = html.escape(logo_data_url, quote=True)
    return (
        f'<img src="{safe_logo}" alt="logo" '
        'style="max-height:70px;max-width:84px;object-fit:contain;display:block;margin:0 auto;"/>'
    )


def replace_legacy_template_logo(html_body: str, replacement: str) -> str:
    """Replace the old seeded heart SVG with the configurable cabinet logo slot."""
    return re.sub(
        r'<svg\b[^>]*viewBox=["\']0 0 96 96["\'][\s\S]*?</svg>',
        replacement,
        html_body or "",
        flags=re.IGNORECASE,
    )


def current_school_year(reference: datetime | None = None) -> str:
    reference = reference or datetime.now()
    start_year = reference.year if reference.month >= 9 else reference.year - 1
    return f"{start_year}-{start_year + 1}"


def rebuild_medicines_fts(conn: sqlite3.Connection) -> None:
    """Rebuild the FTS5 index for medicines. Safe to run repeatedly."""
    try:
        fts_exists = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='medicines_fts'"
        ).fetchone()
        if not fts_exists:
            return
        conn.execute("INSERT INTO medicines_fts(medicines_fts) VALUES('rebuild')")
    except Exception:
        pass


def rebuild_patients_fts(conn: sqlite3.Connection) -> None:
    """Rebuild the FTS5 index for patients. Safe to run on existing DBs."""
    try:
        fts_exists = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='patients_fts'"
        ).fetchone()
        if not fts_exists:
            return
        conn.execute("INSERT INTO patients_fts(patients_fts) VALUES('rebuild')")
    except Exception:
        pass


def ensure_patients_fts_triggers(conn: sqlite3.Connection) -> None:
    """Create FTS5 triggers if missing (for existing DBs upgraded from older versions)."""
    for trigger, sql in [
        ("patients_fts_insert", """CREATE TRIGGER IF NOT EXISTS patients_fts_insert
            AFTER INSERT ON patients BEGIN
              INSERT INTO patients_fts(rowid, nom, prenom, telephone, code, adresse)
              VALUES (new.id, new.nom, new.prenom, new.telephone, new.code, new.adresse);
            END"""),
        ("patients_fts_update", """CREATE TRIGGER IF NOT EXISTS patients_fts_update
            AFTER UPDATE ON patients BEGIN
              INSERT INTO patients_fts(patients_fts, rowid, nom, prenom, telephone, code, adresse)
              VALUES ('delete', old.id, old.nom, old.prenom, old.telephone, old.code, old.adresse);
              INSERT INTO patients_fts(rowid, nom, prenom, telephone, code, adresse)
              VALUES (new.id, new.nom, new.prenom, new.telephone, new.code, new.adresse);
            END"""),
        ("patients_fts_delete", """CREATE TRIGGER IF NOT EXISTS patients_fts_delete
            AFTER DELETE ON patients BEGIN
              INSERT INTO patients_fts(patients_fts, rowid, nom, prenom, telephone, code, adresse)
              VALUES ('delete', old.id, old.nom, old.prenom, old.telephone, old.code, old.adresse);
            END"""),
    ]:
        try:
            conn.execute(sql)
        except Exception:
            pass


def seed_bilan_catalog(conn: sqlite3.Connection) -> None:
    """Seed bilan_catalog. Runs only when table is empty (idempotent)."""
    if conn.execute("SELECT COUNT(*) AS c FROM bilan_catalog").fetchone()["c"] > 0:
        return
    catalog = [
        # Biologie
        ("TSH us", "Biologie"),
        ("HbA1c", "Biologie"),
        ("GlycÃ©mie Ã  jeun", "Biologie"),
        ("GlycÃ©mie post-prandiale", "Biologie"),
        ("CrÃ©atininÃ©mie", "Biologie"),
        ("Clairance crÃ©atinine (MDRD)", "Biologie"),
        ("DFG CKD-EPI / MDRD", "Biologie"),
        ("Uree - CrÃ©atininÃ©mie", "Biologie"),
        ("FNS (NFS complÃ¨te)", "Biologie"),
        ("FNS avec taux de plaquettes", "Biologie"),
        ("Taux de rÃ©ticulocytes", "Biologie"),
        ("Frottis sanguin", "Biologie"),
        ("VS - CRP", "Biologie"),
        ("CRP", "Biologie"),
        ("Facteur rhumatoÃ¯de", "Biologie"),
        ("ASLO", "Biologie"),
        ("FerritinÃ©mie", "Biologie"),
        ("Fer sÃ©rique", "Biologie"),
        ("Taux de saturation de la transferrine", "Biologie"),
        ("CholestÃ©rol total - HDL - LDL - TriglycÃ©rides", "Biologie"),
        ("HDL-CholestÃ©rol", "Biologie"),
        ("LDL-CholestÃ©rol", "Biologie"),
        ("TriglycÃ©rides", "Biologie"),
        ("Lipoproteines Lp(a)", "Biologie"),
        ("Troponine", "Biologie"),
        ("Troponine hs-Tc", "Biologie"),
        ("CPK", "Biologie"),
        ("NT-proBNP", "Biologie"),
        ("TP / INR", "Biologie"),
        ("TP / INR URGENT", "Biologie"),
        ("TCK", "Biologie"),
        ("FibrinogÃ¨ne", "Biologie"),
        ("D-DimÃ¨res", "Biologie"),
        ("Microalbuminurie 24h", "Biologie"),
        ("ProtÃ©inurie 24h", "Biologie"),
        ("Microalbuminurie sur spot urinaire", "Biologie"),
        ("RAC (Albuminurie/CrÃ©atininurie)", "Biologie"),
        ("ECBU + Antibiogramme", "Biologie"),
        ("Ionogramme sanguin", "Biologie"),
        ("MagnÃ©sÃ©mie", "Biologie"),
        ("CalcÃ©mie", "Biologie"),
        ("PhosphorÃ©mie", "Biologie"),
        ("Vitamine D (25-OH-D3)", "Biologie"),
        ("Vitamine B12 - Folate B9", "Biologie"),
        ("Acide urique", "Biologie"),
        ("AlbuminÃ©mie / ProtidÃ©mie", "Biologie"),
        ("ALAT / ASAT (bilan hÃ©patique)", "Biologie"),
        ("Bilirubine totale/directe/indirecte", "Biologie"),
        ("Phosphatase alcaline", "Biologie"),
        ("PSA totale", "Biologie"),
        ("CortisolÃ©mie 08h matin", "Biologie"),
        ("Cortisol libre urinaire 24h", "Biologie"),
        ("InsulinÃ©mie Ã  jeun", "Biologie"),
        ("Indice HOMA-IR", "Biologie"),
        ("IGF-1 sÃ©rique", "Biologie"),
        ("TestostÃ©rone totale/biodisponible", "Biologie"),
        ("AC anti-TPO", "Biologie"),
        ("SÃ©rologie HBs - HCV - HIV - TPHA", "Biologie"),
        ("SÃ©rologie hÃ©patite A - HBs - HCV", "Biologie"),
        ("SÃ©rologie de Wright", "Biologie"),
        ("SÃ©rologie hydatique", "Biologie"),
        ("IDR Ã  la tuberculine", "Biologie"),
        ("PCR SARS-CoV-2", "Biologie"),
        ("HÃ©mocult des selles", "Biologie"),
        ("Parasitologie des selles", "Biologie"),
        ("Ã‰lectrophorÃ¨se des protÃ©ines sÃ©riques", "Biologie"),
        ("Ã‰lectrophorÃ¨se protÃ©ines urinaires (Bence-Jones)", "Biologie"),
        ("Evaluation lymphocytes T et B", "Biologie"),
        ("AmylasÃ©mie", "Biologie"),
        ("CÃ©toneÃ©mie", "Biologie"),
        ("Anti-CCP", "Biologie"),
        ("ACE - alpha-foetoprotÃ©ine - CA125", "Biologie"),
        # Radiologie / Imagerie
        ("Ã‰chocardiographie Doppler (Ã©chocoeur)", "Radiologie"),
        ("Ã‰choDoppler vasculaire", "Radiologie"),
        ("Ã‰choDoppler artÃ¨res rÃ©nales", "Radiologie"),
        ("Ã‰choDoppler troncs supra-aortiques", "Radiologie"),
        ("Ã‰choDoppler artÃ©riel membres infÃ©rieurs", "Radiologie"),
        ("Radiographie thoracique face", "Radiologie"),
        ("TÃ©lÃ©thorax de face", "Radiologie"),
        ("TDM thoracique", "Radiologie"),
        ("TDM abdominal", "Radiologie"),
        ("TDM rachis cervical", "Radiologie"),
        ("TDM rachis lombo-sacrÃ©", "Radiologie"),
        ("TDM panaortique", "Radiologie"),
        ("TDM cÃ©rÃ©bral", "Radiologie"),
        ("Angio-TDM pulmonaire", "Radiologie"),
        ("Scanner thoracique", "Radiologie"),
        ("IRM thoracique", "Radiologie"),
        ("Ã‰chographie thyroÃ¯dienne", "Radiologie"),
        ("Ã‰chographie cervicale", "Radiologie"),
        ("Ã‰chographie rÃ©nale + Doppler artÃ¨res rÃ©nales", "Radiologie"),
        ("Ã‰chographie abdominale", "Radiologie"),
        ("Ã‰chographie mammaire", "Radiologie"),
        ("Ã‰chographie ostÃ©omusculaire Ã©paule", "Radiologie"),
        ("Ã‰chographie ostÃ©omusculaire genou gauche", "Radiologie"),
        ("Ã‰chographie ostÃ©omusculaire chevilles", "Radiologie"),
        ("Radio rachis cervical", "Radiologie"),
        ("Radio rachis lombo-sacrÃ©", "Radiologie"),
        ("Radio des genoux F+P", "Radiologie"),
        ("Radio genou gauche", "Radiologie"),
        ("Radio genou droit", "Radiologie"),
        ("Radio des deux genoux", "Radiologie"),
        ("Radio bassin", "Radiologie"),
        ("Radio bassin + hanche gauche", "Radiologie"),
        ("Radio pied gauche", "Radiologie"),
        ("Radio des pieds droit et gauche", "Radiologie"),
        ("Radio des sinus", "Radiologie"),
        ("Coloscanner", "Radiologie"),
        ("Pelvienne", "Radiologie"),
        # Autre
        ("ECG 12 dÃ©rivations", "Autre"),
        ("ECG + Avis cardio", "Autre"),
        ("Holter ECG", "Autre"),
        ("MAPA (mesure ambulatoire PA)", "Autre"),
        ("Ã‰preuve d'effort (ECG effort)", "Autre"),
        ("EFR / Exploration fonctionnelle respiratoire", "Autre"),
        ("ENMG membre supÃ©rieur gauche", "Autre"),
        ("ENMG membre supÃ©rieur droit", "Autre"),
        ("Fond d'Å“il", "Autre"),
        ("Examen ophtalmologique + fond d'Å“il", "Autre"),
        ("EEG", "Autre"),
        ("Consultation spÃ©cialisÃ©e", "Autre"),
    ]
    for i, (name, cat) in enumerate(catalog):
        conn.execute(
            """INSERT OR IGNORE INTO bilan_catalog (name, category, sort_order) VALUES (?, ?, ?)""",
            (name, cat, i),
        )


FRESH_INSTALL_PERSONAL_TABLES = (
    "ai_messages",
    "ai_conversations",
    "ai_usage_logs",
    "ai_document_analyses",
    "extracted_lab_values",
    "mobile_upload_tokens",
    "prescription_items",
    "prescriptions",
    "bilan_items",
    "bilans",
    "patient_scores",
    "anthropometric_records",
    "hijama_appointments",
    "appointments",
    "followups",
    "cardio_diagnoses",
    "imaging_reports",
    "ecg_records",
    "lab_results",
    "vital_signs",
    "cardio_profiles",
    "documents",
    "visits",
    "patient_specialty_data",
    "old_patient_links",
    "old_record_links",
    "import_logs",
    "import_jobs",
    "backups",
    "audit_log",
    "ai_credit_logs",
    "ai_subscriptions",
    "ai_analysis_cache",
    "favorite_medicines",
    "recent_medicines",
    "doctors",
    "patients",
    "users",
)

FRESH_INSTALL_RESET_SETTINGS = tuple(
    key
    for key in DEFAULT_SETTINGS
    if key == "SETUP_COMPLETE"
    or key.startswith("DOCTOR_")
    or key.startswith("CLINIC_")
    or key.startswith("CABINET_")
    or key.startswith("GOOGLE_DRIVE_")
    or key.startswith("CLOUD_AI_")
    or key == "HIJAMA_MANAGEMENT_ENABLED"
)


def sanitize_fresh_install_database(conn: sqlite3.Connection) -> None:
    """Guarantee a bundled template cannot force first launch into login."""
    existing_tables = {
        row["name"]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    for table in FRESH_INSTALL_PERSONAL_TABLES:
        if table in existing_tables:
            conn.execute(f"DELETE FROM {table}")
            if "sqlite_sequence" in existing_tables:
                conn.execute("DELETE FROM sqlite_sequence WHERE name = ?", (table,))

    for key in FRESH_INSTALL_RESET_SETTINGS:
        default_val = DEFAULT_SETTINGS.get(key, "")
        stored_val = encrypt_secret(default_val) if key in SECRET_SETTING_KEYS else default_val
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (key, stored_val, now_iso()),
        )


def init_db() -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)
    BACKUPS.mkdir(parents=True, exist_ok=True)

    # Use template database for fresh installations
    copied_template_db = False
    if not DB_PATH.exists():
        template_db_candidates = [
            # Tauri bundles "../data/file" as "_up_/data/file" in resources
            ROOT / "_up_" / "data" / "cardiologie_template.sqlite3",
            ROOT / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "_up_" / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "cardiologie_template.sqlite3",
        ]
        if getattr(sys, "_MEIPASS", None):
            template_db_candidates.append(Path(sys._MEIPASS) / "_up_" / "data" / "cardiologie_template.sqlite3")
            template_db_candidates.append(Path(sys._MEIPASS) / "data" / "cardiologie_template.sqlite3")
            template_db_candidates.append(Path(sys._MEIPASS) / "cardiologie_template.sqlite3")
    
        for template_db in template_db_candidates:
            if template_db.is_file():
                shutil.copy2(template_db, DB_PATH)
                copied_template_db = True
                print(f"Initialized database from template: {template_db}")
                break

    # Disabled: Auto-load seed database. Fresh install should use SetupWizard instead.
    # _replace_empty_database_from_seed()
    if not copied_template_db:
        auto_backup_db()
    with connect() as conn:
        conn.executescript((BACKEND / "schema.sql").read_text(encoding="utf-8"))
        apply_light_migrations(conn)
        ensure_legacy_sql_schema(conn)
        ensure_patients_fts_triggers(conn)
        rebuild_medicines_fts(conn)
        rebuild_patients_fts(conn)
        if copied_template_db:
            sanitize_fresh_install_database(conn)
        # Note: Don't create default admin user here. Let InitialSetupWizard handle first user creation.
        seed_or_refresh_medications(conn)
        seed_medicines_db(conn)
        seed_document_templates(conn)
        seed_prescription_templates(conn)
        seed_visit_types(conn)
        seed_bilan_catalog(conn)
        # Diagnostics catalog (reference data for diagnosis selection)
        conn.execute("""CREATE TABLE IF NOT EXISTS diagnostics_catalog (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT DEFAULT '',
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Autre',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        # Tarifs (pricing grid)
        conn.execute("""CREATE TABLE IF NOT EXISTS tarifs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            label TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            category TEXT NOT NULL DEFAULT 'Consultation',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        # Actes catalog (medical procedures)
        conn.execute("""CREATE TABLE IF NOT EXISTS actes_catalog (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT DEFAULT '',
            name TEXT NOT NULL,
            price REAL NOT NULL DEFAULT 0,
            category TEXT NOT NULL DEFAULT 'Autre',
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        # Doctors table (production audit) â€” create here too as safety net
        conn.execute("""CREATE TABLE IF NOT EXISTS doctors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            speciality TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            address TEXT DEFAULT '',
            order_number TEXT DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        for key, default_val in DEFAULT_SETTINGS.items():
            existing = conn.execute("SELECT key FROM app_settings WHERE key = ?", (key,)).fetchone()
            if not existing:
                conn.execute(
                    "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
                    (key, encrypt_secret(default_val) if key in SECRET_SETTING_KEYS else default_val, now_iso()),
                )
            elif key == "AI_MODEL_NAME":
                current = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
                if current and (current["value"] or "").strip() in {"", "gemini-1.5-flash", "gemini-1.5-pro"}:
                    conn.execute("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", (default_val, now_iso(), key))
            elif key in {"DOCTOR_NAME", "GOOGLE_DRIVE_BACKUP_EMAIL"}:
                current = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
                # Wipe the old hardcoded demo doctor name if it was never customised
                old_doctor_default = key == "DOCTOR_NAME" and (current["value"] or "").strip().lower() == "dr chiali mohammed kamel"
                if current and old_doctor_default:
                    conn.execute("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", (default_val, now_iso(), key))
            enforce_locked_ai_settings(conn)
        protect_secret_settings(conn)
        sync_ai_settings_snapshot(conn)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


class LoginIn(BaseModel):
    pin: str


class RegisterIn(BaseModel):
    pin: str
    confirm_pin: str
    doctor_name: str
    speciality: str
    clinic_name: str | None = None
    doctor_email: str | None = None
    doctor_phone: str | None = None
    doctor_address: str | None = None
    doctor_logo_b64: str | None = None
    hijama_management_enabled: bool = False


class PatientIn(BaseModel):
    code: str | None = None
    nom: str
    prenom: str
    date_naissance: str | None = None
    age: int | None = None
    sexe: str | None = None
    groupe_sanguin: str | None = None
    situation_familiale: str | None = None
    adresse: str | None = None
    telephone: str | None = None
    profession: str | None = None
    oriente_par: str | None = None
    allergies: str | None = None
    maladies: str | None = None
    notes_importantes: str | None = None
    antecedents: str | None = None
    cin: str | None = None
    tabagisme: str | None = None
    antecedents_chirurgicaux: str | None = None
    antecedents_familiaux: str | None = None
    antecedents_gyneco: str | None = None
    autres_antecedents: str | None = None
    alcool: str | None = None
    sport: str | None = None


class VisitIn(BaseModel):
    date_visite: str | None = None
    motif: str | None = None
    histoire: str | None = None
    examens: str | None = None
    diagnostics: str | None = None
    traitements: str | None = None
    tension: str | None = None
    frequence_cardiaque: str | None = None
    glycemie: str | None = None
    hba1c: str | None = None
    poids: str | None = None
    tour_de_taille: str | None = None
    taille: str | None = None
    visit_fee: float = 0
    fee_paid: float = 0
    payment_status: str = "pending"
    visit_type: str | None = None
    mode_paiement: str | None = None


class PrescriptionIn(BaseModel):
    patient_id: int
    visit_id: int | None = None
    lines: list[str] = PydanticField(default_factory=list)
    doctor_validated: bool = False


class AICheckIn(BaseModel):
    patient_id: int
    medications: list[str] = PydanticField(default_factory=list)
    analyses: str | None = ""
    cloud_url: str | None = ""
    cloud_token: str | None = ""


class PrescriptionAIIn(BaseModel):
    patient_id: int
    prompt: str
    current_medications: list[str] = PydanticField(default_factory=list)


class AppointmentIn(BaseModel):
    patient_id: int | None = None
    title: str
    scheduled_at: str
    status: str = "normal"
    reminder_channel: str = "none"
    reminder_note: str | None = None
    notes: str | None = None


class HijamaAppointmentIn(BaseModel):
    patient_id: int
    scheduled_at: str | None = None
    status: str = "scheduled"
    notes: str | None = ""
    visit_fee: float = 0
    fee_paid: float = 0
    mode_paiement: str | None = ""
    schedule_mode: str = "single"
    start_date: str | None = None
    preferred_time: str = HIJAMA_DEFAULT_TIME
    series_count: int = 1
    series_months: int = 6


class DocumentNoteIn(BaseModel):
    notes: str | None = ""


class AIAnalyzeIn(BaseModel):
    consent_confirmed: bool = False
    provider: str | None = None
    force_local: bool = False
    re_analyze: bool = False
    analysis_mode: str | None = None


class AIAnalysisEditIn(BaseModel):
    summary: str | None = None
    extracted_json: dict[str, Any] | None = None
    risk_level: str | None = None
    confidence: float | None = None


class ExtractedLabValueIn(BaseModel):
    id: int | None = None
    analyte: str
    value: str | None = ""
    unit: str | None = ""
    reference_range: str | None = ""
    abnormal_flag: str | None = ""


class AISaveLabsIn(BaseModel):
    values: list[ExtractedLabValueIn] = PydanticField(default_factory=list)


class AITestProviderIn(BaseModel):
    provider: str | None = None
    model: str | None = None


class AIChatIn(BaseModel):
    message: str
    conversation_id: int | None = None
    provider: str | None = None
    model: str | None = None
    include_patient_context: bool = True
    analysis_mode: str | None = None
    system_prompt_prefix: str | None = None
    cloud_action_type: str | None = None
    cloud_url: str | None = ""
    cloud_token: str | None = ""


class AICloudChatSyncIn(BaseModel):
    message: str
    answer: str
    conversation_id: int | None = None
    patient_id: int | None = None
    model: str | None = ""
    action_type: str | None = ""


class AISettingsUpdateIn(BaseModel):
    settings: dict[str, Any] = PydanticField(default_factory=dict)


class CloudAIConfigIn(BaseModel):
    url: str = ""
    doctor_id: str = ""
    secret: str = ""


class GoogleDriveConnectIn(BaseModel):
    email: str = ""


class MobileUploadTokenOut(BaseModel):
    url: str
    upload_endpoint: str
    expires_at: str


class CardioProfileIn(BaseModel):
    hypertension: bool = False
    diabetes: bool = False
    smoking: bool = False
    obesity: bool = False
    dyslipidemia: bool = False
    family_history_heart_disease: bool = False
    previous_infarction: bool = False
    previous_stroke: bool = False
    previous_angioplasty: bool = False
    previous_bypass: bool = False
    heart_failure: bool = False
    vascular_disease: bool = False
    abnormal_renal_function: bool = False
    abnormal_liver_function: bool = False
    bleeding_history: bool = False
    labile_inr: bool = False
    alcohol_or_drugs: bool = False
    current_medications: str | None = ""


class VitalSignIn(BaseModel):
    measured_at: str | None = None
    systolic_bp: int | None = None
    diastolic_bp: int | None = None
    heart_rate: int | None = None
    frequence_cardiaque: int | None = None
    fre: int | None = None
    oxygen_saturation: float | None = None
    weight: float | None = None
    height: float | None = None
    notes: str | None = ""


class LabResultIn(BaseModel):
    measured_at: str | None = None
    total_cholesterol: float | None = None
    ldl: float | None = None
    hdl: float | None = None
    glucose: float | None = None
    hba1c: float | None = None
    triglycerides: float | None = None
    troponin: float | None = None
    bnp: float | None = None
    nt_probnp: float | None = None
    creatinine: float | None = None
    notes: str | None = ""


class ECGRecordIn(BaseModel):
    document_id: int | None = None
    recorded_at: str | None = None
    rhythm: str | None = ""
    heart_rate: int | None = None
    pr_ms: int | None = None
    qrs_ms: int | None = None
    qt_ms: int | None = None
    qtc_ms: int | None = None
    annotations: str | None = ""


class ImagingReportIn(BaseModel):
    document_id: int | None = None
    imaging_type: str
    performed_at: str | None = None
    ejection_fraction: float | None = None
    valve_status: str | None = ""
    wall_motion: str | None = ""
    report: str | None = ""


class CardioDiagnosisIn(BaseModel):
    diagnosis: str
    status: str = "active"
    diagnosed_at: str | None = None
    notes: str | None = ""


class FollowupIn(BaseModel):
    due_at: str
    reason: str
    priority: str = "normal"
    status: str = "open"


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "database": str(DB_PATH), "database_exists": DB_PATH.exists()}


@app.get("/api/auth/check-setup")
def check_setup() -> dict[str, Any]:
    """Check if the database is already set up (has at least one user)."""
    with connect() as conn:
        user_count = conn.execute("SELECT COUNT(*) AS total FROM users").fetchone()["total"]
    return {
        "is_setup_required": user_count == 0,
        "user_count": user_count,
    }


@app.post("/api/auth/register")
def register(payload: RegisterIn) -> dict[str, Any]:
    """Register a new doctor account. Creates first user as admin if database is empty."""
    doctor_name = (payload.doctor_name or "").strip()
    speciality = (payload.speciality or "").strip()
    clinic_name = (payload.clinic_name or "").strip()
    doctor_email = (payload.doctor_email or "").strip()
    doctor_phone = (payload.doctor_phone or "").strip()
    doctor_address = (payload.doctor_address or "").strip()
    doctor_logo_b64 = (payload.doctor_logo_b64 or "").strip()
    hijama_enabled = 1 if payload.hijama_management_enabled else 0
    speciality_label = speciality_display_label(speciality)
    try:
        validate_registration_input(
            payload.pin,
            payload.confirm_pin,
            doctor_name,
            speciality,
            doctor_address,
            doctor_phone,
            doctor_email,
        )
    except RegistrationError as e:
        raise HTTPException(status_code=400, detail=str(e))
    
    with connect() as conn:
        # Check if username already exists
        existing = conn.execute("SELECT id FROM users WHERE pin = ?", (payload.pin,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="PIN already exists")
        
        # Determine role: first user is admin, rest are doctors
        user_count = conn.execute("SELECT COUNT(*) AS total FROM users").fetchone()["total"]
        role = "admin" if user_count == 0 else "doctor"
        
        # Create user
        conn.execute(
            """INSERT INTO users
               (pin, role, doctor_name, speciality, clinic_name, doctor_email, doctor_phone,
                doctor_address, doctor_logo_b64, hijama_enabled, is_setup_complete)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (payload.pin, role,
                doctor_name,
                speciality,
                clinic_name,
                doctor_email,
                doctor_phone,
                doctor_address,
                doctor_logo_b64,
                hijama_enabled,
                1,  # is_setup_complete = true
            ),
        )
        conn.execute(
            """INSERT INTO doctors (name, speciality, phone, email, address, is_active, is_default, updated_at)
               VALUES (?, ?, ?, ?, ?, 1, 1, ?)
               ON CONFLICT(id) DO NOTHING""",
            (doctor_name, speciality, doctor_phone, doctor_email, doctor_address, now_iso()),
        )
        conn.commit()
        
        user = conn.execute(
            "SELECT id, pin, role, doctor_name, speciality, doctor_email, doctor_phone, doctor_address, hijama_enabled FROM users WHERE pin = ?",
            (payload.pin,),
        ).fetchone()
    
    audit("register", "users", user["id"], f"Inscription nouveau mÃ©decin: {doctor_name} ({speciality})")

    # Sync the registered doctor's profile into app_settings so prescriptions,
    # certificates and the whole UI reflect the correct doctor.
    set_setting("DOCTOR_NAME", doctor_name)
    set_setting("DOCTOR_SPECIALTY", speciality_label)
    set_setting("DOCTOR_SPECIALITY_ID", speciality)
    set_setting("CLINIC_NAME", clinic_name)
    set_setting("CABINET_NAME", clinic_name)
    set_setting("DOCTOR_EMAIL", doctor_email)
    set_setting("DOCTOR_PHONE", doctor_phone)
    set_setting("CABINET_PHONE", doctor_phone)
    set_setting("DOCTOR_ADDRESS", doctor_address)
    set_setting("CABINET_ADDRESS", doctor_address)
    if doctor_logo_b64:
        set_setting("DOCTOR_LOGO_B64", doctor_logo_b64)
    set_setting("SETUP_COMPLETE", "1")
    set_setting("HIJAMA_MANAGEMENT_ENABLED", "1" if hijama_enabled else "0")

    return {
        "token": f"local-{user['id']}-{uuid.uuid4().hex}",
        "user": {
            "id": user["id"],
            "pin": user["pin"],
            "role": user["role"],
            "doctor_name": user["doctor_name"],
            "speciality": user["speciality"],
            "clinic_name": clinic_name,
            "doctor_email": user["doctor_email"],
            "doctor_phone": user["doctor_phone"],
            "doctor_address": user["doctor_address"],
            "hijama_management_enabled": bool(user["hijama_enabled"]),
            "is_setup_complete": True,
        },
    }


@app.post("/api/auth/login")
def login(payload: LoginIn) -> dict[str, Any]:
    with connect() as conn:
        user = conn.execute("SELECT * FROM users WHERE pin = ?", (payload.pin,)).fetchone()
    if not user or user["pin"] != payload.pin:
        raise HTTPException(status_code=401, detail="Identifiants incorrects")
    audit("login", "users", user["id"], "Connexion locale")

    # Ensure app_settings always reflect the logged-in doctor so templates,
    # PDFs and headers show the right name even if settings were reset.
    if user["doctor_name"]:
        set_setting("DOCTOR_NAME", user["doctor_name"])
    if user["speciality"]:
        set_setting("DOCTOR_SPECIALTY", speciality_display_label(user["speciality"]))
        set_setting("DOCTOR_SPECIALITY_ID", user["speciality"])
    if user["clinic_name"]:
        set_setting("CLINIC_NAME", user["clinic_name"])
    if user["doctor_email"]:
        set_setting("DOCTOR_EMAIL", user["doctor_email"])
    if user["doctor_phone"]:
        set_setting("DOCTOR_PHONE", user["doctor_phone"])
        set_setting("CABINET_PHONE", user["doctor_phone"])
    if "doctor_address" in user.keys() and user["doctor_address"]:
        set_setting("DOCTOR_ADDRESS", user["doctor_address"])
        set_setting("CABINET_ADDRESS", user["doctor_address"])
    if "doctor_logo_b64" in user.keys() and user["doctor_logo_b64"]:
        set_setting("DOCTOR_LOGO_B64", user["doctor_logo_b64"])
    if "hijama_enabled" in user.keys():
        set_setting("HIJAMA_MANAGEMENT_ENABLED", "1" if user["hijama_enabled"] else "0")

    return {
        "token": f"local-{user['id']}-{uuid.uuid4().hex}",
        "user": {
            "id": user["id"],
            "pin": user["pin"],
            "role": user["role"],
            "doctor_name": user["doctor_name"],
            "speciality": user["speciality"],
            "clinic_name": user["clinic_name"] if "clinic_name" in user.keys() else "",
            "doctor_email": user["doctor_email"],
            "doctor_phone": user["doctor_phone"],
            "doctor_address": user["doctor_address"] if "doctor_address" in user.keys() else "",
            "hijama_management_enabled": bool(user["hijama_enabled"]) if "hijama_enabled" in user.keys() else False,
            "is_setup_complete": bool(user["is_setup_complete"] or 0),
        },
    }


@app.get("/api/dashboard")
def dashboard() -> dict[str, Any]:
    with connect() as conn:
        counts = {
            "patients": conn.execute("SELECT COUNT(*) AS total FROM patients").fetchone()["total"],
            "visits": conn.execute("SELECT COUNT(*) AS total FROM visits").fetchone()["total"],
            "documents": conn.execute("SELECT COUNT(*) AS total FROM documents").fetchone()["total"],
            "prescriptions": conn.execute("SELECT COUNT(*) AS total FROM prescriptions").fetchone()["total"],
            "appointments": conn.execute("SELECT COUNT(*) AS total FROM appointments").fetchone()["total"],
            "ecg": conn.execute("SELECT COUNT(*) AS total FROM ecg_records").fetchone()["total"],
            "labs": conn.execute("SELECT COUNT(*) AS total FROM lab_results").fetchone()["total"],
            "medications": conn.execute("SELECT COUNT(*) AS total FROM medicines_db").fetchone()["total"],
        }
        latest = rows_to_dicts(conn.execute(
            """
            SELECT v.*, p.nom, p.prenom
            FROM visits v JOIN patients p ON p.id = v.patient_id
            ORDER BY v.date_visite DESC LIMIT 8
            """
        ).fetchall())
        appointments_today = rows_to_dicts(conn.execute(
            """
            SELECT a.*, p.nom, p.prenom
            FROM appointments a
            LEFT JOIN patients p ON p.id = a.patient_id
            WHERE date(a.scheduled_at) = date('now', 'localtime')
            ORDER BY a.status = 'urgent' DESC, a.scheduled_at ASC
            LIMIT 12
            """
        ).fetchall())
        alerts = rows_to_dicts(conn.execute(
            """
            SELECT id, code, nom, prenom, age, allergies, maladies, notes_importantes
            FROM patients
            WHERE COALESCE(notes_importantes, '') <> '' OR COALESCE(allergies, '') <> ''
            ORDER BY updated_at DESC
            LIMIT 8
            """
        ).fetchall())
        cardio_stats = dashboard_cardio_stats(conn)
        # â”€â”€ Finance: today + this month + total unpaid â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        finance: dict[str, Any] = {}
        try:
            finance["revenue_today"] = (conn.execute(
                "SELECT COALESCE(SUM(fee_paid),0) AS s FROM visits WHERE date(date_visite)=date('now','localtime')"
            ).fetchone()["s"] or 0)
            finance["revenue_month"] = (conn.execute(
                "SELECT COALESCE(SUM(fee_paid),0) AS s FROM visits WHERE strftime('%Y-%m', date_visite)=strftime('%Y-%m','now','localtime')"
            ).fetchone()["s"] or 0)
            finance["unpaid_total"] = (conn.execute(
                "SELECT COALESCE(SUM(visit_fee - fee_paid),0) AS s FROM visits WHERE COALESCE(visit_fee,0) > COALESCE(fee_paid,0)"
            ).fetchone()["s"] or 0)
            finance["visits_today"] = conn.execute(
                "SELECT COUNT(*) AS c FROM visits WHERE date(date_visite)=date('now','localtime')"
            ).fetchone()["c"]
            finance["appointments_today"] = conn.execute(
                "SELECT COUNT(*) AS c FROM appointments WHERE date(scheduled_at)=date('now','localtime')"
            ).fetchone()["c"]
        except Exception:
            finance = {"revenue_today": 0, "revenue_month": 0, "unpaid_total": 0, "visits_today": 0, "appointments_today": 0}
        # â”€â”€ Doctors count â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        doctors_count = 0
        try:
            doctors_count = conn.execute("SELECT COUNT(*) AS c FROM doctors WHERE is_active=1").fetchone()["c"]
        except Exception:
            pass
        counts["doctors"] = doctors_count
        # â”€â”€ Recent imports â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        recent_imports: list[dict[str, Any]] = []
        try:
            recent_imports = rows_to_dicts(conn.execute(
                "SELECT id, source_type, source_name, status, patients_inserted, patients_updated, finished_at, created_at FROM import_jobs ORDER BY id DESC LIMIT 5"
            ).fetchall())
        except Exception:
            pass
        # â”€â”€ AI usage today (if available) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        ai_today = {"requests": 0, "tokens": 0}
        try:
            row = conn.execute(
                "SELECT COUNT(*) AS c, COALESCE(SUM(tokens_used),0) AS t FROM ai_usage_logs WHERE date(created_at)=date('now','localtime')"
            ).fetchone()
            ai_today = {"requests": row["c"], "tokens": row["t"] or 0}
        except Exception:
            pass
    return {
        "counts": counts,
        "latest": latest,
        "appointments_today": appointments_today,
        "alerts": alerts,
        "cardio_stats": cardio_stats,
        "finance": finance,
        "recent_imports": recent_imports,
        "ai_today": ai_today,
    }


def cardio_summary_for_patient(conn: sqlite3.Connection, patient_id: int) -> dict[str, Any]:
    patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient introuvable")
    profile = conn.execute("SELECT * FROM cardio_profiles WHERE patient_id = ?", (patient_id,)).fetchone()
    profile_dict = dict(profile) if profile else {"patient_id": patient_id}
    vitals = rows_to_dicts(conn.execute("SELECT * FROM vital_signs WHERE patient_id = ? ORDER BY measured_at DESC, id DESC LIMIT 40", (patient_id,)).fetchall())
    labs = rows_to_dicts(conn.execute("SELECT * FROM lab_results WHERE patient_id = ? ORDER BY measured_at DESC, id DESC LIMIT 40", (patient_id,)).fetchall())
    ecgs = rows_to_dicts(conn.execute("SELECT * FROM ecg_records WHERE patient_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 20", (patient_id,)).fetchall())
    imaging = rows_to_dicts(conn.execute("SELECT * FROM imaging_reports WHERE patient_id = ? ORDER BY performed_at DESC, id DESC LIMIT 20", (patient_id,)).fetchall())
    diagnoses = rows_to_dicts(conn.execute("SELECT * FROM cardio_diagnoses WHERE patient_id = ? ORDER BY diagnosed_at DESC, id DESC LIMIT 40", (patient_id,)).fetchall())
    followups = rows_to_dicts(conn.execute("SELECT * FROM followups WHERE patient_id = ? ORDER BY due_at ASC, id DESC LIMIT 20", (patient_id,)).fetchall())
    scores = calculate_cardio_scores(dict(patient), profile_dict, latest_or_empty(vitals), latest_or_empty(labs))
    alerts: list[dict[str, str]] = []
    latest_vital = latest_or_empty(vitals)
    latest_lab = latest_or_empty(labs)
    if latest_vital.get("systolic_bp") and latest_vital["systolic_bp"] >= 160:
        alerts.append({"level": "danger", "message": "HTA non controlee: PAS >= 160 mmHg."})
    elif latest_vital.get("systolic_bp") and latest_vital["systolic_bp"] >= 140:
        alerts.append({"level": "warning", "message": "Pression arterielle elevee: verifier traitement et observance."})
    if latest_lab.get("troponin") and latest_lab["troponin"] > 0.04:
        alerts.append({"level": "danger", "message": "Troponine elevee: contexte ischemique a evaluer en urgence."})
    if latest_lab.get("bnp") and latest_lab["bnp"] > 400:
        alerts.append({"level": "warning", "message": "BNP eleve: decompensation cardiaque possible."})
    if latest_lab.get("creatinine") and latest_lab["creatinine"] > 1.5:
        alerts.append({"level": "warning", "message": "Creatinine elevee: ajuster traitements renaux sensibles."})
    if ecgs and ecgs[0].get("severity") in {"abnormal", "critical"}:
        alerts.append({"level": "danger" if ecgs[0].get("severity") == "critical" else "warning", "message": "ECG recent anormal: revoir interpretation et conduite."})
    if scores["has_bled"]["value"] >= 3:
        alerts.append({"level": "warning", "message": "HAS-BLED eleve: renforcer surveillance du risque hemorragique."})
    
    # Suggest Cloud AI analysis if available and issues found
    suggestions = []
    if (alerts) and get_setting("CLOUD_AI_URL"):
        suggestions.append("Une analyse approfondie par IA MÃ©dicale Cloud est recommandÃ©e pour ce profil complexe.")

    return {
        "profile": profile_dict,
        "vitals": vitals,
        "labs": labs,
        "ecgs": ecgs,
        "imaging": imaging,
        "diagnoses": diagnoses,
        "followups": followups,
        "scores": scores,
        "alerts": alerts,
        "suggestions": suggestions,
        "recommendation": "Utiliser l'assistant IA pour une analyse de risque personnalisÃ©e." if (alerts) else ""
    }


def calculate_age_from_birthdate(value: str | None) -> int | None:
    text = str(value or "").strip()
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            born = datetime.strptime(text[:10], fmt).date()
            today = datetime.now().date()
            age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
            return age if 0 <= age <= 130 else None
        except ValueError:
            continue
    return None


def normalized_patient_search_terms(search: str) -> list[str]:
    normalized = re.sub(r"\s+", " ", str(search or "").strip().lower())
    return [term for term in normalized.split(" ") if term]


@app.get("/api/patients")
def list_patients(search: str = "", page_size: int = 200, offset: int = 0) -> dict[str, Any]:
    """List patients with FTS5-accelerated search. Default 200 rows for fast initial load."""
    safe_page_size = min(max(int(page_size or 200), 1), 10000)
    safe_offset = max(int(offset or 0), 0)
    term = re.sub(r"\s+", " ", str(search or "").strip())

    with connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS c FROM patients").fetchone()["c"]

        # â”€â”€ FTS5 fast path â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        if term:
            try:
                fts_exists = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='patients_fts'"
                ).fetchone()
                if fts_exists:
                    fts_query = " OR ".join(f'"{w}"*' for w in term.split())
                    id_rows = conn.execute(
                        f"""SELECT rowid AS id FROM patients_fts
                            WHERE patients_fts MATCH ?
                            ORDER BY rank LIMIT ? OFFSET ?""",
                        (fts_query, safe_page_size, safe_offset),
                    ).fetchall()
                    ids = [r["id"] for r in id_rows]
                    filtered_total = conn.execute(
                        f"SELECT COUNT(*) AS c FROM patients_fts WHERE patients_fts MATCH ?",
                        (fts_query,),
                    ).fetchone()["c"]
                    if ids:
                        placeholders = ",".join("?" * len(ids))
                        rows = rows_to_dicts(conn.execute(
                            f"""SELECT p.*, COUNT(v.id) AS visit_count, MAX(v.date_visite) AS last_visit_date
                                FROM patients p LEFT JOIN visits v ON v.patient_id = p.id
                                WHERE p.id IN ({placeholders})
                                GROUP BY p.id ORDER BY p.updated_at DESC, p.id DESC""",
                            ids,
                        ).fetchall())
                        return {"rows": rows, "total": total, "filtered_total": filtered_total,
                                "page_size": safe_page_size, "offset": safe_offset,
                                "has_more": safe_offset + len(rows) < filtered_total, "engine": "fts5"}
            except Exception:
                pass  # fall through to LIKE

        # â”€â”€ LIKE fallback â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        terms = normalized_patient_search_terms(term)
        where_sql = "1 = 1"
        where_params: list[Any] = []
        if terms:
            clauses: list[str] = []
            for t in terms:
                like = f"%{t}%"
                digit_t = re.sub(r"\D+", "", t)
                clauses.append(
                    "(lower(coalesce(p.nom,'')) LIKE ? OR lower(coalesce(p.prenom,'')) LIKE ?"
                    " OR lower(coalesce(p.code,'')) LIKE ? OR lower(coalesce(p.telephone,'')) LIKE ?"
                    " OR lower(coalesce(p.adresse,'')) LIKE ?"
                    " OR lower(trim(coalesce(p.nom,'')||' '||coalesce(p.prenom,''))) LIKE ?"
                    " OR lower(trim(coalesce(p.prenom,'')||' '||coalesce(p.nom,''))) LIKE ?)"
                )
                where_params.extend([like, like, like, like, like, like, like])
            where_sql = " AND ".join(clauses)
        phrase_like = f"%{term.lower()}%" if term else "%"
        rows = rows_to_dicts(conn.execute(
            f"""SELECT p.*, COUNT(v.id) AS visit_count, MAX(v.date_visite) AS last_visit_date
                FROM patients p LEFT JOIN visits v ON v.patient_id = p.id
                WHERE {where_sql}
                GROUP BY p.id
                ORDER BY
                  CASE WHEN lower(trim(coalesce(p.nom,'')||' '||coalesce(p.prenom,''))) LIKE ? THEN 0
                       WHEN lower(coalesce(p.nom,'')) LIKE ? OR lower(coalesce(p.prenom,'')) LIKE ? THEN 1
                       ELSE 2 END,
                  p.updated_at DESC, p.id DESC
                LIMIT ? OFFSET ?""",
            (*where_params, phrase_like, phrase_like, phrase_like, safe_page_size, safe_offset),
        ).fetchall())
        filtered_total = conn.execute(
            f"SELECT COUNT(*) AS c FROM patients p WHERE {where_sql}", where_params
        ).fetchone()["c"]

    return {
        "rows": rows,
        "total": total,
        "filtered_total": filtered_total,
        "page_size": safe_page_size,
        "offset": safe_offset,
        "has_more": safe_offset + len(rows) < filtered_total,
        "engine": "like",
    }


@app.get("/api/doctor-profile")
def get_doctor_profile() -> dict[str, Any]:
    """Return the current doctor/clinic info from settings â€” used to auto-fill all document headers."""
    with connect() as conn:
        rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    s = {r["key"]: r["value"] for r in rows}
    logo = s.get("DOCTOR_LOGO_B64", "")
    specialty = speciality_display_label(s.get("DOCTOR_SPECIALTY", "") or s.get("DOCTOR_SPECIALITY_ID", ""))
    return {
        "name": s.get("DOCTOR_NAME", ""),
        "specialty": specialty,
        "order_number": s.get("DOCTOR_ORDER_NUMBER", ""),
        "phone": s.get("DOCTOR_PHONE", "") or s.get("CABINET_PHONE", ""),
        "email": s.get("DOCTOR_EMAIL", ""),
        "address": s.get("DOCTOR_ADDRESS", "") or s.get("CABINET_ADDRESS", ""),
        "address_note": s.get("DOCTOR_ADDRESS_NOTE", ""),
        "clinic_name": s.get("CLINIC_NAME", "") or s.get("CABINET_NAME", ""),
        "clinic_city": s.get("CLINIC_CITY", ""),
        "logo_b64": logo,
        "hijama_management_enabled": setting_enabled_value(s.get("HIJAMA_MANAGEMENT_ENABLED", "0")),
    }


@app.post("/api/patients", status_code=201)
def create_patient(payload: PatientIn) -> dict[str, Any]:
    token = uuid.uuid4().hex
    code = payload.code or f"CARD-{datetime.now().strftime('%y%m%d')}-{token[:4].upper()}"
    calculated_age = calculate_age_from_birthdate(payload.date_naissance)
    age = calculated_age if calculated_age is not None else payload.age
    with connect() as conn:
        # Guard: manual code must not already exist
        if payload.code:
            existing_code = conn.execute("SELECT id FROM patients WHERE code = ? LIMIT 1", (payload.code,)).fetchone()
            if existing_code:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "message": f"Le code patient '{payload.code}' est dÃ©jÃ  utilisÃ©.",
                        "existing_patient_id": existing_code["id"],
                    },
                )
        duplicates = conn.execute(
            """
            SELECT id, code, nom, prenom, date_naissance
            FROM patients
            WHERE lower(trim(nom)) = lower(trim(?))
              AND lower(trim(prenom)) = lower(trim(?))
            ORDER BY updated_at DESC, id DESC
            LIMIT 5
            """,
            (payload.nom, payload.prenom),
        ).fetchall()
        if duplicates:
            match = duplicates[0]
            display = f"{match['nom']} {match['prenom']}"
            if match["date_naissance"]:
                display = f"{display} ({match['date_naissance'][:10]})"
            raise HTTPException(
                status_code=409,
                detail={
                    "message": f"Ce patient existe deja dans la base: {display}. Ouvrez le dossier existant pour eviter un doublon.",
                    "existing_patient_id": match["id"],
                    "existing_patient_code": match["code"],
                    "existing_patient_label": display,
                },
            )
        cur = conn.execute(
            """
            INSERT INTO patients
            (code, nom, prenom, date_naissance, age, sexe, groupe_sanguin, situation_familiale,
             adresse, telephone, profession, oriente_par, allergies, maladies, notes_importantes,
             antecedents, cin, tabagisme, antecedents_chirurgicaux, antecedents_familiaux,
             antecedents_gyneco, autres_antecedents, alcool, sport, qr_token)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                code,
                payload.nom,
                payload.prenom,
                payload.date_naissance,
                age,
                payload.sexe,
                payload.groupe_sanguin,
                payload.situation_familiale,
                payload.adresse,
                payload.telephone,
                payload.profession,
                payload.oriente_par,
                payload.allergies,
                payload.maladies,
                payload.notes_importantes,
                payload.antecedents or "",
                payload.cin or "",
                payload.tabagisme or "",
                payload.antecedents_chirurgicaux or "",
                payload.antecedents_familiaux or "",
                payload.antecedents_gyneco or "",
                payload.autres_antecedents or "",
                payload.alcool or "",
                payload.sport or "",
                token,
            ),
        )
        patient_id = cur.lastrowid
    audit("create", "patients", patient_id, f"Creation patient {code}")
    return {"id": patient_id, "qr_token": token}


def patient_documents_with_latest_ai(conn: sqlite3.Connection, patient_id: int) -> list[dict[str, Any]]:
    return rows_to_dicts(conn.execute(
        """
        SELECT
            d.*,
            a.id AS ai_analysis_id,
            a.status AS ai_analysis_status,
            a.risk_level AS ai_risk_level,
            a.confidence AS ai_confidence,
            a.provider AS ai_provider,
            a.created_at AS ai_analyzed_at,
            COALESCE(a.validated_summary, a.summary, '') AS ai_summary
        FROM documents d
        LEFT JOIN ai_document_analyses a
          ON a.id = (
            SELECT latest.id
            FROM ai_document_analyses latest
            WHERE latest.document_id = d.id
            ORDER BY latest.created_at DESC, latest.id DESC
            LIMIT 1
          )
        WHERE d.patient_id = ?
        ORDER BY d.uploaded_at DESC, d.id DESC
        """,
        (patient_id,),
    ).fetchall())


@app.get("/api/patients/{patient_id}")
def get_patient(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        visits = rows_to_dicts(conn.execute("SELECT * FROM visits WHERE patient_id = ? ORDER BY date_visite DESC", (patient_id,)).fetchall())
        documents = patient_documents_with_latest_ai(conn, patient_id)
        prescriptions = rows_to_dicts(conn.execute("SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY created_at DESC", (patient_id,)).fetchall())
        appointments = rows_to_dicts(conn.execute("SELECT * FROM appointments WHERE patient_id = ? ORDER BY scheduled_at DESC", (patient_id,)).fetchall())
        cardio = cardio_summary_for_patient(conn, patient_id)
    return {"patient": dict(patient), "visits": visits, "documents": documents, "prescriptions": prescriptions, "appointments": appointments, "cardio": cardio}


@app.get("/api/patients/{patient_id}/risk-scan")
def patient_risk_scan(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cardio = cardio_summary_for_patient(conn, patient_id)
        recent_documents = rows_to_dicts(
            conn.execute(
                """
                SELECT d.id, d.type_document, d.uploaded_at, a.status, a.summary, a.risk_level 
                FROM documents d
                LEFT JOIN ai_document_analyses a ON a.document_id = d.id
                WHERE d.patient_id = ? 
                ORDER BY d.uploaded_at DESC, d.id DESC LIMIT 8
                """,
                (patient_id,),
            ).fetchall()
        )
    scores = cardio["scores"]
    alerts = list(cardio["alerts"])
    has_danger = any(alert.get("level") == "danger" for alert in alerts)
    has_warning = any(alert.get("level") == "warning" for alert in alerts)
    overall_risk = "high"
    if not has_danger and (has_warning or scores["has_bled"]["value"] >= 2 or scores["cha2ds2_vasc"]["value"] >= 2):
        overall_risk = "moderate"
    if not has_danger and not has_warning and scores["has_bled"]["value"] <= 1 and scores["cha2ds2_vasc"]["value"] <= 1:
        overall_risk = "low"
    recommendations: list[str] = []
    if scores["cha2ds2_vasc"]["value"] >= 2:
        recommendations.append("Evaluer le risque thromboembolique et la prevention adaptee.")
    if scores["has_bled"]["value"] >= 3:
        recommendations.append("Revoir le risque hemorragique, la TA et les traitements a risque.")
    if has_danger:
        recommendations.append("Priorite clinique elevee: revue medicale rapide recommandee.")
    if not recommendations:
        recommendations.append("Poursuivre la surveillance locale et actualiser les donnees manquantes.")
    summary = (
        f"Risque {overall_risk} pour {patient['nom']} {patient['prenom']}. "
        f"CHA2DS2-VASc={scores['cha2ds2_vasc']['value']}, HAS-BLED={scores['has_bled']['value']}, ASCVD={scores['ascvd_10y']['value']}. "
        f"Alertes actives: {len(alerts)}."
    )
    return {
        "patient": {"id": patient["id"], "nom": patient["nom"], "prenom": patient["prenom"], "age": patient["age"], "sexe": patient["sexe"], "allergies": patient["allergies"], "maladies": patient["maladies"]},
        "cardio": cardio,
        "recent_documents": recent_documents,
        "overall_risk": overall_risk,
        "summary": summary,
        "alerts": alerts,
        "recommendations": recommendations,
        "disclaimer": cardio["scores"].get("disclaimer") or "Calcul local d'aide a la decision. Verifier les criteres, les unites et le contexte avant toute decision clinique.",
    }


@app.put("/api/patients/{patient_id}")
def update_patient(patient_id: int, payload: PatientIn) -> dict[str, Any]:
    calculated_age = calculate_age_from_birthdate(payload.date_naissance)
    age = calculated_age if calculated_age is not None else payload.age
    with connect() as conn:
        exists = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        if payload.code:
            dup = conn.execute("SELECT id FROM patients WHERE code = ? AND id != ? LIMIT 1", (payload.code, patient_id)).fetchone()
            if dup:
                raise HTTPException(
                    status_code=409,
                    detail={"message": f"Le code patient '{payload.code}' est dÃ©jÃ  utilisÃ© par un autre dossier.", "existing_patient_id": dup["id"]},
                )
        conn.execute(
            """
            UPDATE patients SET
            code=?, nom=?, prenom=?, date_naissance=?, age=?, sexe=?, groupe_sanguin=?,
            situation_familiale=?, adresse=?, telephone=?, profession=?, oriente_par=?,
            allergies=?, maladies=?, notes_importantes=?, antecedents=?, cin=?, tabagisme=?,
            antecedents_chirurgicaux=?, antecedents_familiaux=?, antecedents_gyneco=?,
            autres_antecedents=?, alcool=?, sport=?, updated_at=?
            WHERE id=?
            """,
            (
                payload.code,
                payload.nom,
                payload.prenom,
                payload.date_naissance,
                age,
                payload.sexe,
                payload.groupe_sanguin,
                payload.situation_familiale,
                payload.adresse,
                payload.telephone,
                payload.profession,
                payload.oriente_par,
                payload.allergies,
                payload.maladies,
                payload.notes_importantes,
                payload.antecedents or "",
                payload.cin or "",
                payload.tabagisme or "",
                payload.antecedents_chirurgicaux or "",
                payload.antecedents_familiaux or "",
                payload.antecedents_gyneco or "",
                payload.autres_antecedents or "",
                payload.alcool or "",
                payload.sport or "",
                now_iso(),
                patient_id,
            ),
        )
    audit("update", "patients", patient_id, "Modification dossier patient")
    return {"ok": True}


@app.delete("/api/patients/{patient_id}")
def delete_patient(patient_id: int) -> dict[str, Any]:
    def patient_child_ids(conn: sqlite3.Connection, table: str) -> list[int]:
        try:
            return [
                int(row["id"])
                for row in conn.execute(f"SELECT id FROM {table} WHERE patient_id = ?", (patient_id,)).fetchall()
            ]
        except sqlite3.Error:
            return []

    def data_file_candidate(path_value: Any) -> Path | None:
        if not path_value:
            return None
        raw = Path(str(path_value))
        candidates = [raw] if raw.is_absolute() else [ROOT / raw, DATA / raw]
        data_root = DATA.resolve(strict=False)
        for candidate in candidates:
            try:
                resolved = candidate.resolve(strict=False)
                resolved.relative_to(data_root)
            except (OSError, RuntimeError, ValueError):
                continue
            if resolved == data_root:
                continue
            return candidate
        return None

    def cleanup_patient_files(file_paths: list[Path]) -> dict[str, Any]:
        deleted = 0
        upload_dir_removed = False
        errors: list[str] = []
        seen: set[str] = set()

        for file_path in file_paths:
            candidate = data_file_candidate(file_path)
            if not candidate:
                continue
            key = str(candidate)
            if key in seen:
                continue
            seen.add(key)
            try:
                if candidate.exists() and not candidate.is_dir():
                    candidate.unlink()
                    deleted += 1
            except Exception as exc:
                errors.append(f"{candidate.name}: {exc}")

        upload_dir = UPLOADS / str(patient_id)
        try:
            if upload_dir.is_symlink():
                upload_dir.unlink()
                upload_dir_removed = True
            elif upload_dir.exists():
                upload_root = UPLOADS.resolve(strict=False)
                upload_dir.resolve(strict=False).relative_to(upload_root)
                shutil.rmtree(upload_dir)
                upload_dir_removed = True
        except Exception as exc:
            errors.append(f"{upload_dir.name}: {exc}")

        return {"deleted_files": deleted, "upload_dir_removed": upload_dir_removed, "errors": errors[:10]}

    with connect() as conn:
        row = conn.execute("SELECT id, nom, prenom FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        patient_name = f"{row['nom'] or ''} {row['prenom'] or ''}".strip()

        child_ids = {
            table: patient_child_ids(conn, table)
            for table in (
                "visits",
                "documents",
                "prescriptions",
                "appointments",
                "hijama_appointments",
                "bilans",
                "patient_scores",
                "generated_documents",
                "cardio_diagnoses",
                "followups",
                "vital_signs",
                "lab_results",
                "ecg_records",
                "imaging_reports",
                "ai_conversations",
                "mobile_upload_tokens",
            )
        }

        files_to_delete: list[Path] = []
        files_to_delete.extend(
            Path(doc["stored_path"])
            for doc in conn.execute(
                "SELECT stored_path FROM documents WHERE patient_id = ? AND stored_path IS NOT NULL",
                (patient_id,),
            ).fetchall()
            if doc["stored_path"]
        )
        generated_rows = conn.execute(
            "SELECT id, pdf_path FROM generated_documents WHERE patient_id = ?",
            (patient_id,),
        ).fetchall()
        for generated in generated_rows:
            if generated["pdf_path"]:
                files_to_delete.append(Path(generated["pdf_path"]))
            files_to_delete.append(DATA / f"document_{generated['id']}.pdf")
        for prescription_id in child_ids["prescriptions"]:
            files_to_delete.append(DATA / f"ordonnance_{prescription_id}.pdf")
        for bilan_id in child_ids["bilans"]:
            files_to_delete.append(DATA / f"bilan_{bilan_id}.pdf")
        for score_id in child_ids["patient_scores"]:
            files_to_delete.append(DATA / f"score_{score_id}.pdf")
        files_to_delete.extend(
            [
                DATA / f"compte_rendu_cardio_{patient_id}.pdf",
                DATA / f"lettre_hospitalisation_{patient_id}.pdf",
                DATA / f"scores_export_{patient_id}.pdf",
                DATA / f"qr_patient_{patient_id}.png",
            ]
        )

        # Explicitly clean up related data (belt+suspenders beyond CASCADE)
        conn.execute("DELETE FROM old_patient_links WHERE patient_id = ?", (patient_id,))
        legacy_targets = {"patients": [patient_id], **child_ids}
        for table, ids in legacy_targets.items():
            if ids:
                conn.executemany(
                    "DELETE FROM old_record_links WHERE medismart_table = ? AND medismart_id = ?",
                    [(table, record_id) for record_id in ids],
                )
        conn.execute("DELETE FROM patient_specialty_data WHERE patient_id = ?", (patient_id,))
        conn.execute("DELETE FROM appointments WHERE patient_id = ?", (patient_id,))
        conn.execute("DELETE FROM patients WHERE id = ?", (patient_id,))
        conn.commit()

    cleanup = cleanup_patient_files(files_to_delete)
    detail = f"Suppression dossier: {patient_name}"
    if cleanup["errors"]:
        detail += f" | fichiers non supprimes: {len(cleanup['errors'])}"
    audit("delete", "patients", patient_id, detail)
    return {"ok": True, "deleted_id": patient_id, "name": patient_name, "cleanup": cleanup}


@app.post("/api/patients/{patient_id}/visits", status_code=201)
def create_visit(patient_id: int, payload: VisitIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO visits
            (patient_id, date_visite, motif, histoire, examens, diagnostics, traitements,
             poids, taille, tour_de_taille, tension, frequence_cardiaque, glycemie, hba1c,
             visit_fee, fee_paid, payment_status, visit_type, mode_paiement)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id,
                payload.date_visite or now_iso(),
                payload.motif,
                payload.histoire,
                payload.examens,
                payload.diagnostics,
                payload.traitements,
                payload.poids,
                payload.taille,
                payload.tour_de_taille,
                payload.tension,
                payload.frequence_cardiaque,
                payload.glycemie,
                payload.hba1c,
                payload.visit_fee,
                payload.fee_paid,
                payload.payment_status if payload.fee_paid >= payload.visit_fee and payload.visit_fee > 0 else ("partial" if payload.fee_paid > 0 else "pending"),
                payload.visit_type,
                payload.mode_paiement or "",
            ),
        )
        visit_id = cur.lastrowid
    audit("create", "visits", visit_id, f"Visite patient {patient_id}")
    return {"id": visit_id}


@app.put("/api/visits/{visit_id}")
def update_visit(visit_id: int, payload: VisitIn) -> dict[str, Any]:
    """Update an existing visit (clinical notes, vitals, payment fields)."""
    with connect() as conn:
        row = conn.execute("SELECT id FROM visits WHERE id=?", (visit_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Visite introuvable")
        actual_fee = float(payload.visit_fee or 0)
        fee_paid = float(payload.fee_paid or 0)
        if actual_fee > 0 and fee_paid >= actual_fee:
            status = "paid"
        elif fee_paid > 0:
            status = "partial"
        else:
            status = payload.payment_status or "pending"
        conn.execute(
            """
            UPDATE visits SET
              date_visite=?, motif=?, histoire=?, examens=?, diagnostics=?, traitements=?,
              poids=?, taille=?, tour_de_taille=?, tension=?, frequence_cardiaque=?, glycemie=?, hba1c=?,
              visit_fee=?, fee_paid=?, payment_status=?, visit_type=?, mode_paiement=?
            WHERE id=?
            """,
            (
                payload.date_visite or now_iso(),
                payload.motif,
                payload.histoire,
                payload.examens,
                payload.diagnostics,
                payload.traitements,
                payload.poids,
                payload.taille,
                payload.tour_de_taille,
                payload.tension,
                payload.frequence_cardiaque,
                payload.glycemie,
                payload.hba1c,
                actual_fee,
                fee_paid,
                status,
                payload.visit_type,
                payload.mode_paiement or "",
                visit_id,
            ),
        )
        conn.commit()
    audit("update", "visits", visit_id, "Mise a jour visite")
    return {"ok": True, "id": visit_id}


@app.delete("/api/visits/{visit_id}")
def delete_visit(visit_id: int) -> dict[str, Any]:
    """Delete one visit and detach records that reference it."""
    with connect() as conn:
        row = conn.execute(
            "SELECT id, patient_id, date_visite, motif FROM visits WHERE id=?",
            (visit_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Visite introuvable")

        patient_id = row["patient_id"]
        visit_label = " ".join(
            part for part in [str(row["date_visite"] or "")[:16], row["motif"] or ""]
            if part
        ).strip()

        for table in ("prescriptions", "hijama_appointments", "bilans", "patient_scores"):
            try:
                conn.execute(f"UPDATE {table} SET visit_id = NULL WHERE visit_id = ?", (visit_id,))
            except sqlite3.Error:
                pass
        conn.execute(
            "DELETE FROM old_record_links WHERE medismart_table='visits' AND medismart_id = ?",
            (visit_id,),
        )
        conn.execute("DELETE FROM visits WHERE id = ?", (visit_id,))
        conn.commit()

    audit("delete", "visits", visit_id, f"Suppression visite patient {patient_id}: {visit_label}")
    return {"ok": True, "deleted_id": visit_id, "patient_id": patient_id}


@app.get("/api/patients/{patient_id}/cardio")
def get_cardio(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        return cardio_summary_for_patient(conn, patient_id)


@app.put("/api/patients/{patient_id}/cardio-profile")
def upsert_cardio_profile(patient_id: int, payload: CardioProfileIn) -> dict[str, Any]:
    with connect() as conn:
        exists = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        conn.execute(
            """
            INSERT INTO cardio_profiles
            (patient_id, hypertension, diabetes, smoking, obesity, dyslipidemia, family_history_heart_disease,
             previous_infarction, previous_stroke, previous_angioplasty, previous_bypass, heart_failure,
             vascular_disease, abnormal_renal_function, abnormal_liver_function, bleeding_history, labile_inr,
             alcohol_or_drugs, current_medications, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(patient_id) DO UPDATE SET
              hypertension=excluded.hypertension, diabetes=excluded.diabetes, smoking=excluded.smoking,
              obesity=excluded.obesity, dyslipidemia=excluded.dyslipidemia,
              family_history_heart_disease=excluded.family_history_heart_disease,
              previous_infarction=excluded.previous_infarction, previous_stroke=excluded.previous_stroke,
              previous_angioplasty=excluded.previous_angioplasty, previous_bypass=excluded.previous_bypass,
              heart_failure=excluded.heart_failure, vascular_disease=excluded.vascular_disease,
              abnormal_renal_function=excluded.abnormal_renal_function, abnormal_liver_function=excluded.abnormal_liver_function,
              bleeding_history=excluded.bleeding_history, labile_inr=excluded.labile_inr,
              alcohol_or_drugs=excluded.alcohol_or_drugs, current_medications=excluded.current_medications,
              updated_at=excluded.updated_at
            """,
            (
                patient_id, int_bool(payload.hypertension), int_bool(payload.diabetes), int_bool(payload.smoking),
                int_bool(payload.obesity), int_bool(payload.dyslipidemia), int_bool(payload.family_history_heart_disease),
                int_bool(payload.previous_infarction), int_bool(payload.previous_stroke), int_bool(payload.previous_angioplasty),
                int_bool(payload.previous_bypass), int_bool(payload.heart_failure), int_bool(payload.vascular_disease),
                int_bool(payload.abnormal_renal_function), int_bool(payload.abnormal_liver_function), int_bool(payload.bleeding_history),
                int_bool(payload.labile_inr), int_bool(payload.alcohol_or_drugs), payload.current_medications, now_iso(),
            ),
        )
    audit("update", "cardio_profiles", patient_id, "Profil cardio")
    return {"ok": True}


@app.post("/api/patients/{patient_id}/vitals", status_code=201)
def add_vitals(patient_id: int, payload: VitalSignIn) -> dict[str, Any]:
    bmi = calculate_bmi(payload.weight, payload.height)
    heart_rate = payload.heart_rate
    if heart_rate is None:
        heart_rate = payload.frequence_cardiaque if payload.frequence_cardiaque is not None else payload.fre
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO vital_signs
            (patient_id, measured_at, systolic_bp, diastolic_bp, heart_rate, oxygen_saturation, weight, height, bmi, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id, payload.measured_at or now_iso(), payload.systolic_bp, payload.diastolic_bp,
                heart_rate, payload.oxygen_saturation, payload.weight, payload.height, bmi, payload.notes,
            ),
        )
        vital_id = cur.lastrowid
    audit("create", "vital_signs", vital_id, f"Constantes cardio patient {patient_id}")
    return {"id": vital_id, "bmi": bmi}


@app.post("/api/patients/{patient_id}/labs", status_code=201)
def add_labs(patient_id: int, payload: LabResultIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO lab_results
            (patient_id, measured_at, total_cholesterol, ldl, hdl, glucose, hba1c, triglycerides, troponin, bnp, nt_probnp, creatinine, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id, payload.measured_at or now_iso(), payload.total_cholesterol, payload.ldl, payload.hdl,
                payload.glucose, payload.hba1c, payload.triglycerides, payload.troponin, payload.bnp, payload.nt_probnp, payload.creatinine, payload.notes,
            ),
        )
        lab_id = cur.lastrowid
    audit("create", "lab_results", lab_id, f"Biologie cardio patient {patient_id}")
    return {"id": lab_id}


@app.post("/api/patients/{patient_id}/ecg", status_code=201)
def add_ecg(patient_id: int, payload: ECGRecordIn) -> dict[str, Any]:
    findings, severity = estimate_ecg(payload)
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO ecg_records
            (patient_id, document_id, recorded_at, rhythm, heart_rate, pr_ms, qrs_ms, qt_ms, qtc_ms, annotations, ai_findings, severity)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id, payload.document_id, payload.recorded_at or now_iso(), payload.rhythm, payload.heart_rate,
                payload.pr_ms, payload.qrs_ms, payload.qt_ms, payload.qtc_ms, payload.annotations,
                json.dumps(findings, ensure_ascii=False), severity,
            ),
        )
        ecg_id = cur.lastrowid
    audit("create", "ecg_records", ecg_id, f"ECG patient {patient_id}")
    return {"id": ecg_id, "findings": findings, "severity": severity}


@app.post("/api/patients/{patient_id}/imaging", status_code=201)
def add_imaging(patient_id: int, payload: ImagingReportIn) -> dict[str, Any]:
    severity = "critical" if payload.ejection_fraction is not None and payload.ejection_fraction < 35 else "abnormal" if payload.ejection_fraction is not None and payload.ejection_fraction < 50 else "normal"
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO imaging_reports
            (patient_id, document_id, imaging_type, performed_at, ejection_fraction, valve_status, wall_motion, report, severity)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id, payload.document_id, payload.imaging_type, payload.performed_at or now_iso(),
                payload.ejection_fraction, payload.valve_status, payload.wall_motion, payload.report, severity,
            ),
        )
        imaging_id = cur.lastrowid
    audit("create", "imaging_reports", imaging_id, f"Imagerie {payload.imaging_type}")
    return {"id": imaging_id, "severity": severity}


@app.post("/api/patients/{patient_id}/diagnoses", status_code=201)
def add_diagnosis(patient_id: int, payload: CardioDiagnosisIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO cardio_diagnoses (patient_id, diagnosis, status, diagnosed_at, notes)
            VALUES (?, ?, ?, ?, ?)
            """,
            (patient_id, payload.diagnosis, payload.status, payload.diagnosed_at or now_iso(), payload.notes),
        )
        diagnosis_id = cur.lastrowid
    audit("create", "cardio_diagnoses", diagnosis_id, payload.diagnosis)
    return {"id": diagnosis_id}


@app.delete("/api/patients/{patient_id}/diagnoses/{diagnosis_id}")
def delete_diagnosis(patient_id: int, diagnosis_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute(
            "SELECT diagnosis FROM cardio_diagnoses WHERE id = ? AND patient_id = ?",
            (diagnosis_id, patient_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Diagnostic introuvable")
        conn.execute(
            "DELETE FROM cardio_diagnoses WHERE id = ? AND patient_id = ?",
            (diagnosis_id, patient_id),
        )
    audit("delete", "cardio_diagnoses", diagnosis_id, row["diagnosis"])
    return {"deleted": diagnosis_id}


@app.post("/api/patients/{patient_id}/followups", status_code=201)
def add_followup(patient_id: int, payload: FollowupIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO followups (patient_id, due_at, reason, priority, status)
            VALUES (?, ?, ?, ?, ?)
            """,
            (patient_id, payload.due_at, payload.reason, payload.priority, payload.status),
        )
        followup_id = cur.lastrowid
    audit("create", "followups", followup_id, payload.reason)
    return {"id": followup_id}


@app.post("/api/patients/{patient_id}/followups/auto", status_code=201)
def auto_followup(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        summary = cardio_summary_for_patient(conn, patient_id)
        days = 30
        priority = "normal"
        reason = "Controle cardiologie programme"
        if any(alert["level"] == "danger" for alert in summary["alerts"]):
            days = 7
            priority = "urgent"
            reason = "Controle rapproche: alerte cardio"
        elif summary["alerts"]:
            days = 14
            priority = "high"
            reason = "Controle cardio: surveillance alerte"
        due_at = (datetime.now() + timedelta(days=days)).strftime("%Y-%m-%d %H:%M")
        cur = conn.execute(
            "INSERT INTO followups (patient_id, due_at, reason, priority, status) VALUES (?, ?, ?, ?, 'open')",
            (patient_id, due_at, reason, priority),
        )
        followup_id = cur.lastrowid
    audit("create", "followups", followup_id, "Suivi automatique cardio")
    return {"id": followup_id, "due_at": due_at, "priority": priority, "reason": reason}


@app.get("/api/medications")
def medications(search: str = "") -> dict[str, Any]:
    like = f"%{search.strip()}%"
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """
            SELECT * FROM medications
            WHERE ? = '%%' OR name LIKE ? OR dci LIKE ? OR class_name LIKE ?
            ORDER BY name LIMIT 80
            """,
            (like, like, like, like),
        ).fetchall())
    return {"rows": rows}


def split_terms(value: str | None) -> set[str]:
    if not value:
        return set()
    normalized = value.lower().replace(";", ",").replace("\n", ",")
    return {part.strip() for part in normalized.split(",") if part.strip()}


def int_bool(value: Any) -> int:
    return 1 if bool(value) else 0


def parse_bp(value: str | None) -> tuple[int | None, int | None]:
    if not value:
        return None, None
    cleaned = value.replace("\\", "/").replace("-", "/")
    parts = [part.strip() for part in cleaned.split("/") if part.strip()]
    numbers: list[int] = []
    for part in parts[:2]:
        digits = "".join(ch for ch in part if ch.isdigit())
        if digits:
            numbers.append(int(digits))
    if len(numbers) == 2:
        low, high = min(numbers), max(numbers)
        if high < 30:
            high *= 10
        if low < 30:
            low *= 10
        return high, low
    return None, None


def calculate_bmi(weight: float | None, height: float | None) -> float | None:
    if not weight or not height:
        return None
    height_m = height / 100 if height > 3 else height
    if height_m <= 0:
        return None
    return round(weight / (height_m * height_m), 1)


def latest_or_empty(rows: list[dict[str, Any]]) -> dict[str, Any]:
    return rows[0] if rows else {}


def estimate_ecg(payload: ECGRecordIn) -> tuple[list[dict[str, str]], str]:
    findings: list[dict[str, str]] = []
    severity = "normal"
    rhythm = (payload.rhythm or "").lower()
    if "af" in rhythm or "acfa" in rhythm or "fibrillation" in rhythm or "aryth" in rhythm:
        findings.append({"level": "danger", "message": "Rythme compatible avec arythmie/ACFA a confirmer par le cardiologue."})
        severity = "abnormal"
    if payload.heart_rate:
        if payload.heart_rate >= 120:
            findings.append({"level": "warning", "message": "Tachycardie detectee par frequence cardiaque."})
            severity = "abnormal"
        elif payload.heart_rate <= 50:
            findings.append({"level": "warning", "message": "Bradycardie detectee par frequence cardiaque."})
            severity = "abnormal"
    if payload.qtc_ms and payload.qtc_ms >= 500:
        findings.append({"level": "danger", "message": "QTc >= 500 ms: risque de QT long, verifier medicaments et electrolytes."})
        severity = "critical"
    elif payload.qtc_ms and payload.qtc_ms >= 470:
        findings.append({"level": "warning", "message": "QTc prolonge possible: controle ECG et contexte clinique."})
        severity = "abnormal"
    if not findings:
        findings.append({"level": "ok", "message": "Aucune alerte ECG simple detectee dans les champs saisis."})
    return findings, severity


def calculate_cardio_scores(patient: dict[str, Any], profile: dict[str, Any], latest_vital: dict[str, Any], latest_lab: dict[str, Any]) -> dict[str, Any]:
    age = int(patient.get("age") or 0)
    sex = (patient.get("sexe") or "").lower()
    female = "fem" in sex
    sbp = int(latest_vital.get("systolic_bp") or 0)
    total_chol = float(latest_lab.get("total_cholesterol") or 0)
    hdl = float(latest_lab.get("hdl") or 0)
    diabetes = bool(profile.get("diabetes"))
    smoking = bool(profile.get("smoking"))
    hypertension = bool(profile.get("hypertension")) or sbp >= 140

    cha = 0
    cha += 1 if profile.get("heart_failure") else 0
    cha += 1 if hypertension else 0
    cha += 2 if age >= 75 else 1 if age >= 65 else 0
    cha += 1 if diabetes else 0
    cha += 2 if profile.get("previous_stroke") else 0
    vascular = bool(profile.get("vascular_disease") or profile.get("previous_infarction") or profile.get("previous_angioplasty") or profile.get("previous_bypass"))
    cha += 1 if vascular else 0
    cha += 1 if female else 0

    has_bled = 0
    has_bled += 1 if sbp >= 160 or hypertension else 0
    has_bled += 1 if profile.get("abnormal_renal_function") else 0
    has_bled += 1 if profile.get("abnormal_liver_function") else 0
    has_bled += 1 if profile.get("previous_stroke") else 0
    has_bled += 1 if profile.get("bleeding_history") else 0
    has_bled += 1 if profile.get("labile_inr") else 0
    has_bled += 1 if age > 65 else 0
    has_bled += 1 if profile.get("alcohol_or_drugs") else 0

    framingham = None
    if 30 <= age <= 74 and sbp and total_chol and hdl:
        ln_age = math.log(age)
        ln_tc = math.log(total_chol)
        ln_hdl = math.log(hdl)
        ln_sbp = math.log(sbp)
        if female:
            beta_sum = 2.32888 * ln_age + 1.20904 * ln_tc - 0.70833 * ln_hdl + (2.82263 if hypertension else 2.76157) * ln_sbp + 0.52873 * int_bool(smoking) + 0.69154 * int_bool(diabetes)
            framingham = round((1 - math.pow(0.95012, math.exp(beta_sum - 26.1931))) * 100, 1)
        else:
            beta_sum = 3.06117 * ln_age + 1.12370 * ln_tc - 0.93263 * ln_hdl + (1.99881 if hypertension else 1.93303) * ln_sbp + 0.65451 * int_bool(smoking) + 0.57367 * int_bool(diabetes)
            framingham = round((1 - math.pow(0.88936, math.exp(beta_sum - 23.9802))) * 100, 1)

    ascvd = None
    if 40 <= age <= 79 and sbp and total_chol and hdl:
        ln_age = math.log(age)
        ln_tc = math.log(total_chol)
        ln_hdl = math.log(hdl)
        ln_sbp = math.log(sbp)
        if female:
            beta_sum = (
                -29.799 * ln_age + 4.884 * ln_age * ln_age + 13.54 * ln_tc - 3.114 * ln_age * ln_tc
                - 13.578 * ln_hdl + 3.149 * ln_age * ln_hdl + (2.019 if hypertension else 1.957) * ln_sbp
                + 7.574 * int_bool(smoking) - 1.665 * ln_age * int_bool(smoking) + 0.661 * int_bool(diabetes)
            )
            ascvd = round((1 - math.pow(0.9665, math.exp(beta_sum - (-29.18)))) * 100, 1)
        else:
            beta_sum = (
                12.344 * ln_age + 11.853 * ln_tc - 2.664 * ln_age * ln_tc - 7.99 * ln_hdl
                + 1.769 * ln_age * ln_hdl + (1.797 if hypertension else 1.764) * ln_sbp
                + 7.837 * int_bool(smoking) - 1.795 * ln_age * int_bool(smoking) + 0.658 * int_bool(diabetes)
            )
            ascvd = round((1 - math.pow(0.9144, math.exp(beta_sum - 61.18))) * 100, 1)

    return {
        "cha2ds2_vasc": {"value": cha, "level": "high" if cha >= 2 else "moderate" if cha == 1 else "low"},
        "has_bled": {"value": has_bled, "level": "high" if has_bled >= 3 else "moderate" if has_bled == 2 else "low"},
        "framingham_10y": {"value": framingham, "level": "high" if framingham and framingham >= 20 else "moderate" if framingham and framingham >= 10 else "low" if framingham is not None else "missing"},
        "ascvd_10y": {"value": ascvd, "level": "high" if ascvd and ascvd >= 20 else "intermediate" if ascvd and ascvd >= 7.5 else "borderline" if ascvd and ascvd >= 5 else "low" if ascvd is not None else "missing"},
        "inputs": {"age": age, "sex": patient.get("sexe"), "sbp": sbp or None, "total_cholesterol": total_chol or None, "hdl": hdl or None, "diabetes": diabetes, "smoking": smoking, "treated_hypertension": hypertension},
        "disclaimer": "Calcul local d'aide a la decision. Verifier les criteres, les unites et le contexte avant toute decision clinique.",
    }


def find_medication(meds: list[dict[str, Any]], raw_name: str) -> dict[str, Any] | None:
    target = raw_name.lower().strip()
    return next(
        (
            item for item in meds
            if item["name"].lower() in target
            or target in item["name"].lower()
            or ((item.get("dci") or "").lower() and (item.get("dci") or "").lower() in target)
            or ((item.get("dci") or "").lower() and target in (item.get("dci") or "").lower())
        ),
        None,
    )


@app.post("/api/ai/cardio-check")
def cardio_check(payload: AICheckIn) -> dict[str, Any]:
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        meds = rows_to_dicts(conn.execute("SELECT * FROM medications").fetchall())
        cardio = cardio_summary_for_patient(conn, payload.patient_id)

    allergies = split_terms(patient["allergies"])
    diseases = split_terms(patient["maladies"])
    profile = cardio["profile"]
    latest_lab = latest_or_empty(cardio["labs"])
    requested = [item.lower().strip() for item in payload.medications if item.strip()]
    warnings: list[dict[str, str]] = []
    suggestions: list[str] = []

    for med_name in requested:
        med = find_medication(meds, med_name)
        if not med:
            warnings.append({"level": "info", "message": f"{med_name}: medicament absent du dataset local."})
            continue
        contraindications = json.loads(med["contraindications"] or "[]")
        interactions = json.loads(med["interactions"] or "[]")
        med_label = med["name"]
        for allergy in allergies:
            contra_text = " ".join(contraindications).lower()
            if allergy and (allergy in med_label.lower() or allergy in (med["dci"] or "").lower() or allergy in contra_text):
                warnings.append({"level": "danger", "message": f"{med_label}: allergie potentielle signalee ({allergy})."})
        for disease in diseases:
            if any(disease in item.lower() or item.lower() in disease for item in contraindications):
                warnings.append({"level": "danger", "message": f"{med_label}: contre-indication possible avec {disease}."})
        for other in requested:
            if other != med_name and any(other in item.lower() or item.lower() in other for item in interactions):
                warnings.append({"level": "warning", "message": f"{med_label}: interaction possible avec {other}."})
        for warning in json.loads(med["warnings"] or "[]"):
            warnings.append({"level": "info", "message": f"{med_label}: {warning}"})

    if patient["age"] and patient["age"] >= 75:
        warnings.append({"level": "warning", "message": "Age >= 75 ans: verifier fonction renale, dose et risque hemorragique."})
    if patient["sexe"] and "fem" in patient["sexe"].lower() and (patient["age"] or 0) < 50:
        warnings.append({"level": "info", "message": "Patiente en age potentiel de grossesse: confirmer statut avant statine/AVK/ARA2."})
    if payload.analyses and "creatinine" in payload.analyses.lower():
        warnings.append({"level": "info", "message": "Analyse creatinine detectee: interpreter clairance avant anticoagulants/IEC/ARA2."})
    if latest_lab.get("creatinine") and latest_lab["creatinine"] > 1.5:
        warnings.append({"level": "warning", "message": "Creatinine elevee dans le dossier: verifier adaptation renale des anticoagulants/IEC/ARA2/diuretiques."})
    if cardio["scores"]["has_bled"]["value"] >= 3:
        warnings.append({"level": "warning", "message": f"HAS-BLED {cardio['scores']['has_bled']['value']}: risque hemorragique augmente, surveillance renforcee."})
    if any("hta" in disease or "hypertension" in disease for disease in diseases):
        suggestions.append("HTA: controler TA, creatinine/kaliemie, observance et episodes d'hypotension.")
    if any("diab" in disease for disease in diseases):
        suggestions.append("Diabete: integrer HbA1c, fonction renale et risque coronarien global.")
    if any("acfa" in disease or "aryth" in disease for disease in diseases):
        suggestions.append("ACFA/arythmie: verifier ECG, anticoagulation, INR/clairance et risque hemorragique.")
    if profile.get("hypertension"):
        suggestions.append("Protocole HTA typique: IEC/ARA2, inhibiteur calcique ou diuretique selon profil, avec controle TA et ionogramme.")
    if profile.get("previous_infarction") or profile.get("vascular_disease"):
        suggestions.append("Prevention secondaire CAD: antiagregant/statine forte intensite/beta-bloquant selon indication et tolerance.")
    if profile.get("heart_failure"):
        suggestions.append("Insuffisance cardiaque: verifier FEVG, IEC/ARNI, beta-bloquant, ARM, iSGLT2, diuretique selon congestion.")
    if not warnings:
        warnings.append({"level": "ok", "message": "Aucune alerte locale detectee dans le dataset exemple."})

    summary_parts = [
        f"Patient: {patient['nom']} {patient['prenom']}, age {patient['age'] or 'NA'}, sexe {patient['sexe'] or 'NA'}.",
        f"Contexte: maladies={patient['maladies'] or 'non renseigne'}, allergies={patient['allergies'] or 'non renseigne'}.",
        f"Scores: CHA2DS2-VASc={cardio['scores']['cha2ds2_vasc']['value']}, HAS-BLED={cardio['scores']['has_bled']['value']}, ASCVD={cardio['scores']['ascvd_10y']['value']}.",
        f"Medicaments controles: {', '.join(payload.medications) if payload.medications else 'aucun'}.",
        f"Analyses/contexte: {payload.analyses or 'non renseigne'}.",
        "Conclusion: aide locale de securite, decision finale par le cardiologue.",
    ]
    return {
        "warnings": warnings,
        "suggestions": suggestions,
        "summary": " ".join(summary_parts),
        "disclaimer": "Assistant d'aide uniquement. Il ne remplace pas le jugement du cardiologue. Le medecin valide toujours la prescription.",
    }


@app.post("/api/prescriptions", status_code=201)
def create_prescription(payload: PrescriptionIn) -> dict[str, Any]:
    check = cardio_check(AICheckIn(patient_id=payload.patient_id, medications=payload.lines))
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO prescriptions (patient_id, visit_id, lines, ai_warnings, consultation_summary, doctor_validated)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                payload.patient_id,
                payload.visit_id,
                json.dumps(payload.lines, ensure_ascii=False),
                json.dumps(check["warnings"], ensure_ascii=False),
                check.get("summary", ""),
                1 if payload.doctor_validated else 0,
            ),
        )
        prescription_id = cur.lastrowid
    audit("create", "prescriptions", prescription_id, "Ordonnance sauvegardee")
    return {"id": prescription_id, "warnings": check["warnings"]}


def _logo_image_reader_from_b64(logo_b64: str) -> Any:
    """Create a reportlab ImageReader from a base64 data URL or raw base64 string."""
    if not logo_b64 or not ImageReader:
        return None
    try:
        if logo_b64.startswith("data:"):
            logo_b64 = logo_b64.split(",", 1)[1]
        data = base64.b64decode(logo_b64)
        return ImageReader(io.BytesIO(data))
    except Exception:
        return None


def _draw_medical_logo(c, cx: float, cy: float, size: float = 22, logo_b64: str = "") -> None:
    """Draw the doctor's uploaded logo centered at (cx, cy). If no logo, draws nothing."""
    logo_reader = _logo_image_reader_from_b64(logo_b64)
    if logo_reader:
        c.drawImage(
            logo_reader,
            cx - size,
            cy - size,
            width=size * 4,
            height=size * 4,
            mask="auto",
            preserveAspectRatio=True,
            anchor="c",
        )


def _pdf_filename(patient: dict, doc_type: str = "Document") -> str:
    """Build a download filename like 'ORD_NOM_Prenom_14052026.pdf'."""
    nom = str(patient.get("nom") or "").strip().upper()
    prenom = str(patient.get("prenom") or "").strip()
    date_str = datetime.now().strftime("%d%m%Y")
    base = f"{nom}_{prenom}" if nom and prenom else (nom or prenom or doc_type)
    base = re.sub(r"[^\w\s-]", "", base).strip().replace(" ", "_")
    return f"{doc_type}_{base}_{date_str}.pdf"


def _draw_clinic_letterhead(c, width: float, height: float, settings: dict, patient: dict, title_lines: list[str]) -> float:
    """Draw the standard letterhead matching the simple clinic certificate template.
    Returns the y position where the body content should start.
    """
    doctor_name_raw = settings.get("DOCTOR_NAME") or "Dr."
    doctor_name = doctor_name_raw.strip()
    if doctor_name.lower().startswith("dr "):
        doctor_name = doctor_name[3:].strip()
    if doctor_name.lower().startswith("dr."):
        doctor_name = doctor_name[3:].strip()
    specialty = (settings.get("DOCTOR_SPECIALTY") or "").strip()
    order_number = settings.get("DOCTOR_ORDER_NUMBER") or ""
    phone = settings.get("DOCTOR_PHONE") or ""
    email = settings.get("DOCTOR_EMAIL") or ""
    address = settings.get("DOCTOR_ADDRESS") or ""
    city = settings.get("CLINIC_CITY") or ""

    is_a4 = width > 500
    left_x = 52 if is_a4 else 34
    top = height - 42
    now = datetime.now()
    # Scale fonts/spacing for A5 (A5 width ~420pt vs A4 ~595pt)
    s = 1.0 if is_a4 else 0.82

    # --- Left column: Doctor info ---
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Times-Bold", 10.5 * s)
    c.drawString(left_x, top, f"Dr.{doctor_name}.")
    c.setFont("Times-Bold", 10 * s)
    c.drawString(left_x, top - 18 * s, specialty.upper() if specialty else "")
    c.setFont("Times-Roman", 9 * s)
    c.drawString(left_x, top - 36 * s, f"N d'ordre des medecins : {order_number}")

    # --- Center: Logo ---
    _draw_medical_logo(c, width / 2, top - 12 * s, size=13 * s, logo_b64=settings.get("DOCTOR_LOGO_B64", ""))

    # --- Right column: Patient info (vertically stacked, right-aligned) ---
    # Stack patient info vertically but right-align to match separator end
    line_y = top
    right_margin = width - left_x
    
    # Patient info rows - right-aligned like doctor info is left-aligned
    patient_rows = [
        (f"Date: {now.strftime('%d/%m/%Y')}", "Times-Bold", 9.5 * s),
        (f"Nom: {str(patient.get('nom') or '').upper()}", "Times-Bold", 9.5 * s),
        (f"PrÃ©nom: {str(patient.get('prenom') or '')}", "Times-Bold", 9.5 * s),
        (f"Age: {patient.get('age') or ''} ans" if patient.get('age') else "", "Times-Bold", 9.5 * s),
    ]
    
    for text, font_name, font_size in patient_rows:
        if not text.strip():
            line_y -= 16 * s
            continue
        c.setFont(font_name, font_size)
        text_width = c.stringWidth(text, font_name, font_size)
        # Right-align: start from right margin and go left by text width
        x = right_margin - text_width
        c.drawString(x, line_y, text)
        line_y -= 16 * s

    # --- Horizontal separator ---
    c.setStrokeColorRGB(0, 0, 0)
    c.setLineWidth(1.5)
    sep_y = top - 54 * s
    c.line(left_x, sep_y, width - left_x, sep_y)

    # --- Title in bordered box ---
    title = title_lines[0].upper() if title_lines else ""
    box_top = sep_y - 10 * s
    box_h = 38 * s
    c.setLineWidth(1.5)
    c.rect(left_x, box_top - box_h, width - 2 * left_x, box_h, stroke=1, fill=0)
    c.setFont("Times-Bold", 14 * s)
    text_y = box_top - box_h / 2 - (4 * s)
    c.drawCentredString(width / 2, text_y, title)

    # Footer info stored on canvas for later use
    c._letterhead_phone = phone
    c._letterhead_email = email
    c._letterhead_address = address
    c._letterhead_city = city

    return box_top - box_h - 22  # body starts here


def _draw_clinic_footer(c, width: float, include_city: bool = True) -> None:
    """Draw the simple footer matching the clinic certificate template."""
    is_a4 = width > 500
    left_x = 52 if is_a4 else 38
    phone = getattr(c, "_letterhead_phone", "") or ""
    email = getattr(c, "_letterhead_email", "") or ""
    address = getattr(c, "_letterhead_address", "") or ""
    city = (getattr(c, "_letterhead_city", "") or "") if include_city else ""

    footer_y = 80
    c.setStrokeColorRGB(0, 0, 0)
    c.setLineWidth(0.8)
    c.setDash(2, 2)
    c.line(left_x, footer_y, width - left_x, footer_y)
    c.setDash()

    c.setFillColorRGB(0.14, 0.30, 0.13)
    c.rect(left_x, footer_y - 20, 6, 10, stroke=0, fill=1)
    c.setFillColorRGB(0, 0, 0)
    parts = []
    if phone:
        parts.append(phone)
    if email:
        parts.append(f"E.mail :{email}")
    if address:
        parts.append(address)
    if parts:
        c.setFont("Times-Bold", 8.5)
        c.drawCentredString(width / 2, footer_y - 17, " / ".join(parts))
    if city:
        c.setFont("Times-Bold", 10)
        c.drawCentredString(width / 2, footer_y - 33, f"***{city.upper()}***")


def build_a5_prescription_pdf(row: sqlite3.Row, prescription_id: int) -> FileResponse:
    """Build A5 prescription PDF matching the clinic letterhead template."""
    settings = get_all_settings()
    pdf_path = DATA / f"ordonnance_{prescription_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A5)
    width, height = A5
    margin_x = 42

    patient = {
        "nom": row["nom"],
        "prenom": row["prenom"],
        "age": row["age"],
        "date_naissance": row["date_naissance"],
        "telephone": row["telephone"],
    }

    body_y = _draw_clinic_letterhead(c, width, height, settings, patient, ["Ordonnance MÃ©dicale"])

    # --- Body: prescription lines ---
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica", 11)
    y = body_y
    line_height = 20

    def draw_wrapped(text: str, x: float, y: float, max_chars: int = 80) -> float:
        for raw_line in str(text or "").splitlines() or [""]:
            words = raw_line.split()
            current = ""
            for word in words:
                candidate = f"{current} {word}".strip()
                if len(candidate) > max_chars and current:
                    c.drawString(x, y, current)
                    y -= line_height
                    current = word
                else:
                    current = candidate
            if current:
                c.drawString(x, y, current)
                y -= line_height
            else:
                y -= line_height
        return y

    try:
        lines = json.loads(row["lines"] or "[]")
    except Exception:
        lines = []

    for index, line in enumerate(lines, start=1):
        if y < 105:
            _draw_clinic_footer(c, width, include_city=False)
            c.showPage()
            body_y = _draw_clinic_letterhead(c, width, height, settings, patient, ["Ordonnance MÃ©dicale"])
            y = body_y
        c.setFont("Helvetica-Bold", 11)
        c.drawString(margin_x + 4, y, f"{index}.")
        c.setFont("Helvetica", 11)
        y = draw_wrapped(str(line), margin_x + 28, y, max_chars=62) - 4

    # --- Signature area ---
    if y > 125:
        c.setStrokeColorRGB(0.81, 0.85, 0.89)
        c.setLineWidth(0.5)
        c.line(width - margin_x - 140, 125, width - margin_x, 125)
        c.setFillColorRGB(0.22, 0.27, 0.34)
        c.setFont("Helvetica-Oblique", 9.5)
        c.drawRightString(width - margin_x, 112, "Signature et Cachet du MÃ©decin")

    _draw_clinic_footer(c, width, include_city=False)
    c.save()
    patient = {
        "nom": row["nom"],
        "prenom": row["prenom"],
    }
    return FileResponse(pdf_path, media_type="application/pdf", filename=_pdf_filename(patient, "ORD"))


def build_sport_dispense_certificate_pdf(row: sqlite3.Row, doc_id: int) -> Path:
    settings = get_all_settings()
    pdf_path = DATA / f"document_{doc_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4

    doctor_name = format_doctor_template_name(settings.get("DOCTOR_NAME") or "Dr. Chiali Mohammed Kamel")
    doctor_name_sentence = re.sub(r"^dr\.?\s*", "", str(settings.get("DOCTOR_NAME") or "Chiali Mohammed Kamel").strip(), flags=re.I)
    specialty_raw = str(settings.get("DOCTOR_SPECIALTY") or "Medecin cardiologue").strip()
    specialty_header = specialty_raw.upper() if specialty_raw else "MEDECIN CARDIOLOGUE"
    specialty_sentence = specialty_raw.lower().replace("medecin ", "").strip() or specialty_raw.lower() or "cardiologue"
    order_number = settings.get("DOCTOR_ORDER_NUMBER") or "22/620/13"
    city = settings.get("CLINIC_CITY") or "SIDI BEL ABBES"
    phone = normalized_template_phone(settings.get("DOCTOR_PHONE"))
    email = normalized_template_email(settings.get("DOCTOR_EMAIL"))
    address = normalized_template_address(settings.get("DOCTOR_ADDRESS"), city)
    address_note = settings.get("DOCTOR_ADDRESS_NOTE") or "(ex :rue Gambetta)"

    patient_last = str(row["nom"] or "").upper()
    patient_first = str(row["prenom"] or "").upper()
    patient_age = str(row["age"] or "")
    patient_birth_date = format_display_date(row["date_naissance"] or "")
    patient_full_name = " ".join([part for part in [patient_last, patient_first] if part]).strip()
    patient_sex = str(row["sexe"] or "").strip().lower()
    is_female = patient_sex.startswith("f")
    patient_subject = "la patiente" if is_female else "le patient"
    patient_birth_label = "nee en" if is_female else "ne le"
    request_label = "l'interessee" if is_female else "l'interesse"
    school_year = extract_school_year((row["rendered_text"] or "") + "\n" + (row["body_html"] or ""))
    created_at = parse_optional_datetime(row["created_at"])

    def fit_size(text: str, font_name: str, size: float, max_width: float, min_size: float = 7.5) -> float:
        current = size
        while current > min_size and c.stringWidth(text, font_name, current) > max_width:
            current -= 0.2
        return current

    def draw_fit_left(text: str, x: float, y: float, font_name: str, size: float, max_width: float, min_size: float = 7.5) -> None:
        current = fit_size(text, font_name, size, max_width, min_size)
        c.setFont(font_name, current)
        c.drawString(x, y, text)

    def draw_fit_center(text: str, x: float, y: float, font_name: str, size: float, max_width: float, min_size: float = 8.0) -> None:
        current = fit_size(text, font_name, size, max_width, min_size)
        c.setFont(font_name, current)
        c.drawCentredString(x, y, text)

    def draw_wrapped(text: str, x: float, y: float, font_name: str, size: float, max_width: float, leading: float) -> float:
        lines = simpleSplit(text, font_name, size, max_width) if simpleSplit is not None else [text]
        c.setFont(font_name, size)
        for line in lines:
            c.drawString(x, y, line)
            y -= leading
        return y

    top_y = height - 42
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Times-Bold", 10.5)
    c.drawString(52, top_y, f"Dr.{doctor_name}.")
    c.setFont("Times-Bold", 10)
    c.drawString(52, top_y - 18, specialty_header)
    c.setFont("Times-Roman", 9)
    c.drawString(52, top_y - 36, f"N d'ordre des medecins : {order_number}")

    _draw_medical_logo(c, width / 2, top_y - 12, size=13, logo_b64=settings.get("DOCTOR_LOGO_B64", ""))

    # Patient info (vertically stacked, right-aligned)
    line_y = top_y
    right_margin = width - 56
    
    # Patient info rows - right-aligned like doctor info is left-aligned
    patient_rows = [
        (f"Date: {created_at.strftime('%d/%m/%Y')}", "Times-Bold", 12),
        (f"Nom: {patient_last}", "Times-Bold", 12),
        (f"PrÃ©nom: {patient_first}", "Times-Bold", 12),
        (f"Age: {patient_age} ans" if patient_age else "", "Times-Bold", 12),
    ]
    
    for text, font_name, font_size in patient_rows:
        if not text.strip():
            line_y -= 16
            continue
        c.setFont(font_name, font_size)
        text_width = c.stringWidth(text, font_name, font_size)
        # Right-align: start from right margin and go left by text width
        x = right_margin - text_width
        c.drawString(x, line_y, text)
        line_y -= 16

    box_left = 42
    box_top = height - 95
    box_width = width - 84
    box_height = 62
    c.setLineWidth(2.2)
    c.rect(box_left, box_top - box_height, box_width, box_height, stroke=1, fill=0)
    draw_fit_center("CERTIFICAT MEDICAL", width / 2, box_top - 22, "Times-Bold", 17, box_width - 20)
    draw_fit_center("DE DISPENSE DE L' ACTIVITE SPORTIVE", width / 2, box_top - 44, "Times-Bold", 15.5, box_width - 20)

    body_x = 76
    y = box_top - 96
    body_width = width - 152
    y = draw_wrapped(f"Je soussigne, Dr {doctor_name_sentence}, {specialty_sentence}, certifie que :", body_x, y, "Times-Bold", 10.5, body_width, 15) - 18
    y = draw_wrapped(f"{patient_subject} : ....{patient_full_name}....", body_x, y, "Times-Bold", 10.5, body_width, 15)
    y = draw_wrapped(f"{patient_birth_label} : ...............{patient_birth_date}........", body_x, y, "Times-Bold", 10.5, body_width, 15) - 18
    y = draw_wrapped("est suivie en cardiologie, dont son etat de sante lui dispense", body_x, y, "Times-Bold", 10.5, body_width, 15)
    y = draw_wrapped("de la pratique d'une activite sportive", body_x, y, "Times-Bold", 10.5, body_width, 15)
    y = draw_wrapped(f"durant l'annee scolaire {school_year}", body_x, y, "Times-Bold", 10.5, body_width, 15) - 48
    y = draw_wrapped(f"certificat delivree a la demande de {request_label} pour lui servir et faire valoir", body_x, y, "Times-Bold", 10.5, body_width, 15)
    draw_wrapped("ce que de droit", body_x, y, "Times-Bold", 10.5, body_width, 15)

    footer_y = 112
    c.setLineWidth(0.8)
    c.setDash(2, 2)
    c.line(56, footer_y, width - 56, footer_y)
    c.setDash()

    c.setFillColorRGB(0.14, 0.30, 0.13)
    c.rect(56, 92, 6, 10, stroke=0, fill=1)
    c.setFillColorRGB(0, 0, 0)
    draw_fit_center(f"{phone} /E.mail :{email}/   : {address}", width / 2, 95, "Times-Bold", 8.5, width - 130, 7.2)
    draw_fit_center(address_note, width / 2, 83, "Times-Bold", 8.2, width - 130, 7.0)
    draw_fit_center(f"***{city.upper()}***.", width / 2, 69, "Times-Bold", 10, width - 130, 8.0)

    c.save()
    return pdf_path


@app.get("/api/prescriptions/{prescription_id}/pdf")
def prescription_pdf(prescription_id: int) -> FileResponse:
    if canvas is None or A5 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    with connect() as conn:
        row = conn.execute(
            """
            SELECT pr.*, p.nom, p.prenom, p.age, p.code, p.date_naissance, p.telephone,
                   p.sexe, p.adresse, p.profession, p.allergies, p.maladies, p.antecedents
            FROM prescriptions pr JOIN patients p ON p.id = pr.patient_id
            WHERE pr.id = ?
            """,
            (prescription_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Ordonnance introuvable")
    return build_a5_prescription_pdf(row, prescription_id)


@app.get("/api/patients/{patient_id}/cardiology-report/pdf")
def cardiology_report_pdf(patient_id: int) -> FileResponse:
    if canvas is None or A4 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cardio = cardio_summary_for_patient(conn, patient_id)
    pdf_path = DATA / f"compte_rendu_cardio_{patient_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4
    y = height - 50
    c.setFont("Helvetica-Bold", 16)
    c.drawString(45, y, "Compte rendu de cardiologie")
    y -= 28
    c.setFont("Helvetica", 10)
    c.drawString(45, y, f"Patient: {patient['nom']} {patient['prenom']} | Age: {patient['age'] or ''} | Sexe: {patient['sexe'] or ''}")
    y -= 18
    c.drawString(45, y, f"Date: {now_iso()}")
    y -= 24
    for label, score in cardio["scores"].items():
        if label == "inputs":
            continue
        c.drawString(45, y, f"{label}: {score.get('value')} ({score.get('level')})")
        y -= 16
    y -= 8
    for alert in cardio["alerts"][:8]:
        c.drawString(45, y, f"Alerte: {alert['message'][:95]}")
        y -= 15
    y -= 8
    for imaging in cardio["imaging"][:4]:
        c.drawString(45, y, f"Imagerie {imaging['imaging_type']}: FEVG {imaging.get('ejection_fraction') or ''}% - {imaging.get('valve_status') or ''}")
        y -= 15
    c.setFont("Helvetica-Oblique", 8)
    c.drawString(45, 45, "Document local. Validation, interpretation et signature par le cardiologue.")
    c.save()
    return FileResponse(pdf_path, media_type="application/pdf", filename=pdf_path.name)


@app.get("/api/patients/{patient_id}/hospitalization-letter/pdf")
def hospitalization_letter_pdf(patient_id: int) -> FileResponse:
    if canvas is None or A4 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cardio = cardio_summary_for_patient(conn, patient_id)
    pdf_path = DATA / f"lettre_hospitalisation_{patient_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4
    y = height - 55
    c.setFont("Helvetica-Bold", 16)
    c.drawString(45, y, "Lettre d'orientation / hospitalisation cardiologie")
    y -= 30
    c.setFont("Helvetica", 10)
    c.drawString(45, y, f"Patient: {patient['nom']} {patient['prenom']} | Age: {patient['age'] or ''}")
    y -= 22
    c.drawString(45, y, "Motif: prise en charge cardiologique specialisee selon evaluation clinique.")
    y -= 22
    c.drawString(45, y, f"Antecedents / risques: {patient['maladies'] or 'Non renseignes'}")
    y -= 22
    for alert in cardio["alerts"][:6]:
        c.drawString(45, y, f"- {alert['message'][:100]}")
        y -= 16
    y -= 10
    c.drawString(45, y, "Merci de poursuivre l'evaluation et la prise en charge adaptee.")
    c.setFont("Helvetica-Oblique", 8)
    c.drawString(45, 45, "Document genere localement. Le medecin valide et signe avant transmission.")
    c.save()
    return FileResponse(pdf_path, media_type="application/pdf", filename=pdf_path.name)


def create_mobile_upload_token(patient_id: int) -> dict[str, str]:
    token = secrets.token_urlsafe(32)
    expires_at = (datetime.now() + timedelta(minutes=MOBILE_TOKEN_TTL_MINUTES)).isoformat(timespec="seconds")
    with connect() as conn:
        patient = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        conn.execute(
            "DELETE FROM mobile_upload_tokens WHERE patient_id = ? AND expires_at < ?",
            (patient_id, now_iso()),
        )
        conn.execute(
            "INSERT INTO mobile_upload_tokens (patient_id, token_hash, expires_at) VALUES (?, ?, ?)",
            (patient_id, hash_token(token), expires_at),
        )
    return {
        "url": mobile_upload_url(patient_id, token),
        "upload_endpoint": mobile_upload_endpoint(patient_id),
        "expires_at": expires_at,
    }


def validate_mobile_upload_token(conn: sqlite3.Connection, patient_id: int, token: str) -> None:
    if not token:
        raise HTTPException(status_code=401, detail="Token manquant")
    row = conn.execute(
        """
        SELECT * FROM mobile_upload_tokens
        WHERE patient_id = ? AND token_hash = ? AND revoked_at IS NULL
        ORDER BY created_at DESC LIMIT 1
        """,
        (patient_id, hash_token(token)),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Token invalide")
    if parse_iso_datetime(row["expires_at"]) < datetime.now():
        raise HTTPException(status_code=401, detail="Token expire")
    conn.execute("UPDATE mobile_upload_tokens SET last_used_at = ? WHERE id = ?", (now_iso(), row["id"]))


def mobile_token_error(patient_id: int, token: str) -> str:
    with connect() as conn:
        patient = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            return "Patient introuvable. Veuillez scanner un nouveau QR depuis le logiciel."
        if not token:
            return "Token manquant. Veuillez scanner un nouveau QR depuis le logiciel."
        row = conn.execute(
            """
            SELECT * FROM mobile_upload_tokens
            WHERE patient_id = ? AND token_hash = ? AND revoked_at IS NULL
            ORDER BY created_at DESC LIMIT 1
            """,
            (patient_id, hash_token(token)),
        ).fetchone()
        if not row:
            return "Lien invalide. Veuillez scanner un nouveau QR depuis le logiciel."
        if parse_iso_datetime(row["expires_at"]) < datetime.now():
            return "Lien expire. Generez un nouveau QR depuis le logiciel."
    return ""


def validate_mobile_file(file: UploadFile) -> None:
    filename = Path(file.filename or "").name
    extension = Path(filename).suffix.lower()
    mime_type = (file.content_type or "").lower()
    if extension in BLOCKED_EXTENSIONS:
        raise HTTPException(status_code=415, detail="Fichier executable/script refuse pour raisons de securite.")
    if extension not in ALLOWED_MOBILE_EXTENSIONS:
        raise HTTPException(status_code=415, detail="Type fichier non autorise. PDF, image, DICOM, TXT, CSV, DOCX ou XLSX uniquement.")
    if mime_type and mime_type not in ALLOWED_MOBILE_MIME_TYPES and extension not in {".dcm", ".dicom"}:
        raise HTTPException(status_code=415, detail="MIME fichier non autorise.")
    file.file.seek(0, 2)
    size = file.file.tell()
    file.file.seek(0)
    if size > MAX_MOBILE_FILE_BYTES:
        raise HTTPException(status_code=413, detail=f"Fichier trop volumineux. Maximum {MAX_MOBILE_FILE_BYTES // (1024*1024)} Mo.")


def save_uploaded_document(
    patient_id: int,
    type_document: str,
    file: UploadFile,
    notes: str = "",
    source: str = "desktop",
) -> dict[str, Any]:
    stored_type_document = "Document medical"
    patient_dir = UPLOADS / str(patient_id)
    patient_dir.mkdir(parents=True, exist_ok=True)
    safe_original = Path(file.filename or "document").name
    safe_name = f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:8]}_{safe_original}"
    stored = patient_dir / safe_name
    with stored.open("wb") as handle:
        shutil.copyfileobj(file.file, handle)
    with connect() as conn:
        patient = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            stored.unlink(missing_ok=True)
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cur = conn.execute(
            """
            INSERT INTO documents (patient_id, type_document, original_name, stored_path, mime_type, size_bytes, notes, source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (patient_id, stored_type_document, file.filename, str(stored), file.content_type, stored.stat().st_size, notes, source),
        )
        doc_id = cur.lastrowid
    audit("upload", "documents", doc_id, f"Upload {stored_type_document} depuis {source}")
    return {"id": doc_id, "file": safe_name, "source": source, "uploaded_at": now_iso()}


def setting_enabled(key: str) -> bool:
    return (get_setting(key) or "").strip().lower() in {"1", "true", "yes", "oui", "on"}


def normalize_ai_provider(value: str | None) -> str:
    provider = (value or "").strip().lower().replace("-", "_")
    aliases = {
        "openai": "openai",
        "openai_compatible": "openai",
        "openai-compatible": "openai",
        "compatible": "openai",
        "gemini": "gemini",
        "google": "gemini",
        "google_gemini": "gemini",
        "openrouter": "openrouter",
        "open_router": "openrouter",
        "local": "local",
        "ollama": "local",
        "local_ollama": "local",
        "ocr": "local",
        "disabled": "disabled",
        "desactive": "disabled",
        "dÃ©sactivÃ©": "disabled",
        "off": "disabled",
    }
    return aliases.get(provider, "disabled")


def ai_model_for_provider(provider: str) -> str:
    configured = (get_setting("AI_MODEL_NAME") or "").strip()
    if provider == "openai":
        return (get_setting("AI_OPENAI_MODEL") or "").strip() or configured or DEFAULT_SETTINGS["AI_OPENAI_MODEL"]
    if provider == "gemini":
        return (get_setting("AI_GEMINI_MODEL") or "").strip() or configured or DEFAULT_SETTINGS["AI_GEMINI_MODEL"]
    if provider == "openrouter":
        or_model = (get_setting("AI_OPENROUTER_SUMMARY_MODEL") or "").strip()
        if or_model:
            return or_model
        if not configured or configured.lower().startswith("gemini"):
            return DEFAULT_SETTINGS["AI_OPENROUTER_OCR_MODEL"]
    if provider == "local":
        return (get_setting("AI_LOCAL_MODEL") or "").strip() or "local-ocr-rules"
    return configured or DEFAULT_SETTINGS["AI_MODEL_NAME"]


def ai_document_model_for_provider(provider: str) -> str:
    if provider == "openrouter":
        return (get_setting("AI_OPENROUTER_OCR_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_OPENROUTER_OCR_MODEL"]
    if provider == "local":
        return "local-ocr-rules"
    return ai_model_for_provider(provider)


def ai_api_key_for_provider(provider: str) -> str:
    if provider == "gemini":
        return get_setting("AI_GEMINI_API_KEY").strip()
    if provider == "openrouter":
        return get_setting("AI_OPENROUTER_API_KEY").strip()
    if provider == "openai":
        return get_setting("AI_OPENAI_API_KEY").strip()
    return ""


def normalize_ai_provider(value: str | None) -> str:
    provider = (value or "").strip().lower().replace("-", "_")
    if provider in {"", "disabled", "desactive", "off"}:
        return "disabled"
    if provider in {"gemini", "google", "google_gemini"}:
        return "gemini"
    if provider in {"openai", "openai_compatible", "compatible"}:
        return "openai"
    if provider in {"groq", "groqcloud", "groq_cloud"}:
        return "groq"
    if provider in {"openrouter", "open_router"}:
        return "openrouter"
    if provider in {"local", "ollama", "ocr"}:
        return "local"
    return "disabled"


def ai_model_for_provider(provider: str) -> str:
    provider = normalize_ai_provider(provider)
    configured = (get_setting("AI_MODEL_NAME") or "").strip()
    if provider == "local":
        return "local-ocr-rules"
    if provider == "gemini":
        return (get_setting("AI_GEMINI_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_GEMINI_MODEL"]
    if provider == "openai":
        return (get_setting("AI_OPENAI_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_OPENAI_MODEL"]
    if provider == "groq":
        return (get_setting("AI_GROQ_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_GROQ_MODEL"]
    if provider == "openrouter":
        return (get_setting("AI_OPENROUTER_OCR_MODEL") or "").strip() or configured or DEFAULT_SETTINGS["AI_OPENROUTER_OCR_MODEL"]
    if provider == "disabled":
        return ""
    return configured or DEFAULT_SETTINGS["AI_MODEL_NAME"]


def ai_document_model_for_provider(provider: str, has_visual: bool = False) -> str:
    provider = normalize_ai_provider(provider)
    if provider == "local":
        return "local-ocr-rules"
    if provider == "gemini":
        return (get_setting("AI_GEMINI_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_GEMINI_MODEL"]
    if provider == "openai":
        return (get_setting("AI_OPENAI_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_OPENAI_MODEL"]
    if provider == "groq":
        if has_visual:
            return (get_setting("AI_GROQ_VISION_MODEL") or "").strip() or GROQ_DOCUMENT_VISION_MODEL
        return (get_setting("AI_GROQ_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_GROQ_MODEL"]
    if provider == "openrouter":
        configured = (get_setting("AI_OPENROUTER_OCR_MODEL") or "").strip() or DEFAULT_SETTINGS["AI_OPENROUTER_OCR_MODEL"]
        if has_visual and "vl" not in configured.lower() and "vision" not in configured.lower():
            return OPENROUTER_DOCUMENT_VISION_MODEL
        return configured
    if provider == "disabled":
        return ""
    return ai_model_for_provider(provider)


def ai_api_key_for_provider(provider: str) -> str:
    provider = normalize_ai_provider(provider)
    if provider == "gemini":
        return (get_setting("AI_GEMINI_API_KEY") or secret_env_value("AI_GEMINI_API_KEY")).strip()
    if provider == "openai":
        return (get_setting("AI_OPENAI_API_KEY") or os.environ.get("OPENAI_API_KEY", "")).strip()
    if provider == "groq":
        return (get_setting("AI_GROQ_API_KEY") or os.environ.get("GROQ_API_KEY", "")).strip()
    if provider == "openrouter":
        return (get_setting("AI_OPENROUTER_API_KEY") or os.environ.get("OPENROUTER_API_KEY", "")).strip()
    return ""


def cloud_ai_configured() -> bool:
    return bool(
        get_setting("CLOUD_AI_URL").strip()
        and get_setting("CLOUD_AI_DOCTOR_ID").strip()
        and get_setting("CLOUD_AI_SECRET").strip()
    )


def detect_document_type(document: dict[str, Any]) -> str:
    haystack = " ".join(
        str(document.get(key) or "")
        for key in ("type_document", "original_name", "mime_type", "notes")
    ).lower()
    normalized = unicodedata.normalize("NFKD", haystack).encode("ascii", "ignore").decode("ascii")
    if any(term in normalized for term in ("ecg", "electrocard", "electro cardiogramme")):
        return "ECG"
    if any(term in normalized for term in ("holter", "mapa", "mape")):
        return "Holter/MAPA"
    if any(term in normalized for term in ("analyse biologique", "biologie", "bilan", "laboratoire", "lab", "sang", "glycem", "hba1c", "creatin", "troponin", "crp", "nfs", "fns", "ionogramme", "lipid")):
        return "Analyse biologique"
    if any(term in normalized for term in ("echo coeur", "echocardi", "echo-doppler", "echodoppler")):
        return "Echocardiographie"
    if "irm" in normalized or "mri" in normalized:
        return "IRM"
    if "scanner" in normalized or " ct " in f" {normalized} " or "tomodensit" in normalized:
        return "Scanner"
    if any(term in normalized for term in ("radio thorax", "telethorax", "rx thorax", "chest xray", "chest x-ray")):
        return "Radiographie thoracique"
    if any(term in normalized for term in ("radio", "radiographie", "rx", "xray", "x-ray", "os", "bone", "fracture", "genou", "hanche", "bassin", "rachis", "pied", "main", "epaule", "cheville")):
        return "Radiographie osseuse"
    if "echo" in normalized or "echographie" in normalized or "ultrasound" in normalized:
        return "Echographie"
    if any(term in normalized for term in ("ordonnance", "prescription")):
        return "Ordonnance"
    if any(term in normalized for term in ("courrier", "lettre", "compte rendu", "rapport", "certificat")):
        return "Compte rendu medical"
    if any(term in normalized for term in ("pdf", "docx", "document")):
        return "Document medical"
    if "ecg" in haystack or "electrocard" in haystack:
        return "ECG"
    if any(term in haystack for term in ("analyse biologique", "biologie", "bilan", "laboratoire", "lab", "sang", "glycem", "hba1c", "creatin", "troponin", "crp")):
        return "Analyse biologique"
    if "irm" in haystack or "mri" in haystack:
        return "IRM"
    if "scanner" in haystack or "ct" in haystack or "tomodensit" in haystack:
        return "Scanner"
    if "echo" in haystack or "Ã©chographie" in haystack or "echographie" in haystack or "ultrasound" in haystack:
        return "Echographie"
    if "pdf" in haystack:
        return "PDF report"
    return "Other"


def guess_document_mime(document: dict[str, Any], path: Path) -> str:
    mime = (document.get("mime_type") or "").strip()
    if mime:
        return mime
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def is_cloud_supported_file(mime_type: str, path: Path) -> bool:
    suffix = path.suffix.lower()
    return mime_type.startswith("image/") or mime_type == "application/pdf" or suffix == ".pdf"


def normalize_risk_level(value: Any) -> str:
    raw = str(value or "").strip().lower()
    normalized = raw.replace("Ã©", "e").replace("Ã¨", "e").replace("Ãª", "e")
    if any(term in normalized for term in ("haut", "high", "eleve", "urgent", "critique", "severe")):
        return "Ã©levÃ©"
    if any(term in normalized for term in ("moyen", "medium", "modere", "intermediaire")):
        return "moyen"
    return "faible"


ANALYSIS_CATEGORY_KEYWORDS = {
    "ecg": ("ecg", "electrocardiogramme", "holter", "rythme cardiaque"),
    "imaging": ("radio", "radiographie", "scanner", "ct ", "irm", "mri", "echo", "echographie", "imagerie", "mammographie", "doppler", "tdm"),
    "biology": ("biolog", "laboratoire", "labo", "analyse de sang", "bilan", "serolog", "hematolog", "glycemie", "cholesterol"),
    "prescription": ("ordonnance", "prescription", "traitement", "posologie", "medicament"),
    "report": ("compte rendu", "compte-rendu", "courrier", "consultation", "hospitalisation", "operatoire", "lettre"),
}

ANALYSIS_CATEGORY_VALID = {"ecg", "imaging", "biology", "prescription", "report", "other"}


def normalize_analysis_category(value: Any, document_type: Any = "") -> str:
    """Map a free-form category/type to one of the canonical analysis categories."""
    raw = str(value or "").strip().lower()
    if raw in ANALYSIS_CATEGORY_VALID:
        return raw
    haystack = f"{raw} {str(document_type or '').lower()}"
    haystack = (
        haystack.replace("Ã©", "e").replace("Ã¨", "e").replace("Ãª", "e")
        .replace("é", "e").replace("è", "e").replace("ê", "e")
    )
    for category, keywords in ANALYSIS_CATEGORY_KEYWORDS.items():
        if any(kw in haystack for kw in keywords):
            return category
    return "other"


def parse_float(value: Any) -> float | None:
    if value is None:
        return None
    match = re.search(r"[-+]?\d+(?:[\.,]\d+)?", str(value))
    if not match:
        return None
    try:
        return float(match.group(0).replace(",", "."))
    except ValueError:
        return None


def limited_text(value: str, limit: int = 12000) -> str:
    text = (value or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if len(text) <= limit:
        return text
    return text[:limit] + "..."


def parse_ai_json_text(text: str) -> dict[str, Any]:
    cleaned = repair_mojibake_text(text).strip()
    cleaned = re.sub(r"^```(?:json)?", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"```$", "", cleaned).strip()
    candidates = [cleaned]
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0:
        candidates.append(cleaned[start:end + 1] if end > start else cleaned[start:])
    for candidate in candidates:
        try:
            return json.loads(candidate)
        except Exception:
            sanitized = sanitize_json_like_text(candidate)
            if sanitized != candidate:
                try:
                    return json.loads(sanitized)
                except Exception:
                    pass
    partial_source = candidates[-1] if candidates else cleaned
    partial = parse_partial_ai_json_text(partial_source)
    if partial:
        return partial
    return {"summary": cleaned}


def sanitize_json_like_text(text: str) -> str:
    """Remove common model JSON mistakes without altering quoted content."""
    source = str(text or "")
    out: list[str] = []
    in_string = False
    escaped = False
    index = 0
    while index < len(source):
        char = source[index]
        nxt = source[index + 1] if index + 1 < len(source) else ""
        if in_string:
            out.append(char)
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            index += 1
            continue
        if char == '"':
            in_string = True
            out.append(char)
            index += 1
            continue
        if char == "/" and nxt == "/":
            index += 2
            while index < len(source) and source[index] not in "\n\r":
                index += 1
            continue
        if char == "/" and nxt == "*":
            index += 2
            while index + 1 < len(source) and not (source[index] == "*" and source[index + 1] == "/"):
                index += 1
            index += 2
            continue
        out.append(char)
        index += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def _json_string_field(text: str, key: str) -> str:
    pattern = rf'"{re.escape(key)}"\s*:\s*"((?:[^"\\]|\\.)*)"'
    match = re.search(pattern, text, flags=re.DOTALL)
    if not match:
        return ""
    try:
        return json.loads(f'"{match.group(1)}"')
    except Exception:
        return match.group(1)


def _json_loose_string_field(text: str, key: str) -> str:
    value = _json_string_field(text, key)
    if value:
        return value
    match = re.search(rf'"{re.escape(key)}"\s*:\s*"', text, flags=re.DOTALL)
    if not match:
        return ""
    start = match.end()
    chars: list[str] = []
    escaped = False
    for char in text[start:]:
        if escaped:
            chars.append(char)
            escaped = False
            continue
        if char == "\\":
            escaped = True
            continue
        if char == '"':
            break
        chars.append(char)
    return repair_mojibake_text("".join(chars)).strip()


def _json_value_source(text: str, key: str) -> str:
    match = re.search(rf'"{re.escape(key)}"\s*:\s*', text)
    if not match:
        return ""
    start = match.end()
    if start >= len(text):
        return ""
    opener = text[start]
    closer = "]" if opener == "[" else "}" if opener == "{" else ""
    if not closer:
        end = re.search(r",\s*\"", text[start:])
        return text[start:start + end.start()].strip() if end else text[start:].strip().rstrip(",")
    depth = 0
    in_string = False
    escape = False
    for index in range(start, len(text)):
        char = text[index]
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char == opener:
            depth += 1
        elif char == closer:
            depth -= 1
            if depth == 0:
                return text[start:index + 1]
    return ""


def _json_list_field(text: str, key: str) -> list[Any]:
    source = _json_value_source(text, key)
    if source:
        try:
            parsed = json.loads(source)
            return parsed if isinstance(parsed, list) else []
        except Exception:
            pass
    match = re.search(rf'"{re.escape(key)}"\s*:\s*\[(.*?)(?:\]\s*,\s*"|\]\s*}}|$)', text, flags=re.DOTALL)
    if not match:
        return []
    items: list[str] = []
    for raw in re.findall(r'"((?:[^"\\]|\\.)*)"', match.group(1)):
        try:
            items.append(json.loads(f'"{raw}"'))
        except Exception:
            items.append(raw)
    return items


def parse_partial_ai_json_text(text: str) -> dict[str, Any]:
    cleaned = text[text.find("{"):] if "{" in text else text
    if not cleaned.lstrip().startswith("{"):
        return {}
    payload: dict[str, Any] = {}
    for key in ("category", "document_type", "summary", "risk_level", "recommendation", "raw_ocr", "uncertainty_level", "analysis_mode"):
        value = _json_loose_string_field(cleaned, key)
        if value:
            payload[key] = value
    for key in ("key_values", "important_points", "extracted_values", "possible_abnormalities", "structured_notes"):
        value = _json_list_field(cleaned, key)
        if value:
            payload[key] = value
    structured_source = _json_value_source(cleaned, "structured")
    if structured_source:
        try:
            structured = json.loads(sanitize_json_like_text(structured_source))
            if isinstance(structured, dict):
                payload["structured"] = structured
        except Exception:
            pass
    confidence_match = re.search(r'"confidence"\s*:\s*([0-9]+(?:[\.,][0-9]+)?)', cleaned)
    if confidence_match:
        payload["confidence"] = confidence_match.group(1).replace(",", ".")
    return payload


def normalize_text_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [repair_mojibake_text(item).strip() for item in value if repair_mojibake_text(item).strip()]
    if isinstance(value, dict):
        return [repair_mojibake_text(item).strip() for item in value.values() if repair_mojibake_text(item).strip()]
    text = repair_mojibake_text(value).strip()
    if not text:
        return []
    return [part.strip("-â€¢ \t") for part in re.split(r"[\n;]+", text) if part.strip("-â€¢ \t")]


def normalize_extracted_values(values: Any) -> list[dict[str, str]]:
    if not isinstance(values, list):
        return []
    normalized: list[dict[str, str]] = []
    for item in values:
        if not isinstance(item, dict):
            continue
        analyte = repair_mojibake_text(item.get("analyte") or item.get("name") or item.get("nom") or item.get("label") or "").strip()
        if not analyte:
            continue
        normalized.append({
            "id": item.get("id"),
            "analyte": analyte,
            "value": repair_mojibake_text(item.get("value") or item.get("valeur") or "").strip(),
            "unit": repair_mojibake_text(item.get("unit") or item.get("unite") or "").strip(),
            "reference_range": repair_mojibake_text(item.get("reference_range") or item.get("reference") or item.get("norme") or "").strip(),
            "abnormal_flag": repair_mojibake_text(item.get("abnormal_flag") or item.get("abnormal") or item.get("flag") or "").strip(),
        })
    return normalized


def normalize_key_values(values: Any) -> list[dict[str, str]]:
    if not isinstance(values, list):
        return []
    normalized: list[dict[str, str]] = []
    for item in values:
        if not isinstance(item, dict):
            continue
        key = repair_mojibake_text(item.get("key") or item.get("label") or item.get("name") or item.get("champ") or item.get("analyte") or "").strip()
        value = repair_mojibake_text(item.get("value") or item.get("valeur") or "").strip()
        if not key or not value:
            continue
        normalized.append({
            "key": key,
            "value": value,
            "unit": repair_mojibake_text(item.get("unit") or item.get("unite") or "").strip(),
            "explanation": repair_mojibake_text(item.get("explanation") or item.get("explication") or item.get("note") or "").strip(),
        })
    return normalized


def normalize_ai_payload(payload: dict[str, Any], document_type: str, raw_ocr: str = "") -> dict[str, Any]:
    values = normalize_extracted_values(
        payload.get("extracted_values")
        or payload.get("detected_values")
        or payload.get("valeurs_detectees")
        or payload.get("valeurs")
        or payload.get("labs")
    )
    key_values = normalize_key_values(
        payload.get("key_values")
        or payload.get("informations_extraites")
        or payload.get("keyValuePairs")
        or payload.get("champs")
    )
    if not key_values and values:
        key_values = [
            {
                "key": item.get("analyte", ""),
                "value": item.get("value", ""),
                "unit": item.get("unit", ""),
                "explanation": item.get("reference_range", "") or item.get("abnormal_flag", ""),
            }
            for item in values
            if item.get("analyte") and item.get("value")
        ]
    summary = repair_mojibake_text(
        payload.get("summary")
        or payload.get("resume_medical")
        or payload.get("rÃ©sumÃ© mÃ©dical")
        or payload.get("resume")
        or ""
    ).strip()
    if not summary:
        summary = "SynthÃ¨se IA non disponible pour ce document."
    safety_warning = repair_mojibake_text(AI_SAFETY_WARNING)
    analysis_mode = normalize_analysis_mode(payload.get("analysis_mode") or payload.get("mode") or AI_DEFAULT_ANALYSIS_MODE)
    recommendation = repair_mojibake_text(
        payload.get("recommendation")
        or payload.get("conclusion")
        or payload.get("avis")
        or safety_warning
    ).strip() or safety_warning
    result = {
        "category": normalize_analysis_category(payload.get("category"), payload.get("document_type") or document_type),
        "structured": payload.get("structured") if isinstance(payload.get("structured"), (dict, list)) else None,
        "document_type": repair_mojibake_text(payload.get("document_type") or payload.get("type_de_document") or document_type),
        "summary": summary,
        "key_values": key_values,
        "extracted_values": values,
        "possible_abnormalities": normalize_text_list(payload.get("possible_abnormalities") or payload.get("possible_risks") or payload.get("anomalies_possibles") or payload.get("risques_possibles")),
        "important_points": normalize_text_list(payload.get("important_points") or payload.get("points_importants") or payload.get("points_cles") or payload.get("points")),
        "risk_level": normalize_risk_level(payload.get("risk_level") or payload.get("niveau_urgence")),
        "recommendation": recommendation,
        "raw_ocr": limited_text(repair_mojibake_text(payload.get("raw_ocr") or payload.get("texte_brut_ocr") or raw_ocr or "")),
        "confidence": parse_float(payload.get("confidence")) if payload.get("confidence") is not None else None,
        "uncertainty_level": repair_mojibake_text(payload.get("uncertainty_level") or payload.get("niveau_incertitude") or "").strip(),
        "analysis_mode": analysis_mode,
    }
    if result["confidence"] is None:
        result["confidence"] = 0.35 if result["raw_ocr"] else 0.15
    result["confidence"] = max(0.0, min(1.0, float(result["confidence"])))
    return result


def build_document_ai_prompt(
    document_type: str,
    document: dict[str, Any],
    extracted_text: str,
    local_summary: dict[str, Any],
    analysis_mode: str,
) -> str:
    mode_guidance = {
        "short": "Reponds brievement, avec des listes courtes et une synthese clinique concise.",
        "normal": "Reponds de facon structuree avec un resume, les points importants et les risques potentiels.",
        "detailed": "Reponds de facon plus developpee, mais reste clinique et sans digression.",
    }[normalize_analysis_mode(analysis_mode)]
    extracted_text = limited_text(extracted_text, AI_DOCUMENT_CONTEXT_LIMIT)
    local_values = json.dumps(local_summary.get("extracted_values") or [], ensure_ascii=False, default=str)
    local_points = json.dumps(local_summary.get("important_points") or [], ensure_ascii=False, default=str)
    local_risks = json.dumps(local_summary.get("possible_abnormalities") or [], ensure_ascii=False, default=str)
    return f"""
Tu es un assistant d'aide a l'analyse de documents medicaux pour un medecin.
Ta mission n'est pas seulement d'extraire du texte: tu dois identifier le document lui-meme, comprendre sa famille medicale, extraire les donnees lisibles, analyser prudemment les resultats et commenter ce que le medecin doit verifier.
Ne fais pas confiance aveuglement au type declare par l'utilisateur: deduis le type reel depuis le nom, les notes, le texte OCR et, si elle est fournie, l'image du document.
Tu ne poses jamais de diagnostic final automatique et tu ne prescris jamais automatiquement. Le medecin valide, modifie ou rejette toute sortie.

Reponds uniquement en JSON valide avec les champs:
category, structured, document_type, summary, key_values, important_points, extracted_values, possible_abnormalities,
risk_level, recommendation, raw_ocr, confidence, uncertainty_level, analysis_mode.
Le champ category est OBLIGATOIRE et vaut EXACTEMENT une de ces cles: "ecg", "imaging", "biology", "prescription", "report", "other".
Le champ structured est OBLIGATOIRE et depend de la category choisie:
- ecg: {{"rhythm": "", "heart_rate": "", "intervals": {{"P": "", "PR": "", "QRS": "", "QT": "", "QTc": ""}}, "axis": "", "conduction": "", "interpretation": ""}}
- imaging: {{"modality": "", "region": "", "technique": "", "findings": [], "impression": "", "measurements": [{{"label": "", "value": "", "unit": ""}}]}}
- biology: {{"panels": [{{"name": "", "results": [{{"analyte": "", "value": "", "unit": "", "reference_range": "", "flag": "normal|bas|haut|critique"}}]}}]}}
- prescription: {{"medications": [{{"name": "", "dosage": "", "frequency": "", "duration": "", "route": ""}}], "instructions": []}}
- report: {{"sections": [{{"title": "", "content": ""}}], "diagnoses": [], "conclusion": ""}}
- other: {{"fields": [{{"label": "", "value": ""}}]}}
Laisse une valeur vide ("" ou []) si une information n'est pas visible, mais ne supprime aucune cle du schema structured.
key_values doit contenir les informations utiles du document sous forme:
[{{"key": "Nom du champ", "value": "valeur lue", "unit": "unite si presente", "explanation": "pourquoi cette information est utile"}}].
extracted_values sert aux valeurs numeriques cliniques/laboratoire/mesures ECG avec:
[{{"analyte": "nom", "value": "valeur", "unit": "unite", "reference_range": "norme lue", "abnormal_flag": "normal|haut|bas|critique|incertain"}}].
Utilise risk_level uniquement parmi: faible, moyen, eleve.
recommendation doit etre exactement: "{AI_SAFETY_WARNING}"
{mode_guidance}

Document:
- Nom fichier: {document.get("original_name") or ""}
- Notes medecin: {document.get("notes") or ""}
- Type medical estime localement depuis le fichier/notes: {document_type}
- Mode demande: {normalize_analysis_mode(analysis_mode)}

Extraction locale deja effectuee:
- Resume local: {local_summary.get("summary") or ""}
- Valeurs structurees locales: {local_values}
- Points importants locaux: {local_points}
- Risques locaux: {local_risks}

Texte extrait localement a utiliser sans le recopier en entier:
{extracted_text}

Regles de sortie:
- Resume en francais, de facon clinique et compacte.
- Le champ summary est OBLIGATOIRE et ne doit jamais etre vide: commence-le par le type reel deduit: "Document identifie: ...".
- Si l'image est jointe mais sans texte exploitable (trace ECG, radiographie, echographie, photo de lesion, schema), DECRIS quand meme visuellement ce que tu observes et produis un resume + des points importants bases sur l'image. N'ecris jamais "aucun texte exploitable" comme seul resultat tant qu'une image est fournie.
- Le champ important_points est OBLIGATOIRE et doit contenir au moins 2 elements: faits cliniques les plus utiles, observations visuelles, limites de lecture et examens/avis a rapprocher.
- Remplis key_values avec dates, identite, contexte, mesures, conclusions, valeurs importantes et qualite du document.
- Dans extracted_values, conserve les valeurs utiles et lisibles; pour une radio/ECG, mets les mesures seulement si elles sont visibles ou explicitement ecrites.
- Dans possible_abnormalities, liste uniquement les anomalies ou risques possibles a verifier, sans affirmer au-dela de ce qui est visible.
- Dans important_points, donne les faits cliniques les plus utiles, les limites de lecture et les examens/avis a rapprocher si necessaire.
- Si le texte ou l'image est pauvre, flou, coupe, bruite, manuscrit ou incomplet, indique clairement l'incertitude.
- Ne donne jamais une conclusion definitive de radiologue/cardiologue; formule comme aide a la lecture.

Exemples de conduite selon document:
- ECG 12 derivations: identifier rythme, frequence, regularite, axe si visible, PR/QRS/QT-QTc si lisibles, troubles de conduction, ST/T, extrasystoles, signes d'ischemie ou d'urgence a verifier. Extraire FC, PR, QRS, QT/QTc quand visibles. Commenter "traces a confirmer sur ECG original".
- Holter/MAPA: extraire duree, FC moyenne/min/max, pauses, ESV/ESA, episodes FA/TV, charge tensionnelle, moyenne jour/nuit, dipping, conclusions.
- Analyse biologique / bilan: extraire chaque analyte avec valeur, unite, norme et flag; commenter les anomalies (troponine, creatinine/DFG, ionogramme, NFS, CRP, HbA1c, bilan lipidique) et leur coherence clinique.
- Bilan cardiometabolique: reperer LDL/HDL/TG, glycemie/HbA1c, creatinine/DFG, microalbuminurie, TSH; signaler risque cardiovasculaire potentiel a integrer au dossier.
- Radiographie osseuse: identifier region et incidence; commenter alignement, fracture/luxation evidente, interligne, arthrose, lesions osseuses visibles, parties molles, limites de qualite; recommander correlation avec examen clinique et compte rendu radiologique.
- Radiographie thoracique: commenter qualite, cardiomegalie possible, surcharge, foyer, epanchement, pneumothorax evident, dispositifs visibles, limites.
- Scanner/IRM: identifier organe/protocole; extraire conclusions du compte rendu si texte; si image seule, decrire prudemment les structures visibles et limites, sans remplacer radiologue.
- Echocardiographie: extraire FEVG, diametres, valves, pressions, cinetique, pericarde, conclusion; signaler valeurs manquantes.
- Ordonnance/courrier/compte rendu: identifier auteur/date/patient, extraire diagnostic ou motif, traitement, posologies, examens demandes, consignes et elements a integrer au dossier.
- Document administratif ou non medical: le dire clairement, extraire les informations utiles, et eviter toute interpretation medicale.
""".strip()


LAB_ANALYTE_ALIASES: dict[str, list[str]] = {
    "Hb": ["hb", "hemoglobine", "hÃ©moglobine", "hemoglobin"],
    "WBC": ["wbc", "leucocytes", "globules blancs"],
    "Platelets": ["plaquettes", "platelets", "plt"],
    "Glucose": ["glucose", "glycemie", "glycÃ©mie"],
    "HbA1c": ["hba1c", "hb a1c", "hemoglobine glyquee", "hÃ©moglobine glyquÃ©e"],
    "Creatinine": ["creatinine", "crÃ©atinine"],
    "eGFR": ["egfr", "dfg", "clairance"],
    "LDL": ["ldl"],
    "HDL": ["hdl"],
    "Total cholesterol": ["cholesterol total", "cholestÃ©rol total", "total cholesterol"],
    "Triglycerides": ["triglycerides", "triglycÃ©rides", "tg"],
    "Troponin": ["troponine", "troponin"],
    "BNP": ["bnp"],
    "NT-proBNP": ["nt-probnp", "nt probnp", "ntprobnp"],
    "CRP": ["crp"],
    "AST": ["ast", "asat", "tgo"],
    "ALT": ["alt", "alat", "tgp"],
    "TSH": ["tsh"],
}


def extract_lab_values_from_text(text: str) -> list[dict[str, str]]:
    if not text:
        return []
    values: list[dict[str, str]] = []
    seen: set[str] = set()
    lines = [line.strip() for line in re.split(r"[\r\n]+", text) if line.strip()]
    if len(lines) <= 1:
        lines = re.split(r"\s{2,}|;", text)
    for line in lines:
        lower = line.lower()
        canonical = ""
        for analyte, aliases in LAB_ANALYTE_ALIASES.items():
            if any(alias in lower for alias in aliases):
                canonical = analyte
                break
        if not canonical or canonical in seen:
            continue
        match = re.search(r"([-+]?\d+(?:[\.,]\d+)?)\s*([a-zA-ZÂµ/%]+(?:/[a-zA-ZÂµ]+)?)?", line)
        if not match:
            continue
        reference = ""
        ref_match = re.search(r"(?:ref|rÃ©f|reference|norme|normal|valeurs usuelles)[^\d<>=-]*([<>]?\s*\d+(?:[\.,]\d+)?(?:\s*[-â€“]\s*\d+(?:[\.,]\d+)?)?)", line, re.IGNORECASE)
        if ref_match:
            reference = ref_match.group(1).strip()
        abnormal = ""
        if re.search(r"\b(H|L|haut|bas|Ã©lev|elev|high|low|anormal|\*)\b", line, re.IGNORECASE):
            abnormal = "anormal"
        values.append({
            "analyte": canonical,
            "value": match.group(1).replace(",", "."),
            "unit": (match.group(2) or "").strip(),
            "reference_range": reference,
            "abnormal_flag": abnormal,
        })
        seen.add(canonical)
    return values


def local_extract_text(path: Path, mime_type: str) -> str:
    suffix = path.suffix.lower()
    if mime_type == "application/pdf" or suffix == ".pdf":
        try:
            from pypdf import PdfReader  # type: ignore
            reader = PdfReader(str(path))
            return "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception:
            try:
                raw = path.read_bytes()
                decoded = raw.decode("utf-8", errors="ignore")
                if len(re.findall(r"[A-Za-zÃ€-Ã¿]{4,}", decoded)) < 10:
                    decoded = raw.decode("latin-1", errors="ignore")
                return decoded
            except Exception:
                return ""
    if suffix in {".txt", ".csv"} or mime_type.startswith("text/"):
        try:
            raw = path.read_bytes()
            try:
                return raw.decode("utf-8")
            except UnicodeDecodeError:
                return raw.decode("latin-1", errors="ignore")
        except Exception:
            return ""
    if suffix == ".docx" or mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        try:
            import zipfile
            import xml.etree.ElementTree as ET
            with zipfile.ZipFile(path) as archive:
                xml_data = archive.read("word/document.xml")
            root = ET.fromstring(xml_data)
            texts = [node.text or "" for node in root.iter() if node.tag.endswith("}t")]
            return "\n".join(text for text in texts if text.strip())
        except Exception:
            return ""
    if suffix == ".xlsx" or mime_type == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        try:
            import openpyxl  # type: ignore
            workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
            rows: list[str] = []
            for sheet in workbook.worksheets[:5]:
                rows.append(f"[Feuille: {sheet.title}]")
                for row in sheet.iter_rows(max_row=200, values_only=True):
                    values = [str(value).strip() for value in row if value is not None and str(value).strip()]
                    if values:
                        rows.append(" | ".join(values))
            return "\n".join(rows)
        except Exception:
            return ""
    if mime_type.startswith("image/"):
        try:
            from PIL import Image  # type: ignore
            import pytesseract  # type: ignore
            return pytesseract.image_to_string(Image.open(path), lang="fra+eng")
        except Exception:
            return ""
    return ""


def estimate_local_risk(document_type: str, values: list[dict[str, str]], text: str) -> str:
    lower = (text or "").lower()
    if any(term in lower for term in ("sus-dÃ©calage st", "sus decalage st", "stemi", "infarctus aigu", "embolie pulmonaire massive")):
        return "Ã©levÃ©"
    for item in values:
        analyte = item["analyte"].lower()
        value = parse_float(item.get("value"))
        abnormal = (item.get("abnormal_flag") or "").lower()
        if analyte == "troponin" and (abnormal or (value is not None and value > 0.04)):
            return "Ã©levÃ©"
        if analyte in {"bnp", "nt-probnp"} and value is not None and value > 400:
            return "moyen"
        if analyte == "creatinine" and value is not None and value > 1.5:
            return "moyen"
    if any((item.get("abnormal_flag") or "").strip() for item in values):
        return "moyen"
    if document_type == "ECG" and any(term in lower for term in ("tachycard", "bradycard", "aryth", "qt long", "qtc")):
        return "moyen"
    return "faible"


def local_rule_analysis(document: dict[str, Any], path: Path, document_type: str, raw_ocr: str | None = None) -> dict[str, Any]:
    mime_type = guess_document_mime(document, path)
    text = raw_ocr if raw_ocr is not None else local_extract_text(path, mime_type)
    text = limited_text(text)
    values = extract_lab_values_from_text(text)
    possible_abnormalities: list[str] = []
    important_points: list[str] = []
    if not text:
        important_points.append("OCR local indisponible ou texte non lisible.")
    if path.suffix.lower() in {".dcm", ".dicom"}:
        important_points.append("Fichier DICOM brut: l'IA ne remplace pas l'interprÃ©tation d'un radiologue.")
    if document_type in {"IRM", "Scanner", "Echographie"} and mime_type.startswith("image/"):
        important_points.append("Image mÃ©dicale brute: Ã  interprÃ©ter avec le compte rendu spÃ©cialisÃ©.")
    if values:
        abnormal_values = [item for item in values if item.get("abnormal_flag")]
        if abnormal_values:
            possible_abnormalities.extend(f"{item['analyte']} signalÃ© anormal" for item in abnormal_values)
    risk_level = estimate_local_risk(document_type, values, text)
    is_image = mime_type.startswith("image/") and path.suffix.lower() not in {".dcm", ".dicom"}
    if text:
        summary = f"Analyse locale OCR/rÃ¨gles pour {document_type}. Texte extrait partiellement et valeurs structurÃ©es lorsque visibles."
    elif is_image:
        summary = f"Image medicale ({document_type}) sans texte exploitable par OCR. Analyse visuelle par l'IA recommandee pour obtenir un resume et les points importants."
    else:
        summary = f"Analyse locale limitÃ©e pour {document_type}. Aucun texte exploitable n'a Ã©tÃ© extrait automatiquement."
    return normalize_ai_payload({
        "document_type": document_type,
        "summary": summary,
        "extracted_values": values,
        "possible_abnormalities": possible_abnormalities,
        "important_points": important_points,
        "risk_level": risk_level,
        "raw_ocr": text,
        "confidence": 0.45 if text else 0.15,
        "uncertainty_level": "Ã©levÃ©" if not text else "moyen",
    }, document_type, text)


def document_visual_part(document: dict[str, Any], path: Path) -> dict[str, Any] | None:
    mime_type = guess_document_mime(document, path)
    if not mime_type.startswith("image/"):
        return None
    if path.suffix.lower() in {".dcm", ".dicom"}:
        return None
    try:
        encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    except Exception:
        return None
    return {
        "type": "image_url",
        "image_url": {
            "url": f"data:{mime_type};base64,{encoded}",
            "detail": "high",
        },
    }


def build_document_ai_messages(prompt: str, document: dict[str, Any], path: Path) -> list[ChatMessage]:
    visual = document_visual_part(document, path)
    if not visual:
        return [
            ChatMessage(role="system", content=prompt),
            ChatMessage(role="user", content="Retourne uniquement le JSON demande."),
        ]
    return [
        ChatMessage(role="system", content=prompt),
        ChatMessage(
            role="user",
            content=[
                {
                    "type": "text",
                    "text": (
                        "Analyse directement l'image jointe comme document medical, "
                        "qu'elle contienne du texte lisible ou non (trace ECG, radiographie, "
                        "echographie, photo de lesion, schema, etc.). "
                        "Decris visuellement ce que tu observes meme sans texte exploitable. "
                        "Identifie le type reel du document, puis fournis OBLIGATOIREMENT un "
                        "resume clinique (champ summary) et une liste de points importants "
                        "(champ important_points). Retourne uniquement le JSON demande."
                    ),
                },
                visual,
            ],
        ),
    ]


def call_gemini_analysis(document: dict[str, Any], path: Path, document_type: str, model: str, api_key: str) -> dict[str, Any]:
    mime_type = guess_document_mime(document, path)
    if not is_cloud_supported_file(mime_type, path):
        return local_rule_analysis(document, path, document_type)
    prompt = build_ai_prompt(document_type, document)
    payload = {
        "contents": [{
            "role": "user",
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(path.read_bytes()).decode("ascii")}},
            ],
        }],
        "generationConfig": {
            "temperature": 0.1,
            "response_mime_type": "application/json",
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{quote(model, safe='')}:generateContent?key={quote(api_key, safe='')}"
    request = UrlRequest(url, data=json.dumps(payload).encode("utf-8"), headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=90) as response:
            response_data = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise HTTPException(status_code=502, detail=f"Erreur Gemini: {detail or exc.reason}")
    except (URLError, TimeoutError) as exc:
        raise HTTPException(status_code=502, detail=f"Gemini indisponible: {exc}")
    parts = response_data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    text = "\n".join(part.get("text", "") for part in parts if isinstance(part, dict))
    return normalize_ai_payload(parse_ai_json_text(text), document_type)


def call_gemini_text_probe(model: str, api_key: str) -> str:
    payload = {
        "contents": [{
            "role": "user",
            "parts": [{"text": "RÃ©ponds exactement OK. Test technique sans donnÃ©e mÃ©dicale."}],
        }],
        "generationConfig": {"temperature": 0},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{quote(model, safe='')}:generateContent?key={quote(api_key, safe='')}"
    request = UrlRequest(url, data=json.dumps(payload).encode("utf-8"), headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=45) as response:
            response_data = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise HTTPException(status_code=502, detail=f"Erreur Gemini: {detail or exc.reason}")
    except (URLError, TimeoutError) as exc:
        raise HTTPException(status_code=502, detail=f"Gemini indisponible: {exc}")
    parts = response_data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    return "\n".join(part.get("text", "") for part in parts if isinstance(part, dict)).strip()


def extract_openrouter_text(payload: Any) -> str:
    if isinstance(payload, dict):
        for key in ("generated_text", "text", "answer"):
            if payload.get(key):
                return str(payload[key])
        if payload.get("label"):
            return str(payload["label"])
        return json.dumps(payload, ensure_ascii=False)
    if isinstance(payload, list):
        fragments: list[str] = []
        for item in payload:
            if isinstance(item, dict):
                fragments.append(str(item.get("generated_text") or item.get("text") or item.get("label") or item))
            else:
                fragments.append(str(item))
        return "\n".join(fragments)
    return str(payload or "")


def call_openrouter_analysis(document: dict[str, Any], path: Path, document_type: str, model: str, api_key: str) -> dict[str, Any]:
    mime_type = guess_document_mime(document, path)
    raw_text = limited_text(local_extract_text(path, mime_type), AI_DOCUMENT_CONTEXT_LIMIT)
    local_preview = local_rule_analysis(document, path, document_type, raw_ocr=raw_text)
    if not raw_text and not document_visual_part(document, path):
        return local_preview
    analysis_mode = normalize_analysis_mode(document.get("analysis_mode") or ai_analysis_mode())
    prompt = build_document_ai_prompt(document_type, document, raw_text, local_preview, analysis_mode)
    messages = build_document_ai_messages(prompt, document, path)
    try:
        response = OpenRouterProvider(model=model, api_key=api_key, max_new_tokens=analysis_mode_token_limit(analysis_mode)).chat(messages)
    except AIProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:500]) from exc
    parsed = parse_ai_json_text(response.content)
    parsed.setdefault("analysis_mode", analysis_mode)
    parsed.setdefault("raw_ocr", raw_text)
    parsed.setdefault("summary", local_preview.get("summary"))
    parsed.setdefault("important_points", local_preview.get("important_points", []))
    parsed.setdefault("possible_abnormalities", local_preview.get("possible_abnormalities", []))
    parsed.setdefault("extracted_values", local_preview.get("extracted_values", []))
    parsed.setdefault("risk_level", local_preview.get("risk_level", "faible"))
    return normalize_ai_payload(parsed, document_type, raw_text)


def store_extracted_values(conn: sqlite3.Connection, analysis_id: int, document: dict[str, Any], values: list[dict[str, str]], confirmed: bool = False) -> None:
    for item in values:
        conn.execute(
            """
            INSERT INTO extracted_lab_values
            (patient_id, document_id, analyte, value, unit, reference_range, abnormal_flag, source_ai_analysis_id, doctor_confirmed)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                document["patient_id"],
                document["id"],
                item.get("analyte", ""),
                item.get("value", ""),
                item.get("unit", ""),
                item.get("reference_range", ""),
                item.get("abnormal_flag", ""),
                analysis_id,
                1 if confirmed else 0,
            ),
        )


def analysis_to_dict(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    result = repair_mojibake(dict(row))
    for key in ("extracted_json", "validated_extracted_json"):
        try:
            result[key] = json.loads(result[key] or "{}")
        except Exception:
            result[key] = {}
        result[key] = repair_mojibake(result[key])
    result["lab_values"] = rows_to_dicts(conn.execute(
        "SELECT * FROM extracted_lab_values WHERE source_ai_analysis_id = ? ORDER BY id",
        (row["id"],),
    ).fetchall())
    return result


def create_ai_analysis_record(
    conn: sqlite3.Connection,
    document: dict[str, Any],
    provider: str,
    model: str,
    document_type: str,
    data: dict[str, Any],
) -> dict[str, Any]:
    data = normalize_ai_payload(data or {}, document_type, (data or {}).get("raw_ocr", ""))
    document_type = data.get("document_type") or document_type
    analysis_mode = normalize_analysis_mode(data.get("analysis_mode") or ai_analysis_mode())
    extracted_json = json.dumps({**data, "analysis_mode": analysis_mode}, ensure_ascii=False)
    cur = conn.execute(
        """
        INSERT INTO ai_document_analyses
        (patient_id, document_id, provider, model, document_type, analysis_mode, summary, extracted_json, risk_level, confidence, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
        """,
        (
            document["patient_id"],
            document["id"],
            provider,
            model,
            document_type,
            analysis_mode,
            data.get("summary", ""),
            extracted_json,
            data.get("risk_level", "faible"),
            data.get("confidence", 0),
            now_iso(),
            now_iso(),
        ),
    )
    analysis_id = cur.lastrowid
    store_extracted_values(conn, analysis_id, document, data.get("extracted_values", []), confirmed=False)
    row = conn.execute("SELECT * FROM ai_document_analyses WHERE id = ?", (analysis_id,)).fetchone()
    return analysis_to_dict(conn, row)


def latest_document_analysis(conn: sqlite3.Connection, document_id: int, provider: str | None = None) -> sqlite3.Row | None:
    sql = "SELECT * FROM ai_document_analyses WHERE document_id = ?"
    params: list[Any] = [document_id]
    if provider:
        sql += " AND provider = ?"
        params.append(provider)
    sql += " ORDER BY created_at DESC, id DESC LIMIT 1"
    return conn.execute(sql, params).fetchone()


def analyze_document_with_ai(document_id: int, payload: AIAnalyzeIn) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Document introuvable")
        document = dict(row)
        analysis_mode = normalize_analysis_mode(payload.analysis_mode or ai_analysis_mode())
        if payload.force_local:
            provider = "local"
            cached = latest_document_analysis(conn, document_id, provider="local")
            if cached and not payload.re_analyze:
                return analysis_to_dict(conn, cached)
        else:

            provider = normalize_ai_provider(payload.provider or get_setting("AI_PROVIDER") or DEFAULT_SETTINGS["AI_PROVIDER"])
            if provider not in {"groq", "openai", "openrouter"}:
                provider = "groq" if ai_api_key_for_provider("groq") else "openai" if ai_api_key_for_provider("openai") else "openrouter"
            if not ai_document_ai_enabled():
                raise HTTPException(status_code=409, detail="Document AI disabled")
            api_key = ai_api_key_for_provider(provider)
            use_cloud = cloud_ai_configured()
            cached = latest_document_analysis(conn, document_id, provider="cloud" if use_cloud else provider)
            if cached and not payload.re_analyze:
                return analysis_to_dict(conn, cached)

        path = Path(document["stored_path"])
        if not path.exists():
            raise HTTPException(status_code=404, detail="Fichier document introuvable")
        if path.stat().st_size > max_ai_file_bytes():
            raise HTTPException(status_code=413, detail="Fichier trop volumineux pour l'analyse IA")
        document_type = detect_document_type(document)
        if payload.force_local:
            model = "local-ocr-rules"
            data = local_rule_analysis(document, path, document_type)
        else:
            local_preview = local_rule_analysis(document, path, document_type)
            raw_text = limited_text(local_preview.get("raw_ocr") or local_extract_text(path, guess_document_mime(document, path)), AI_DOCUMENT_CONTEXT_LIMIT)
            visual_part = document_visual_part(document, path)
            model = ai_document_model_for_provider(provider, has_visual=bool(visual_part))
            if not raw_text and not visual_part:
                data = local_preview
                provider = "local"
                model = "local-ocr-rules"
            else:
                prompt = build_document_ai_prompt(document_type, document, raw_text, local_preview, analysis_mode)
                messages = build_document_ai_messages(prompt, document, path)
                estimated_input_tokens = estimate_messages_tokens(messages)
                estimated_output_tokens = document_analysis_token_limit(analysis_mode, has_visual=bool(visual_part))
                ensure_ai_usage_budget(conn, estimated_input_tokens + estimated_output_tokens)

                # === CREDIT SYSTEM: classify action and check ===
                doc_type_lower = (document_type or "").lower()
                if "ecg" in doc_type_lower:
                    action_type = "ecg_analysis"
                elif "irm" in doc_type_lower or "mri" in doc_type_lower:
                    action_type = "irm_analysis"
                elif any(k in doc_type_lower for k in ("echo", "scanner", "ct", "imaging", "image", "rx", "radio", "radiographie")):
                    action_type = "image_analysis"
                elif any(k in doc_type_lower for k in ("lab", "biolog", "analyse")):
                    action_type = "lab_analysis"
                else:
                    action_type = "pdf_analysis"
                # === CLOUD PROXY REDIRECTION ===
                if use_cloud and not payload.force_local:
                    provider = "cloud"
                    try:
                        cloud_response = _cloud_ai_request(
                            "/api/me/ai/analyze-document",
                            {"document_id": document_id, "messages": [asdict(m) for m in messages], "action_type": action_type, "model": model, "max_tokens": estimated_output_tokens},
                            timeout=120,
                        )
                    except HTTPException as exc:
                        if visual_part and raw_text:
                            text_only_messages = [
                                ChatMessage(role="system", content=prompt),
                                ChatMessage(role="user", content="Retourne uniquement le JSON demande."),
                            ]
                            cloud_response = _cloud_ai_request(
                                "/api/me/ai/analyze-document",
                                {"document_id": document_id, "messages": [asdict(m) for m in text_only_messages], "action_type": action_type, "model": LOCKED_AI_MODEL, "max_tokens": document_analysis_token_limit(analysis_mode, has_visual=False)},
                                timeout=120,
                            )
                            messages = text_only_messages
                        elif visual_part and not raw_text:
                            detail = getattr(exc, "detail", None) or "Analyse visuelle IA indisponible pour cette image."
                            raise HTTPException(status_code=502, detail=str(detail)[:500]) from exc
                        else:
                            raise
                    if cloud_response is None:
                        parsed = data
                    else:
                        cloud_payload = cloud_response.get("analysis") or cloud_response.get("data") or cloud_response
                        if isinstance(cloud_payload, dict):
                            parsed = dict(cloud_payload)
                        else:
                            parsed = parse_ai_json_text(_extract_cloud_text(cloud_payload))
                        parsed.setdefault("analysis_mode", analysis_mode)
                        parsed.setdefault("raw_ocr", raw_text)
                        parsed.setdefault("summary", local_preview.get("summary"))
                        parsed.setdefault("important_points", local_preview.get("important_points", []))
                        parsed.setdefault("possible_abnormalities", local_preview.get("possible_abnormalities", []))
                        parsed.setdefault("extracted_values", local_preview.get("extracted_values", []))
                        parsed.setdefault("risk_level", local_preview.get("risk_level", "faible"))
                        data = normalize_ai_payload(parsed, document_type, raw_text)
                        output_tokens = estimate_text_tokens(json.dumps(parsed, ensure_ascii=False, default=str))
                        with connect() as usage_conn:
                            log_ai_usage(
                                usage_conn,
                                "document",
                                model,
                                estimated_input_tokens,
                                output_tokens,
                                estimated_input_tokens + output_tokens,
                                patient_id=document["patient_id"],
                                document_id=document_id,
                                analysis_mode=analysis_mode,
                            )
                else:
                    if not api_key:
                        provider_label = {"groq": "Groq", "openai": "OpenAI", "openrouter": "OpenRouter"}.get(provider, provider)
                        raise HTTPException(status_code=409, detail=f"Cle API {provider_label} manquante ou non configuree")

                    doctor_id_local = _doctor_id_from_request()
                    credit_cost_local = check_credits_or_raise(doctor_id_local, action_type)
                    response = None

                    try:
                        response = make_chat_provider(provider, model, max_new_tokens=estimated_output_tokens).chat(messages)
                    except AIProviderError as exc:
                        if visual_part and raw_text:
                            text_only_messages = [
                                ChatMessage(role="system", content=prompt),
                                ChatMessage(role="user", content="Retourne uniquement le JSON demande."),
                            ]
                            try:
                                response = make_chat_provider(provider, model, max_new_tokens=document_analysis_token_limit(analysis_mode, has_visual=False)).chat(text_only_messages)
                                messages = text_only_messages
                            except AIProviderError as retry_exc:
                                detail_msg = str(retry_exc)[:500]
                                deduct_credits(doctor_id_local, action_type, credit_cost_local,
                                               document_id=document_id, patient_id=document["patient_id"],
                                               success=False, details=detail_msg)
                                raise HTTPException(status_code=502, detail=detail_msg) from retry_exc
                        elif visual_part and not raw_text:
                            detail_msg = str(exc)[:500]
                            deduct_credits(doctor_id_local, action_type, credit_cost_local,
                                           document_id=document_id, patient_id=document["patient_id"],
                                           success=False, details=detail_msg)
                            raise HTTPException(status_code=502, detail=detail_msg) from exc
                        else:
                            detail_msg = str(exc)[:500]
                            deduct_credits(doctor_id_local, action_type, credit_cost_local,
                                           document_id=document_id, patient_id=document["patient_id"],
                                           success=False, details=detail_msg)
                            raise HTTPException(status_code=502, detail=detail_msg) from exc

                    if response is not None:
                        deduct_credits(doctor_id_local, action_type, credit_cost_local,
                                       document_id=document_id, patient_id=document["patient_id"],
                                       success=True, details=f"document_type={document_type}")
                        parsed = parse_ai_json_text(response.content)
                        parsed.setdefault("analysis_mode", analysis_mode)
                        parsed.setdefault("raw_ocr", raw_text)
                        parsed.setdefault("summary", local_preview.get("summary"))
                        parsed.setdefault("important_points", local_preview.get("important_points", []))
                        parsed.setdefault("possible_abnormalities", local_preview.get("possible_abnormalities", []))
                        parsed.setdefault("extracted_values", local_preview.get("extracted_values", []))
                        parsed.setdefault("risk_level", local_preview.get("risk_level", "faible"))
                        data = normalize_ai_payload(parsed, document_type, raw_text)
                        output_tokens = estimate_text_tokens(response.content)
                        with connect() as usage_conn:
                            log_ai_usage(
                                usage_conn,
                                "document",
                                model,
                                estimated_input_tokens,
                                output_tokens,
                                estimated_input_tokens + output_tokens,
                                patient_id=document["patient_id"],
                                document_id=document_id,
                                analysis_mode=analysis_mode,
                            )
        data = normalize_ai_payload(data, document_type, data.get("raw_ocr", ""))
        data["analysis_mode"] = analysis_mode if payload.force_local or provider in {"groq", "openai", "openrouter"} else data.get("analysis_mode", ai_analysis_mode())
        analysis = create_ai_analysis_record(conn, document, provider, model, document_type, data)
        conn.commit()
        audit("create", "ai_document_analyses", analysis["id"], f"Analyse IA {provider} document {document_id}")
        return analysis


def analyze_mobile_upload_in_background(document_id: int) -> None:
    if not ai_document_ai_enabled() or setting_enabled("AI_REQUIRE_MANUAL_CONSENT"):
        return
    payload = AIAnalyzeIn(
        consent_confirmed=True,
        analysis_mode=ai_analysis_mode(),
        re_analyze=False,
    )
    try:
        configured_provider = normalize_ai_provider(get_setting("AI_PROVIDER") or DEFAULT_SETTINGS["AI_PROVIDER"])
        if not cloud_ai_configured() and not ai_api_key_for_provider(configured_provider):
            payload.force_local = True
        analyze_document_with_ai(document_id, payload)
    except HTTPException:
        if not payload.force_local:
            try:
                analyze_document_with_ai(
                    document_id,
                    AIAnalyzeIn(force_local=True, analysis_mode=ai_analysis_mode(), re_analyze=False),
                )
            except Exception:
                pass
    except Exception:
        pass


def get_ai_analysis_or_404(conn: sqlite3.Connection, analysis_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM ai_document_analyses WHERE id = ?", (analysis_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Analyse IA introuvable")
    return row


LAB_RESULT_FIELD_MAP = {
    "total cholesterol": "total_cholesterol",
    "cholesterol total": "total_cholesterol",
    "ldl": "ldl",
    "hdl": "hdl",
    "glucose": "glucose",
    "glycemie": "glucose",
    "glycemie a jeun": "glucose",
    "triglycerides": "triglycerides",
    "hba1c": "hba1c",
    "hb a1c": "hba1c",
    "hemoglobine glyquee": "hba1c",
    "troponin": "troponin",
    "bnp": "bnp",
    "nt-probnp": "nt_probnp",
    "nt probnp": "nt_probnp",
    "creatinine": "creatinine",
}


VITAL_FIELD_MAP = {
    "tas": "systolic_bp",
    "pas": "systolic_bp",
    "sbp": "systolic_bp",
    "pression systolique": "systolic_bp",
    "tad": "diastolic_bp",
    "pad": "diastolic_bp",
    "dbp": "diastolic_bp",
    "pression diastolique": "diastolic_bp",
    "fc": "heart_rate",
    "fre": "heart_rate",
    "hr": "heart_rate",
    "frequence cardiaque": "heart_rate",
    "pouls": "heart_rate",
}


def normalize_analyte_key(analyte: str) -> str:
    text = unicodedata.normalize("NFKD", str(analyte or "")).encode("ascii", "ignore").decode("ascii")
    text = text.lower().replace("-", " ")
    text = re.sub(r"[^a-z0-9/% ]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def lab_result_field_for_analyte(analyte: str) -> str | None:
    normalized = analyte.strip().lower().replace("Ã©", "e").replace("Ã¨", "e")
    return LAB_RESULT_FIELD_MAP.get(normalized)

def lab_result_field_for_analyte(analyte: str) -> str | None:
    return LAB_RESULT_FIELD_MAP.get(normalize_analyte_key(analyte))


def vital_field_for_analyte(analyte: str) -> str | None:
    return VITAL_FIELD_MAP.get(normalize_analyte_key(analyte))


def parse_bp_value_pair(value: Any) -> tuple[int, int] | None:
    text = str(value or "").strip()
    match = re.search(r"(\d{2,3})\s*[/\-]\s*(\d{2,3})", text)
    if not match:
        return None
    return int(match.group(1)), int(match.group(2))


@app.post("/api/patients/{patient_id}/documents", status_code=201)
async def upload_document(
    patient_id: int,
    type_document: str = Form("Document medical"),
    notes: str = Form(""),
    file: UploadFile = File(...),
) -> dict[str, Any]:
    return save_uploaded_document(patient_id, type_document, file, notes, "desktop")


@app.get("/api/documents/{document_id}")
def download_document(document_id: int, download: int = 0) -> FileResponse:
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document introuvable")
    original_name = row["original_name"] or "document"
    mime = row["mime_type"] or "application/octet-stream"
    # Inline by default so PDFs/images render in iframe/img preview (no auto-download)
    # Pass ?download=1 to force browser download.
    # `Vary: Origin` + `no-cache` prevent the browser from reusing a cached
    # no-CORS copy (loaded via <img>/<iframe>) for a later CORS fetch(),
    # which would otherwise drop the Access-Control-Allow-Origin header.
    cors_cache_headers = {
        "Vary": "Origin",
        "Cache-Control": "no-cache, no-store, must-revalidate",
    }
    if download:
        return FileResponse(
            row["stored_path"],
            filename=original_name,
            media_type=mime,
            headers=dict(cors_cache_headers),
        )
    safe_name = original_name.replace('"', "'")
    headers = {"Content-Disposition": f'inline; filename="{safe_name}"', **cors_cache_headers}
    return FileResponse(row["stored_path"], media_type=mime, headers=headers)


@app.put("/api/documents/{document_id}/notes")
def update_document_notes(document_id: int, payload: DocumentNoteIn) -> dict[str, Any]:
    with connect() as conn:
        exists = conn.execute("SELECT id FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Document introuvable")
        conn.execute("UPDATE documents SET notes = ? WHERE id = ?", (payload.notes, document_id))
    audit("update", "documents", document_id, "Notes document")
    return {"ok": True}


@app.delete("/api/documents/{document_id}")
def delete_document(document_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Document introuvable")
        stored_path = row["stored_path"]
        original_name = row["original_name"] or "document"
        conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    if stored_path:
        Path(stored_path).unlink(missing_ok=True)
    audit("delete", "documents", document_id, f"Suppression {original_name}")
    return {"ok": True}


@app.post("/api/documents/{document_id}/ai-analyze")
def api_analyze_document(document_id: int, payload: AIAnalyzeIn | None = None) -> dict[str, Any]:
    analysis = analyze_document_with_ai(document_id, payload or AIAnalyzeIn())
    return {"analysis": analysis}


@app.post("/api/documents/{document_id}/sync-cloud")
def api_sync_cloud_analysis(document_id: int, body: dict[str, Any]) -> dict[str, Any]:
    with connect() as conn:
        doc = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Document introuvable")
        provider = body.get("provider", "cloud")
        model = body.get("model", "qwen-2.5-7b")
        data = body.get("data", {})
        if isinstance(data, str):
            data = parse_ai_json_text(data)
        # Use existing logic to save it as a local analysis
        detected_type = data.get("document_type") if isinstance(data, dict) else ""
        analysis = create_ai_analysis_record(conn, dict(doc), provider, model, detected_type or doc["type_document"], data)
    audit("sync", "ai_document_analyses", analysis["id"], f"Synchronisation cloud document {document_id}")
    return {"analysis": analysis}


@app.get("/api/documents/{document_id}/ai-analysis")
def api_document_ai_analysis(document_id: int) -> dict[str, Any]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_document_analyses WHERE document_id = ? ORDER BY created_at DESC, id DESC",
            (document_id,),
        ).fetchall()
        analyses = [analysis_to_dict(conn, row) for row in rows]
    return {"rows": analyses}


@app.put("/api/ai-analysis/{analysis_id}/accept")
def api_accept_ai_analysis(analysis_id: int, payload: AIAnalysisEditIn | None = Body(default=None)) -> dict[str, Any]:
    with connect() as conn:
        row = get_ai_analysis_or_404(conn, analysis_id)
        extracted = payload.extracted_json if payload and payload.extracted_json is not None else json.loads(row["extracted_json"] or "{}")
        summary = (payload.summary if payload and payload.summary is not None else row["validated_summary"] or row["summary"]) or ""
        conn.execute(
            """
            UPDATE ai_document_analyses
            SET status = 'accepted',
                validated_summary = ?,
                validated_extracted_json = ?,
                validated_by_doctor_at = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (summary, json.dumps(extracted, ensure_ascii=False), now_iso(), now_iso(), analysis_id),
        )
        updated = get_ai_analysis_or_404(conn, analysis_id)
        result = analysis_to_dict(conn, updated)
    audit("accept", "ai_document_analyses", analysis_id, "Analyse IA acceptee par le medecin")
    return {"analysis": result}


@app.put("/api/ai-analysis/{analysis_id}/reject")
def api_reject_ai_analysis(analysis_id: int) -> dict[str, Any]:
    with connect() as conn:
        get_ai_analysis_or_404(conn, analysis_id)
        conn.execute(
            "UPDATE ai_document_analyses SET status = 'rejected', validated_by_doctor_at = ?, updated_at = ? WHERE id = ?",
            (now_iso(), now_iso(), analysis_id),
        )
        result = analysis_to_dict(conn, get_ai_analysis_or_404(conn, analysis_id))
    audit("reject", "ai_document_analyses", analysis_id, "Analyse IA rejetee par le medecin")
    return {"analysis": result}


@app.put("/api/ai-analysis/{analysis_id}/edit")
def api_edit_ai_analysis(analysis_id: int, payload: AIAnalysisEditIn) -> dict[str, Any]:
    with connect() as conn:
        row = get_ai_analysis_or_404(conn, analysis_id)
        extracted = payload.extracted_json if payload.extracted_json is not None else json.loads(row["validated_extracted_json"] or row["extracted_json"] or "{}")
        summary = payload.summary if payload.summary is not None else row["validated_summary"] or row["summary"]
        risk_level = normalize_risk_level(payload.risk_level or row["risk_level"])
        confidence = payload.confidence if payload.confidence is not None else row["confidence"]
        conn.execute(
            """
            UPDATE ai_document_analyses
            SET validated_summary = ?,
                validated_extracted_json = ?,
                risk_level = ?,
                confidence = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (summary, json.dumps(extracted, ensure_ascii=False), risk_level, confidence, now_iso(), analysis_id),
        )
        result = analysis_to_dict(conn, get_ai_analysis_or_404(conn, analysis_id))
    audit("update", "ai_document_analyses", analysis_id, "Analyse IA modifiee par le medecin")
    return {"analysis": result}


@app.post("/api/ai-analysis/{analysis_id}/save-labs")
def api_save_ai_labs(analysis_id: int, payload: AISaveLabsIn | None = None) -> dict[str, Any]:
    with connect() as conn:
        analysis = get_ai_analysis_or_404(conn, analysis_id)
        document = conn.execute("SELECT * FROM documents WHERE id = ?", (analysis["document_id"],)).fetchone()
        if not document:
            raise HTTPException(status_code=404, detail="Document introuvable")
        values = payload.values if payload and payload.values else []
        if not values:
            values = [
                ExtractedLabValueIn(**dict(row))
                for row in conn.execute(
                    "SELECT * FROM extracted_lab_values WHERE source_ai_analysis_id = ?",
                    (analysis_id,),
                ).fetchall()
            ]
        mapped_labs: dict[str, float] = {}
        mapped_vitals: dict[str, int] = {}
        confirmed_ids: list[int] = []
        for item in values:
            number = parse_float(item.value)
            bp_pair = parse_bp_value_pair(item.value)
            normalized_analyte = normalize_analyte_key(item.analyte)
            if normalized_analyte in {"ta", "tension", "tension arterielle", "blood pressure"} and bp_pair:
                mapped_vitals["systolic_bp"], mapped_vitals["diastolic_bp"] = bp_pair
            else:
                lab_field = lab_result_field_for_analyte(item.analyte)
                vital_field = vital_field_for_analyte(item.analyte)
                if lab_field and number is not None:
                    mapped_labs[lab_field] = number
                if vital_field and number is not None:
                    mapped_vitals[vital_field] = int(round(number))
            if item.id:
                conn.execute(
                    """
                    UPDATE extracted_lab_values
                    SET analyte = ?, value = ?, unit = ?, reference_range = ?, abnormal_flag = ?, doctor_confirmed = 1
                    WHERE id = ? AND source_ai_analysis_id = ?
                    """,
                    (item.analyte, item.value, item.unit, item.reference_range, item.abnormal_flag, item.id, analysis_id),
                )
                confirmed_ids.append(item.id)
            else:
                cur = conn.execute(
                    """
                    INSERT INTO extracted_lab_values
                    (patient_id, document_id, analyte, value, unit, reference_range, abnormal_flag, source_ai_analysis_id, doctor_confirmed)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (
                        analysis["patient_id"],
                        analysis["document_id"],
                        item.analyte,
                        item.value,
                        item.unit,
                        item.reference_range,
                        item.abnormal_flag,
                        analysis_id,
                    ),
                )
                confirmed_ids.append(cur.lastrowid)
        lab_result_id = None
        vital_result_id = None
        if mapped_labs:
            columns = ["patient_id", "measured_at", "notes", *mapped_labs.keys()]
            placeholders = ", ".join("?" for _ in columns)
            notes = f"Valeurs confirmees depuis analyse IA document {analysis['document_id']}. {AI_SAFETY_WARNING}"
            params = [analysis["patient_id"], now_iso(), notes, *mapped_labs.values()]
            cur = conn.execute(
                f"INSERT INTO lab_results ({', '.join(columns)}) VALUES ({placeholders})",
                params,
            )
            lab_result_id = cur.lastrowid
        if mapped_vitals:
            columns = ["patient_id", "measured_at", "notes", *mapped_vitals.keys()]
            placeholders = ", ".join("?" for _ in columns)
            notes = f"Constantes confirmees depuis analyse IA document {analysis['document_id']}. {AI_SAFETY_WARNING}"
            params = [analysis["patient_id"], now_iso(), notes, *mapped_vitals.values()]
            cur = conn.execute(
                f"INSERT INTO vital_signs ({', '.join(columns)}) VALUES ({placeholders})",
                params,
            )
            vital_result_id = cur.lastrowid
        result = analysis_to_dict(conn, get_ai_analysis_or_404(conn, analysis_id))
    audit("create", "extracted_lab_values", analysis_id, "Valeurs cliniques IA confirmees")
    return {
        "ok": True,
        "analysis": result,
        "confirmed_ids": confirmed_ids,
        "lab_result_id": lab_result_id,
        "vital_result_id": vital_result_id,
    }


@app.post("/api/ai/test-provider")
def api_test_ai_provider(payload: AITestProviderIn | None = None) -> dict[str, Any]:
    body = payload or AITestProviderIn()
    provider = normalize_ai_provider(body.provider or get_setting("AI_PROVIDER") or DEFAULT_SETTINGS["AI_PROVIDER"])
    model = body.model or ai_model_for_provider(provider)
    api_key = ai_api_key_for_provider(provider)
    if not api_key:
        raise HTTPException(status_code=409, detail=f"Cle {provider or 'IA'} manquante")
    try:
        answer = make_chat_provider(provider, model, max_new_tokens=16).chat([
            ChatMessage(role="user", content="Reponds uniquement OK."),
        ])
    except AIProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:500]) from exc
    return {"ok": True, "provider": provider, "model": model, "message": (answer.content or "OK").strip() or "OK"}


@app.get("/api/ai/settings")
def api_ai_settings() -> dict[str, Any]:
    return {"settings": ai_settings_payload(), "safety_note": AI_DECISION_SUPPORT_WARNING}


@app.get("/api/ai/usage")
def api_ai_usage(limit: int = 12) -> dict[str, Any]:
    safe_limit = max(1, min(limit, 50))
    with connect() as conn:
        summary = ai_usage_summary(conn)
        recent = rows_to_dicts(
            conn.execute(
                "SELECT * FROM ai_usage_logs ORDER BY created_at DESC, id DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
        )
    return {"summary": summary, "recent": recent}


@app.put("/api/ai/settings")
def api_update_ai_settings(payload: AISettingsUpdateIn) -> dict[str, Any]:
    allowed = {key for key in DEFAULT_SETTINGS if key.startswith("AI_")}
    for key, value in payload.settings.items():
        normalized_key = key.upper()
        if normalized_key not in allowed:
            raise HTTPException(status_code=400, detail=f"Parametre IA non autorise: {key}")
        set_setting(normalized_key, "" if value is None else str(value))
    enforce_locked_ai_settings()
    audit("update", "ai_settings", None, "Parametres IA mis a jour")
    return {"ok": True, "settings": ai_settings_payload()}


def cloud_ai_config_payload() -> dict[str, Any]:
    config = {
        "url": get_setting("CLOUD_AI_URL").strip(),
        "doctor_id": get_setting("CLOUD_AI_DOCTOR_ID").strip(),
        "secret": get_setting("CLOUD_AI_SECRET").strip(),
    }
    return {"configured": bool(config["url"] and config["doctor_id"] and config["secret"]), "config": config}


@app.get("/api/ai/cloud-config")
def api_cloud_ai_config() -> dict[str, Any]:
    return cloud_ai_config_payload()


@app.put("/api/ai/cloud-config")
def api_update_cloud_ai_config(payload: CloudAIConfigIn) -> dict[str, Any]:
    set_setting("CLOUD_AI_URL", payload.url.strip())
    set_setting("CLOUD_AI_DOCTOR_ID", payload.doctor_id.strip())
    set_setting("CLOUD_AI_SECRET", payload.secret.strip())
    audit("update", "app_settings", None, "Configuration cloud IA mise a jour")
    return {"ok": True, **cloud_ai_config_payload()}


@app.post("/api/ai/chat")
def api_ai_chat(payload: AIChatIn) -> dict[str, Any]:
    return run_ai_chat(payload, patient_id=None)


@app.post("/api/ai/patient-chat/{patient_id}")
def api_ai_patient_chat(patient_id: int, payload: AIChatIn) -> dict[str, Any]:
    return run_ai_chat(payload, patient_id=patient_id)


@app.post("/api/ai/cloud-chat-sync")
def api_ai_cloud_chat_sync(payload: AICloudChatSyncIn) -> dict[str, Any]:
    message = payload.message.strip()
    answer = payload.answer.strip()
    if not message or not answer:
        raise HTTPException(status_code=400, detail="Message ou reponse IA vide")
    patient_id = payload.patient_id
    provider = "cloud"
    model = payload.model.strip() or "doctor-cloud"
    with connect() as conn:
        conversation_id = payload.conversation_id
        if conversation_id:
            conversation = conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone()
            if not conversation:
                raise HTTPException(status_code=404, detail="Conversation IA introuvable")
        else:
            cur = conn.execute(
                """
                INSERT INTO ai_conversations (patient_id, title, provider, model, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (patient_id, conversation_title(message), provider, model, now_iso(), now_iso()),
            )
            conversation_id = cur.lastrowid
        save_chat_message(conn, conversation_id, "user", message, {"patient_id": patient_id, "source": "cloud_direct"})
        save_chat_message(
            conn,
            conversation_id,
            "assistant",
            answer,
            {"provider": provider, "model": model, "patient_id": patient_id, "action_type": payload.action_type or "pdf_analysis"},
        )
        conn.execute(
            "UPDATE ai_conversations SET provider = ?, model = ?, updated_at = ? WHERE id = ?",
            (provider, model, now_iso(), conversation_id),
        )
        conversation = dict(conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone())
        messages = [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC",
                (conversation_id,),
            ).fetchall()
        ]
    audit("create", "ai_conversations", conversation_id, "Chat IA cloud direct")
    return {"conversation": conversation, "messages": messages, "provider": provider, "model": model}


# =====================================================================
# AI CREDIT SYSTEM - PUBLIC ENDPOINTS
# =====================================================================
@app.get("/api/ai/subscription")
def api_ai_subscription() -> dict[str, Any]:
    doctor_id = _doctor_id_from_request()
    state = subscription_state(doctor_id)
    state["plans"] = AI_PLANS
    state["credit_costs"] = credit_costs()
    return state


@app.get("/api/ai/credit-logs")
def api_ai_credit_logs(limit: int = 50) -> dict[str, Any]:
    doctor_id = _doctor_id_from_request()
    limit = max(1, min(int(limit or 50), 500))
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """SELECT * FROM ai_credit_logs WHERE doctor_id = ?
               ORDER BY created_at DESC, id DESC LIMIT ?""",
            (doctor_id, limit),
        ).fetchall())
        # Aggregate stats
        total_used = conn.execute(
            "SELECT COALESCE(SUM(credits_used), 0) AS total FROM ai_credit_logs WHERE doctor_id = ?",
            (doctor_id,),
        ).fetchone()["total"]
        cache_hits = conn.execute(
            "SELECT COUNT(*) AS total FROM ai_credit_logs WHERE doctor_id = ? AND cached = 1",
            (doctor_id,),
        ).fetchone()["total"]
        # Daily usage last 30 days
        daily = rows_to_dicts(conn.execute(
            """SELECT substr(created_at, 1, 10) AS day, SUM(credits_used) AS credits
               FROM ai_credit_logs WHERE doctor_id = ?
               GROUP BY day ORDER BY day DESC LIMIT 30""",
            (doctor_id,),
        ).fetchall())
    return {"rows": rows, "total_used": total_used, "cache_hits": cache_hits, "daily": daily}


@app.get("/api/ai/plans")
def api_ai_plans() -> dict[str, Any]:
    return {"plans": AI_PLANS, "credit_costs": credit_costs()}


class AIPlanChangeIn(BaseModel):
    plan_name: str


@app.post("/api/ai/subscription/plan")
def api_ai_change_plan(payload: AIPlanChangeIn) -> dict[str, Any]:
    plan_name = (payload.plan_name or "").strip().lower()
    if plan_name not in AI_PLANS:
        raise HTTPException(status_code=400, detail="Plan inconnu")
    plan = AI_PLANS[plan_name]
    doctor_id = _doctor_id_from_request()
    with connect() as conn:
        get_or_create_subscription(conn, doctor_id)
        conn.execute(
            """UPDATE ai_subscriptions
               SET plan_name = ?, monthly_credits = ?, unlimited = ?, updated_at = ?
               WHERE doctor_id = ?""",
            (plan_name, plan["monthly_credits"], 1 if plan["unlimited"] else 0, now_iso(), doctor_id),
        )
    audit("update", "ai_subscriptions", doctor_id, f"Plan -> {plan_name}")
    return subscription_state(doctor_id)


@app.post("/api/ai/subscription/toggle")
def api_ai_toggle() -> dict[str, Any]:
    doctor_id = _doctor_id_from_request()
    with connect() as conn:
        sub = get_or_create_subscription(conn, doctor_id)
        new_value = 0 if sub["ai_enabled"] else 1
        conn.execute(
            "UPDATE ai_subscriptions SET ai_enabled = ?, updated_at = ? WHERE doctor_id = ?",
            (new_value, now_iso(), doctor_id),
        )
    return subscription_state(doctor_id)


@app.get("/api/ai/conversations")
def api_ai_conversations(patient_id: int | None = None, limit: int = 30) -> dict[str, Any]:
    sql = "SELECT * FROM ai_conversations"
    params: list[Any] = []
    if patient_id is not None:
        sql += " WHERE patient_id = ?"
        params.append(patient_id)
    sql += " ORDER BY updated_at DESC, id DESC LIMIT ?"
    params.append(limit)
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(sql, params).fetchall())
    return {"rows": rows}


@app.get("/api/ai/conversations/{conversation_id}")
def api_ai_conversation(conversation_id: int) -> dict[str, Any]:
    with connect() as conn:
        conversation = conn.execute("SELECT * FROM ai_conversations WHERE id = ?", (conversation_id,)).fetchone()
        if not conversation:
            raise HTTPException(status_code=404, detail="Conversation IA introuvable")
        messages = rows_to_dicts(conn.execute(
            "SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC",
            (conversation_id,),
        ).fetchall())
    return {"conversation": dict(conversation), "messages": messages, "safety_note": AI_DECISION_SUPPORT_WARNING}


@app.get("/api/patients/{patient_id}/qr")
def patient_qr(patient_id: int) -> Response:
    token_info = create_mobile_upload_token(patient_id)
    url = token_info["url"]
    if qrcode is None:
        svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><rect width='240' height='240' fill='white'/><text x='16' y='110' font-size='12'>{url}</text></svg>"
        return Response(svg, media_type="image/svg+xml")
    img = qrcode.make(url)
    out = DATA / f"qr_patient_{patient_id}.png"
    img.save(out)
    return FileResponse(out, media_type="image/png")


@app.post("/api/patients/{patient_id}/mobile-upload-token", response_model=MobileUploadTokenOut)
def mobile_upload_token(patient_id: int) -> dict[str, str]:
    token_info = create_mobile_upload_token(patient_id)
    audit("create", "mobile_upload_tokens", patient_id, "QR upload mobile 15 minutes")
    return token_info


@app.get("/mobile-upload/{token}", response_class=HTMLResponse)
def mobile_upload_page_legacy(token: str) -> str:
    return """<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upload mobile</title></head>
    <body style="font-family:Arial;padding:20px;background:#e8f3ff"><h2>Ancien lien expire</h2><p>Veuillez scanner le nouveau QR code depuis le logiciel du cabinet.</p></body></html>"""


MOBILE_PAGE_HTML = """<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Upload Document Medical</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,sans-serif;background:linear-gradient(135deg,#e3f0ff 0%,#f0f7ff 100%);min-height:100vh;color:#173553}
.container{max-width:420px;margin:0 auto;padding:24px 16px}
.logo{text-align:center;margin-bottom:18px}
.logo h1{font-size:20px;color:#1a5276}
.logo p{font-size:13px;color:#5b7288}
.card{background:#fff;border-radius:12px;padding:20px;box-shadow:0 2px 12px rgba(0,0,0,.08);margin-bottom:16px}
.status{padding:10px 14px;border-radius:8px;font-size:13px;font-weight:600;margin-bottom:14px}
.status--ok{background:#effaf4;color:#1a5a3a;border:1px solid #56a37c}
.status--error{background:#fff0ee;color:#7b2118;border:1px solid #e8685a}
.status--info{background:#e8f3ff;color:#1a5276;border:1px solid #8fb8d8}
label{display:block;font-size:13px;font-weight:600;margin-bottom:6px;color:#1a5276}
select,input[type=file]{width:100%;padding:10px;border:1px solid #c4d9ed;border-radius:8px;font-size:14px;margin-bottom:12px;background:#f8fbff}
textarea{width:100%;padding:10px;border:1px solid #c4d9ed;border-radius:8px;font-size:14px;margin-bottom:12px;background:#f8fbff;resize:vertical;min-height:60px}
button[type=submit]{width:100%;padding:12px;background:linear-gradient(135deg,#1a5276,#2e86c1);color:#fff;border:none;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer}
button[type=submit]:disabled{opacity:.5;cursor:not-allowed}
.progress-bar{height:24px;border:1px solid #8fb8d8;border-radius:7px;background:#eef7ff;overflow:hidden;position:relative;margin-bottom:12px;display:none}
.progress-fill{height:100%;width:0%;background:linear-gradient(90deg,#56a37c,#3fa97a);border-radius:6px;transition:width .2s}
.progress-text{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:11px;font-weight:700;color:#173553}
.privacy{text-align:center;font-size:11px;color:#5b7288;margin-top:10px;line-height:1.5}
form{display:none}
</style>
</head>
<body>
<div class="container">
  <div class="logo">
    <h1>MediSmart</h1>
    <p>Upload document medical securise</p>
  </div>
  <div class="card">
    <div id="status" class="status status--info">Verification du lien...</div>
    <form id="uploadForm">
      <input type="hidden" name="type_document" value="Document medical" />
      <label>Notes (optionnel)</label>
      <textarea name="notes" placeholder="Ajouter une note..."></textarea>
      <label>Fichier (PDF, image, DICOM, TXT, CSV, DOCX, XLSX)</label>
      <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.dcm,.dicom,.txt,.csv,.docx,.xlsx" required />
      <div class="progress-bar" id="progressBar">
        <div class="progress-fill" id="progressFill"></div>
        <span class="progress-text" id="progressText"></span>
      </div>
      <button type="submit">Envoyer au dossier patient</button>
    </form>
  </div>
  <p class="privacy">Les fichiers sont envoyes directement au PC du cabinet.<br>Aucune donnee medicale n'est stockee en ligne.</p>
</div>
<script>
(function(){
  const ALLOWED=[".pdf",".jpg",".jpeg",".png",".dcm",".dicom"];
  const BLOCKED=[".exe",".bat",".cmd",".com",".msi",".scr",".pif",".vbs",".js",".ws",".wsf"];
  const MAX=50*1024*1024;
  const statusEl=document.getElementById("status");
  const form=document.getElementById("uploadForm");
  const fileInput=form.querySelector("input[name='file']");
  const progressBar=document.getElementById("progressBar");
  const progressFill=document.getElementById("progressFill");
  const progressText=document.getElementById("progressText");
  const params=new URLSearchParams(window.location.search);
  const token=params.get("token")||"";
  const pathMatch=window.location.pathname.match(/^\\/m\\/(\\d+)/);
  const patientId=pathMatch?pathMatch[1]:"";
  function show(msg,type){statusEl.textContent=msg;statusEl.className="status status--"+type}
  if(!patientId||!token){show("Lien invalide. Scannez un nouveau QR depuis le logiciel.","error");return}
  show("Lien valide 15 min. Choisissez un fichier a envoyer.","ok");
  form.style.display="block";
  function ext(name){const d=name.lastIndexOf(".");return d>=0?name.slice(d).toLowerCase():""}
  fileInput.addEventListener("change",function(){
    const f=fileInput.files[0];if(!f)return;
    const e=ext(f.name);
    if(BLOCKED.includes(e)){fileInput.value="";show("Fichier executable refuse.","error");return}
    if(!ALLOWED.includes(e)){fileInput.value="";show("Seuls PDF, JPG, PNG, DICOM sont acceptes.","error");return}
    if(f.size>MAX){fileInput.value="";show("Fichier trop gros. Maximum 50 Mo.","error");return}
    show(f.name+" ("+(f.size/1024/1024).toFixed(1)+" Mo) pret.","ok");
  });
  form.addEventListener("submit",function(ev){
    ev.preventDefault();
    const f=fileInput.files[0];if(!f){show("Choisissez un fichier.","error");return}
    const fd=new FormData(form);fd.set("token",token);
    const btn=form.querySelector("button");btn.disabled=true;
    show("Envoi en cours...","info");
    progressBar.style.display="block";progressFill.style.width="0%";progressText.textContent="0%";
    const xhr=new XMLHttpRequest();
    xhr.upload.addEventListener("progress",function(e){if(e.lengthComputable){const p=Math.round(e.loaded/e.total*100);progressFill.style.width=p+"%";progressText.textContent=p+"%"}});
    xhr.addEventListener("load",function(){
      if(xhr.status>=200&&xhr.status<300){form.reset();progressFill.style.width="100%";progressText.textContent="100%";show("Document envoye avec succes ! Il apparait sur le PC du cabinet.","ok")}
      else{try{show(JSON.parse(xhr.responseText).detail||"Erreur","error")}catch(e){show("Erreur (code "+xhr.status+")","error")}progressBar.style.display="none"}
      btn.disabled=false;
    });
    xhr.addEventListener("error",function(){show("Erreur reseau. Verifiez la connexion.","error");progressBar.style.display="none";btn.disabled=false});
    xhr.addEventListener("timeout",function(){show("Timeout. Le PC ne repond pas.","error");progressBar.style.display="none";btn.disabled=false});
    xhr.timeout=120000;
    xhr.open("POST","/api/patients/"+patientId+"/documents/upload-mobile");
    xhr.send(fd);
  });
})();
</script>
</body>
</html>"""


def mobile_error_page(message: str) -> str:
    safe = message.replace("<", "&lt;").replace(">", "&gt;")
    return f"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lien QR invalide</title>
<style>
body{{font-family:'Segoe UI',system-ui,sans-serif;background:#eef6ff;color:#173553;min-height:100vh;display:grid;place-items:center;margin:0;padding:20px}}
.card{{max-width:420px;background:#fff;border:1px solid #cfe1f3;border-radius:14px;padding:24px;box-shadow:0 10px 30px rgba(30,82,118,.12);text-align:center}}
h1{{font-size:20px;color:#1d4ed8;margin:0 0 10px}}p{{font-size:14px;line-height:1.5;color:#475569}}.badge{{display:inline-block;margin-top:10px;padding:6px 10px;border-radius:999px;background:#fff7ed;color:#9a3412;font-weight:700;font-size:12px}}
</style></head><body><main class="card"><h1>Upload mobile indisponible</h1><p>{safe}</p><span class="badge">Scanner un nouveau QR 15 min</span></main></body></html>"""


@app.get("/m/{patient_id}", response_class=HTMLResponse)
def self_hosted_mobile_page(patient_id: int, token: str = "") -> str:
    error = mobile_token_error(patient_id, token)
    if error:
        return mobile_error_page(error)
    return MOBILE_PAGE_HTML


@app.post("/api/patients/{patient_id}/documents/upload-mobile", status_code=201)
async def upload_document_mobile(
    patient_id: int,
    background_tasks: BackgroundTasks,
    token: str = Form(...),
    type_document: str = Form("Document medical"),
    notes: str = Form("Upload depuis telephone"),
    file: UploadFile = File(...),
) -> JSONResponse:
    validate_mobile_file(file)
    with connect() as conn:
        patient = conn.execute("SELECT id FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        validate_mobile_upload_token(conn, patient_id, token)
    result = save_uploaded_document(patient_id, type_document, file, notes, "QR Mobile")
    if ai_document_ai_enabled() and not setting_enabled("AI_REQUIRE_MANUAL_CONSENT"):
        background_tasks.add_task(analyze_mobile_upload_in_background, int(result["id"]))
        result["ai_analysis_status"] = "queued"
    return JSONResponse({"ok": True, "document": result}, status_code=201)


@app.post("/api/mobile-upload/{token}", status_code=201)
async def mobile_upload(token: str, type_document: str = Form("Document medical"), file: UploadFile = File(...)) -> JSONResponse:
    raise HTTPException(status_code=410, detail="Ancien endpoint desactive. Scanner un nouveau QR Vercel avec token 15 minutes.")


@app.get("/api/appointments")
def list_appointments(date_from: str = "", date_to: str = "") -> dict[str, Any]:
    sql = """
        SELECT a.*, p.nom, p.prenom, p.code
        FROM appointments a
        LEFT JOIN patients p ON p.id = a.patient_id
        WHERE (? = '' OR date(a.scheduled_at) >= date(?))
          AND (? = '' OR date(a.scheduled_at) <= date(?))
        ORDER BY a.scheduled_at ASC
        LIMIT 300
    """
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(sql, (date_from, date_from, date_to, date_to)).fetchall())
    return {"rows": rows}


@app.post("/api/appointments", status_code=201)
def create_appointment(payload: AppointmentIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO appointments
            (patient_id, title, scheduled_at, status, reminder_channel, reminder_note, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.patient_id,
                payload.title,
                payload.scheduled_at,
                payload.status,
                payload.reminder_channel,
                payload.reminder_note,
                payload.notes,
            ),
        )
        appointment_id = cur.lastrowid
    audit("create", "appointments", appointment_id, f"Rendez-vous {payload.status}")
    return {"id": appointment_id}


@app.put("/api/appointments/{appointment_id}")
def update_appointment(appointment_id: int, payload: AppointmentIn) -> dict[str, Any]:
    with connect() as conn:
        exists = conn.execute("SELECT id FROM appointments WHERE id = ?", (appointment_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Rendez-vous introuvable")
        conn.execute(
            """
            UPDATE appointments
            SET patient_id=?, title=?, scheduled_at=?, status=?, reminder_channel=?,
                reminder_note=?, notes=?, updated_at=?
            WHERE id=?
            """,
            (
                payload.patient_id,
                payload.title,
                payload.scheduled_at,
                payload.status,
                payload.reminder_channel,
                payload.reminder_note,
                payload.notes,
                now_iso(),
                appointment_id,
            ),
        )
    audit("update", "appointments", appointment_id, "Modification rendez-vous")
    return {"ok": True}


def _hijama_row_payload(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    data = dict(row)
    data["is_recommended"] = int(data.get("hijri_day") or 0) in HIJAMA_RECOMMENDED_HIJRI_DAYS
    return data


def _create_hijama_appointment_row(
    conn: sqlite3.Connection,
    payload: HijamaAppointmentIn,
    scheduled_at: str,
    series_id: str | None = None,
    session_index: int = 1,
) -> int:
    patient = conn.execute("SELECT id FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient introuvable")

    visit_fee = float(payload.visit_fee or 0)
    fee_paid = float(payload.fee_paid or 0)
    payment_status = payment_status_for_fee(visit_fee, fee_paid)
    cur_visit = conn.execute(
        """INSERT INTO visits
           (patient_id, date_visite, motif, diagnostics, visit_fee, fee_paid,
            payment_status, visit_type, mode_paiement)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            payload.patient_id,
            scheduled_at,
            "Hijama",
            payload.notes or "",
            visit_fee,
            fee_paid,
            payment_status,
            "Hijama",
            payload.mode_paiement or "",
        ),
    )
    visit_id = cur_visit.lastrowid
    hijri = hijri_for_date(conn, iso_date_from_db_datetime(scheduled_at))
    cur = conn.execute(
        """INSERT INTO hijama_appointments
           (patient_id, visit_id, scheduled_at, status, notes, hijri_day, hijri_month,
            hijri_year, hijri_label, hijri_source, series_id, session_index, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            payload.patient_id,
            visit_id,
            scheduled_at,
            payload.status or "scheduled",
            payload.notes or "",
            hijri.get("hijri_day"),
            hijri.get("hijri_month"),
            hijri.get("hijri_year"),
            hijri.get("hijri_label"),
            hijri.get("source"),
            series_id,
            session_index,
            now_iso(),
        ),
    )
    return int(cur.lastrowid)


def _recommended_hijama_datetimes(
    conn: sqlite3.Connection,
    start_date: str,
    preferred_time: str,
    count: int,
    months_ahead: int,
) -> list[str]:
    count = max(1, min(int(count or 1), 24))
    months_ahead = max(1, min(int(months_ahead or 6), 24))
    preferred_time = (preferred_time or HIJAMA_DEFAULT_TIME).strip()[:5] or HIJAMA_DEFAULT_TIME
    try:
        start = datetime.fromisoformat(start_date[:10])
    except Exception:
        start = datetime.now()
    results: list[str] = []
    seen: set[str] = set()
    year = start.year
    month = start.month
    for offset in range(months_ahead + 1):
        cursor_month = month + offset
        y = year + (cursor_month - 1) // 12
        m = ((cursor_month - 1) % 12) + 1
        days, _, _ = get_hijri_calendar_for_month(conn, y, m)
        for item in days:
            day_text = str(item.get("date") or "")
            if not day_text or day_text < start.strftime("%Y-%m-%d"):
                continue
            if int(item.get("hijri_day") or 0) not in HIJAMA_RECOMMENDED_HIJRI_DAYS:
                continue
            if day_text in seen:
                continue
            seen.add(day_text)
            results.append(normalize_db_datetime(f"{day_text} {preferred_time}"))
            if len(results) >= count:
                return results
    if not results:
        results.append(normalize_db_datetime(f"{start.strftime('%Y-%m-%d')} {preferred_time}"))
    return results[:count]


def _list_hijama_appointments(conn: sqlite3.Connection, where_sql: str = "", params: list[Any] | None = None) -> list[dict[str, Any]]:
    rows = rows_to_dicts(conn.execute(
        f"""SELECT h.*, p.nom, p.prenom, p.code, p.telephone,
                   v.visit_fee, v.fee_paid, v.payment_status, v.mode_paiement, v.visit_type
            FROM hijama_appointments h
            JOIN patients p ON p.id = h.patient_id
            LEFT JOIN visits v ON v.id = h.visit_id
            {where_sql}
            ORDER BY h.scheduled_at ASC, h.id ASC""",
        params or [],
    ).fetchall())
    return [_hijama_row_payload(row) for row in rows]


@app.get("/api/hijama/settings")
def hijama_settings() -> dict[str, Any]:
    return {
        "enabled": hijama_management_enabled(),
        "recommended_hijri_days": sorted(HIJAMA_RECOMMENDED_HIJRI_DAYS),
        "hijri_source": "AlAdhan gToHCalendar",
    }


@app.put("/api/hijama/settings")
def update_hijama_settings(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    enabled = bool(payload.get("enabled"))
    set_setting("HIJAMA_MANAGEMENT_ENABLED", "1" if enabled else "0")
    with connect() as conn:
        conn.execute("UPDATE users SET hijama_enabled = ? WHERE id = (SELECT id FROM users ORDER BY id LIMIT 1)", (1 if enabled else 0,))
    audit("update", "app_settings", None, f"Hijama Management {'enabled' if enabled else 'disabled'}")
    return {"ok": True, "enabled": enabled}


@app.get("/api/hijama/calendar")
def hijama_calendar(year: int, month: int, refresh: int = 0) -> dict[str, Any]:
    if month < 1 or month > 12:
        raise HTTPException(status_code=400, detail="Mois invalide")
    first, after = month_bounds(year, month)
    today = datetime.now().strftime("%Y-%m-%d")
    with connect() as conn:
        hijri_rows, source, updated_at = get_hijri_calendar_for_month(conn, year, month, bool(refresh))
        hijri_map = {row["date"]: row for row in hijri_rows}
        count_rows = conn.execute(
            """SELECT date(scheduled_at) AS day, COUNT(*) AS total
               FROM hijama_appointments
               WHERE date(scheduled_at) >= date(?) AND date(scheduled_at) < date(?)
                 AND status <> 'cancelled'
               GROUP BY date(scheduled_at)""",
            (first.strftime("%Y-%m-%d"), after.strftime("%Y-%m-%d")),
        ).fetchall()
        counts = {row["day"]: int(row["total"] or 0) for row in count_rows}

    days: list[dict[str, Any]] = []
    cursor = first
    while cursor < after:
        date_text = cursor.strftime("%Y-%m-%d")
        h = hijri_map.get(date_text) or _fallback_hijri_calendar(cursor.year, cursor.month)[cursor.day - 1]
        h_day = int(h.get("hijri_day") or 0)
        days.append({
            "date": date_text,
            "day": cursor.day,
            "weekday": cursor.weekday(),
            "is_today": date_text == today,
            "hijri_day": h_day,
            "hijri_month": h.get("hijri_month"),
            "hijri_year": h.get("hijri_year"),
            "hijri_month_label": h.get("hijri_month_label"),
            "hijri_label": h.get("hijri_label"),
            "hijri_source": h.get("source") or source,
            "is_recommended": h_day in HIJAMA_RECOMMENDED_HIJRI_DAYS,
            "appointment_count": counts.get(date_text, 0),
        })
        cursor += timedelta(days=1)

    return {
        "year": year,
        "month": month,
        "source": source,
        "updated_at": updated_at,
        "recommended_hijri_days": sorted(HIJAMA_RECOMMENDED_HIJRI_DAYS),
        "days": days,
    }


@app.get("/api/hijama/appointments")
def list_hijama_appointments(date: str = "", date_from: str = "", date_to: str = "", patient_id: int | None = None) -> dict[str, Any]:
    where = []
    params: list[Any] = []
    if date:
        where.append("date(h.scheduled_at) = date(?)")
        params.append(date)
    else:
        if date_from:
            where.append("date(h.scheduled_at) >= date(?)")
            params.append(date_from)
        if date_to:
            where.append("date(h.scheduled_at) <= date(?)")
            params.append(date_to)
    if patient_id:
        where.append("h.patient_id = ?")
        params.append(patient_id)
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    with connect() as conn:
        rows = _list_hijama_appointments(conn, where_sql, params)
    return {"rows": rows, "total": len(rows)}


@app.post("/api/hijama/appointments", status_code=201)
def create_hijama_appointment(payload: HijamaAppointmentIn) -> dict[str, Any]:
    created_ids: list[int] = []
    with connect() as conn:
        if payload.schedule_mode == "series":
            start_date = (payload.start_date or payload.scheduled_at or now_iso())[:10]
            datetimes = _recommended_hijama_datetimes(
                conn,
                start_date,
                payload.preferred_time or HIJAMA_DEFAULT_TIME,
                payload.series_count,
                payload.series_months,
            )
            series_id = uuid.uuid4().hex if len(datetimes) > 1 else None
            for index, scheduled_at in enumerate(datetimes, start=1):
                created_ids.append(_create_hijama_appointment_row(conn, payload, scheduled_at, series_id, index))
        else:
            scheduled_at = normalize_db_datetime(payload.scheduled_at)
            created_ids.append(_create_hijama_appointment_row(conn, payload, scheduled_at))
        conn.commit()
        rows = _list_hijama_appointments(
            conn,
            f"WHERE h.id IN ({','.join('?' for _ in created_ids)})",
            created_ids,
        )
    audit("create", "hijama_appointments", created_ids[0] if created_ids else None, f"{len(created_ids)} session(s) Hijama")
    return {"ids": created_ids, "created": rows}


@app.put("/api/hijama/appointments/{appointment_id}")
def update_hijama_appointment(appointment_id: int, payload: HijamaAppointmentIn) -> dict[str, Any]:
    scheduled_at = normalize_db_datetime(payload.scheduled_at)
    visit_fee = float(payload.visit_fee or 0)
    fee_paid = float(payload.fee_paid or 0)
    payment_status = payment_status_for_fee(visit_fee, fee_paid)
    with connect() as conn:
        exists = conn.execute("SELECT * FROM hijama_appointments WHERE id = ?", (appointment_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Rendez-vous Hijama introuvable")
        patient = conn.execute("SELECT id FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        hijri = hijri_for_date(conn, iso_date_from_db_datetime(scheduled_at))
        visit_id = exists["visit_id"]
        if visit_id:
            conn.execute(
                """UPDATE visits
                   SET patient_id=?, date_visite=?, motif=?, diagnostics=?, visit_fee=?,
                       fee_paid=?, payment_status=?, visit_type=?, mode_paiement=?
                   WHERE id=?""",
                (
                    payload.patient_id,
                    scheduled_at,
                    "Hijama",
                    payload.notes or "",
                    visit_fee,
                    fee_paid,
                    payment_status,
                    "Hijama",
                    payload.mode_paiement or "",
                    visit_id,
                ),
            )
        else:
            cur = conn.execute(
                """INSERT INTO visits
                   (patient_id, date_visite, motif, diagnostics, visit_fee, fee_paid,
                    payment_status, visit_type, mode_paiement)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    payload.patient_id,
                    scheduled_at,
                    "Hijama",
                    payload.notes or "",
                    visit_fee,
                    fee_paid,
                    payment_status,
                    "Hijama",
                    payload.mode_paiement or "",
                ),
            )
            visit_id = cur.lastrowid
        conn.execute(
            """UPDATE hijama_appointments
               SET patient_id=?, visit_id=?, scheduled_at=?, status=?, notes=?,
                   hijri_day=?, hijri_month=?, hijri_year=?, hijri_label=?,
                   hijri_source=?, updated_at=?
               WHERE id=?""",
            (
                payload.patient_id,
                visit_id,
                scheduled_at,
                payload.status or "scheduled",
                payload.notes or "",
                hijri.get("hijri_day"),
                hijri.get("hijri_month"),
                hijri.get("hijri_year"),
                hijri.get("hijri_label"),
                hijri.get("source"),
                now_iso(),
                appointment_id,
            ),
        )
        conn.commit()
        rows = _list_hijama_appointments(conn, "WHERE h.id = ?", [appointment_id])
    audit("update", "hijama_appointments", appointment_id, "Modification Hijama")
    return {"ok": True, "row": rows[0] if rows else None}


@app.delete("/api/hijama/appointments/{appointment_id}")
def delete_hijama_appointment(appointment_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT id, visit_id FROM hijama_appointments WHERE id = ?", (appointment_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Rendez-vous Hijama introuvable")
        visit_id = row["visit_id"]
        conn.execute("DELETE FROM hijama_appointments WHERE id = ?", (appointment_id,))
        if visit_id:
            conn.execute("DELETE FROM visits WHERE id = ?", (visit_id,))
        conn.commit()
    audit("delete", "hijama_appointments", appointment_id, "Suppression Hijama")
    return {"ok": True}


def detect_user_downloads_dir() -> Path:
    """Return the user's Downloads folder, falling back to ~/Downloads.

    On Windows we read the Shell Folders registry key to honor non-English
    locales and OneDrive-redirected Downloads folders. On other platforms
    we honor XDG_DOWNLOAD_DIR if available.
    """
    home = Path.home()

    if sys.platform.startswith("win"):
        try:
            import winreg  # type: ignore[import-not-found]

            shell_folders_key = (
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
            )
            downloads_guid = "{374DE290-123F-4565-9164-39C4925E467B}"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, shell_folders_key) as key:
                raw, _ = winreg.QueryValueEx(key, downloads_guid)
                expanded = os.path.expandvars(raw)
                candidate = Path(expanded)
                if candidate.parent.exists():
                    return candidate
        except Exception:
            pass
    else:
        xdg = os.environ.get("XDG_DOWNLOAD_DIR")
        if xdg:
            candidate = Path(os.path.expandvars(xdg)).expanduser()
            if candidate.parent.exists():
                return candidate

    return home / "Downloads"


def resolve_medismart_downloads_dir() -> Path:
    """Return the MEDISMART subfolder under the user's Downloads directory."""
    return detect_user_downloads_dir() / "MEDISMART"


class GoogleDriveError(RuntimeError):
    pass


GOOGLE_DRIVE_SCOPES = " ".join([
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/drive.file",
])
GOOGLE_DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder"


def google_drive_oauth_config() -> dict[str, str]:
    candidates = [
        DATA / "google_drive_oauth.json",
        ROOT / "google_drive_oauth.json",
        BACKEND / "google_drive_oauth.json",
        ROOT / "_up_" / "google_drive_oauth.json",
        Path(sys.executable).resolve().parent / "google_drive_oauth.json",
        Path(sys.executable).resolve().parent / "_up_" / "google_drive_oauth.json",
    ]
    if getattr(sys, "_MEIPASS", None):
        candidates.append(Path(sys._MEIPASS) / "google_drive_oauth.json")
        candidates.append(Path(sys._MEIPASS) / "_up_" / "google_drive_oauth.json")
    for path in candidates:
        try:
            if not path.is_file():
                continue
            data = json.loads(path.read_text(encoding="utf-8"))
            installed = data.get("installed") if isinstance(data.get("installed"), dict) else {}
            web = data.get("web") if isinstance(data.get("web"), dict) else {}
            source = installed or web or data
            return {str(k): str(v) for k, v in source.items() if isinstance(v, (str, int, float))}
        except Exception:
            continue
    return {}


def google_drive_client_id() -> str:
    config = google_drive_oauth_config()
    return (
        os.environ.get("GOOGLE_DRIVE_CLIENT_ID")
        or config.get("client_id")
        or get_setting("GOOGLE_DRIVE_CLIENT_ID")
        or ""
    ).strip()


def google_drive_client_secret() -> str:
    config = google_drive_oauth_config()
    return (
        os.environ.get("GOOGLE_DRIVE_CLIENT_SECRET")
        or config.get("client_secret")
        or get_setting("GOOGLE_DRIVE_CLIENT_SECRET")
        or ""
    ).strip()


def google_drive_refresh_token() -> str:
    return (os.environ.get("GOOGLE_DRIVE_REFRESH_TOKEN") or get_setting("GOOGLE_DRIVE_REFRESH_TOKEN") or "").strip()


def google_drive_folder_name() -> str:
    return (get_setting("GOOGLE_DRIVE_FOLDER_NAME") or "MediSmart Backups").strip() or "MediSmart Backups"


def google_drive_redirect_uri(request: Request | None = None) -> str:
    config = google_drive_oauth_config()
    configured = (
        os.environ.get("GOOGLE_DRIVE_REDIRECT_URI")
        or config.get("redirect_uri")
        or get_setting("GOOGLE_DRIVE_REDIRECT_URI")
        or ""
    ).strip()
    if configured:
        return configured
    base = str(request.base_url).rstrip("/") if request else "http://127.0.0.1:8000"
    return f"{base}/api/google-drive/oauth2/callback"


def google_drive_code_verifier() -> str:
    return (get_setting("GOOGLE_DRIVE_CODE_VERIFIER") or "").strip()


def google_drive_create_code_verifier() -> str:
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(64)).decode("ascii").rstrip("=")
    set_setting("GOOGLE_DRIVE_CODE_VERIFIER", verifier)
    return verifier


def google_drive_code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def _google_http_error(exc: HTTPError) -> str:
    try:
        raw = exc.read().decode("utf-8", errors="replace")
        data = json.loads(raw)
        error_value = data.get("error")
        error_message = error_value.get("message") if isinstance(error_value, dict) else error_value
        detail = data.get("error_description") or error_message
        if detail:
            return str(detail)
        return raw[:500]
    except Exception:
        return f"HTTP {exc.code}"


def _google_json_request(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
) -> dict[str, Any]:
    body = None
    request_headers = dict(headers or {})
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        request_headers.setdefault("Content-Type", "application/json; charset=utf-8")
    req = UrlRequest(url, data=body, method=method, headers=request_headers)
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except HTTPError as exc:
        raise GoogleDriveError(_google_http_error(exc)) from exc
    except URLError as exc:
        raise GoogleDriveError(str(exc.reason)) from exc
    if not raw:
        return {}
    try:
        return json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise GoogleDriveError("Reponse Google Drive illisible.") from exc


def _google_form_request(url: str, payload: dict[str, str], timeout: int = 30) -> dict[str, Any]:
    body = urlencode(payload).encode("utf-8")
    req = UrlRequest(
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except HTTPError as exc:
        raise GoogleDriveError(_google_http_error(exc)) from exc
    except URLError as exc:
        raise GoogleDriveError(str(exc.reason)) from exc
    try:
        return json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise GoogleDriveError("Reponse OAuth Google illisible.") from exc


def google_drive_exchange_code(code: str, redirect_uri: str) -> dict[str, Any]:
    client_id = google_drive_client_id()
    client_secret = google_drive_client_secret()
    code_verifier = google_drive_code_verifier()
    if not client_id:
        raise GoogleDriveError("Google Drive n'est pas active dans cette installation MediSmart.")
    if not code_verifier:
        raise GoogleDriveError("Session Google expiree. Relancez Connecter Gmail.")
    payload = {
        "code": code,
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
        "code_verifier": code_verifier,
    }
    if client_secret:
        payload["client_secret"] = client_secret
    return _google_form_request("https://oauth2.googleapis.com/token", payload)


def google_drive_refresh_access_token() -> str:
    client_id = google_drive_client_id()
    client_secret = google_drive_client_secret()
    refresh_token = google_drive_refresh_token()
    if not client_id:
        raise GoogleDriveError("Google Drive n'est pas active dans cette installation MediSmart.")
    if not refresh_token:
        raise GoogleDriveError("Connectez le compte Gmail Google Drive dans Configuration.")
    payload = {
        "client_id": client_id,
        "refresh_token": refresh_token,
        "grant_type": "refresh_token",
    }
    if client_secret:
        payload["client_secret"] = client_secret
    token_data = _google_form_request("https://oauth2.googleapis.com/token", payload)
    access_token = str(token_data.get("access_token") or "")
    if not access_token:
        raise GoogleDriveError("Google n'a pas renvoye de jeton d'acces.")
    return access_token


def google_drive_user_email(access_token: str) -> str:
    data = _google_json_request(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    return str(data.get("email") or "").strip()


def _drive_query_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("'", "\\'")


def google_drive_ensure_folder(access_token: str) -> dict[str, Any]:
    folder_id = (get_setting("GOOGLE_DRIVE_FOLDER_ID") or "").strip()
    folder_name = google_drive_folder_name()
    if folder_id:
        return {
            "id": folder_id,
            "name": folder_name,
            "webViewLink": get_setting("GOOGLE_DRIVE_FOLDER_WEB_LINK"),
        }

    query = (
        f"name = '{_drive_query_escape(folder_name)}' "
        f"and mimeType = '{GOOGLE_DRIVE_FOLDER_MIME}' and trashed = false"
    )
    search_url = "https://www.googleapis.com/drive/v3/files?" + urlencode({
        "q": query,
        "spaces": "drive",
        "pageSize": "1",
        "fields": "files(id,name,webViewLink)",
    })
    search = _google_json_request(search_url, headers={"Authorization": f"Bearer {access_token}"})
    files = search.get("files") or []
    folder = files[0] if files else None
    if not folder:
        folder = _google_json_request(
            "https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink",
            method="POST",
            payload={"name": folder_name, "mimeType": GOOGLE_DRIVE_FOLDER_MIME},
            headers={"Authorization": f"Bearer {access_token}"},
        )
    if not folder.get("id"):
        raise GoogleDriveError("Impossible de creer le dossier Google Drive.")
    set_setting("GOOGLE_DRIVE_FOLDER_ID", str(folder.get("id") or ""))
    set_setting("GOOGLE_DRIVE_FOLDER_WEB_LINK", str(folder.get("webViewLink") or ""))
    return folder


def google_drive_upload_file(path: Path) -> dict[str, Any]:
    access_token = google_drive_refresh_access_token()
    folder = google_drive_ensure_folder(access_token)
    media_type = mimetypes.guess_type(path.name)[0] or "application/x-sqlite3"
    metadata = {"name": path.name, "parents": [folder["id"]]}
    init_url = "https://www.googleapis.com/upload/drive/v3/files?" + urlencode({
        "uploadType": "resumable",
        "fields": "id,name,webViewLink,size",
    })
    init_req = UrlRequest(
        init_url,
        data=json.dumps(metadata).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=utf-8",
            "X-Upload-Content-Type": media_type,
            "X-Upload-Content-Length": str(path.stat().st_size),
        },
    )
    try:
        with urlopen(init_req, timeout=30) as resp:
            upload_url = resp.headers.get("Location")
    except HTTPError as exc:
        raise GoogleDriveError(_google_http_error(exc)) from exc
    except URLError as exc:
        raise GoogleDriveError(str(exc.reason)) from exc
    if not upload_url:
        raise GoogleDriveError("Google Drive n'a pas ouvert de session d'upload.")

    upload_req = UrlRequest(
        upload_url,
        data=path.read_bytes(),
        method="PUT",
        headers={
            "Content-Type": media_type,
            "Content-Length": str(path.stat().st_size),
        },
    )
    try:
        with urlopen(upload_req, timeout=180) as resp:
            raw = resp.read()
    except HTTPError as exc:
        raise GoogleDriveError(_google_http_error(exc)) from exc
    except URLError as exc:
        raise GoogleDriveError(str(exc.reason)) from exc
    try:
        uploaded = json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise GoogleDriveError("Upload Drive termine, mais reponse illisible.") from exc
    uploaded["folder_id"] = folder.get("id", "")
    uploaded["folder_name"] = folder.get("name", google_drive_folder_name())
    return uploaded


def google_drive_status_payload(request: Request | None = None) -> dict[str, Any]:
    client_id = google_drive_client_id()
    client_secret = google_drive_client_secret()
    client_ready = bool(client_id)
    connected_email = (get_setting("GOOGLE_DRIVE_CONNECTED_EMAIL") or "").strip()
    refresh_ready = bool(google_drive_refresh_token())
    folder_id = (get_setting("GOOGLE_DRIVE_FOLDER_ID") or "").strip()
    sync_dir, sync_status = resolve_google_drive_backup_dir()
    return {
        "credentials_configured": client_ready,
        "app_configured": client_ready,
        "client_id_configured": bool(client_id),
        "client_secret_configured": bool(client_secret),
        "connected": bool(refresh_ready and connected_email),
        "connected_email": connected_email,
        "expected_email": get_setting("GOOGLE_DRIVE_BACKUP_EMAIL"),
        "folder_id": folder_id,
        "folder_name": google_drive_folder_name(),
        "folder_web_link": get_setting("GOOGLE_DRIVE_FOLDER_WEB_LINK"),
        "direct_upload_ready": bool(client_ready and refresh_ready and folder_id),
        "local_sync_dir": sync_dir,
        "local_sync_status": sync_status,
        "redirect_uri": google_drive_redirect_uri(request),
    }


def create_sqlite_backup_snapshot(target_path: Path) -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(str(DB_PATH))
    target_path.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(str(DB_PATH), timeout=10.0)
    dest = sqlite3.connect(str(target_path))
    try:
        src.backup(dest, pages=1024, sleep=0.250)
    finally:
        dest.close()
        src.close()


def detect_google_drive_sync_dir() -> str:
    home = Path.home()
    candidates = [
        home / "Google Drive",
        home / "My Drive",
        home / "Mon Drive",
        home / "GoogleDrive",
        Path("G:/My Drive"),
    ]
    for candidate in candidates:
        try:
            if candidate.exists() and candidate.is_dir():
                return str(candidate)
        except Exception:
            continue
    return ""


def resolve_google_drive_backup_dir() -> tuple[str, str]:
    configured = (get_setting("GOOGLE_DRIVE_BACKUP_DIR") or "").strip()
    if configured:
        path = Path(configured)
        if path.exists() and path.is_dir():
            return str(path), "configured"
    detected = detect_google_drive_sync_dir()
    if detected:
        return detected, "auto_detected"
    return "", "not_configured"


@app.get("/api/google-drive/status")
def api_google_drive_status(request: Request) -> dict[str, Any]:
    return google_drive_status_payload(request)


@app.post("/api/google-drive/connect")
def api_google_drive_connect(payload: GoogleDriveConnectIn, request: Request) -> dict[str, Any]:
    email = (payload.email or "").strip()
    if email:
        set_setting("GOOGLE_DRIVE_BACKUP_EMAIL", email)
    status = google_drive_status_payload(request)
    if not status["credentials_configured"]:
        return {
            **status,
            "ok": False,
            "auth_url": "",
            "message": "Google Drive n'est pas active dans cette installation MediSmart.",
        }
    state = secrets.token_urlsafe(24)
    code_verifier = google_drive_create_code_verifier()
    set_setting("GOOGLE_DRIVE_OAUTH_STATE", state)
    params = {
        "client_id": google_drive_client_id(),
        "redirect_uri": google_drive_redirect_uri(request),
        "response_type": "code",
        "scope": GOOGLE_DRIVE_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
        "code_challenge": google_drive_code_challenge(code_verifier),
        "code_challenge_method": "S256",
    }
    if email:
        params["login_hint"] = email
    return {
        **status,
        "ok": True,
        "auth_url": "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params),
        "message": "Ouvrez l'autorisation Google pour connecter Drive.",
    }


@app.post("/api/google-drive/oauth-config")
async def api_google_drive_oauth_config(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    try:
        data = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Fichier OAuth Google invalide.") from exc

    source = data.get("installed") if isinstance(data.get("installed"), dict) else None
    if source is None:
        source = data.get("web") if isinstance(data.get("web"), dict) else None
    if source is None and isinstance(data, dict):
        source = data
    client_id = str((source or {}).get("client_id") or "").strip()
    if not client_id:
        raise HTTPException(status_code=400, detail="Le fichier OAuth ne contient pas de client_id.")

    DATA.mkdir(parents=True, exist_ok=True)
    target = DATA / "google_drive_oauth.json"
    target.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    audit("update", "app_settings", None, "Configuration OAuth Google Drive importee")
    return {"ok": True, "status": google_drive_status_payload(request)}


@app.post("/api/google-drive/disconnect")
def api_google_drive_disconnect() -> dict[str, Any]:
    set_setting("GOOGLE_DRIVE_REFRESH_TOKEN", "")
    set_setting("GOOGLE_DRIVE_CONNECTED_EMAIL", "")
    set_setting("GOOGLE_DRIVE_FOLDER_ID", "")
    set_setting("GOOGLE_DRIVE_FOLDER_WEB_LINK", "")
    set_setting("GOOGLE_DRIVE_OAUTH_STATE", "")
    set_setting("GOOGLE_DRIVE_CODE_VERIFIER", "")
    audit("update", "app_settings", None, "Google Drive deconnecte")
    return {"ok": True}


@app.get("/")
def api_root() -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>MediSmart</title>"
        "<style>body{font-family:Arial,sans-serif;margin:40px;color:#0f172a;line-height:1.5}"
        ".ok{display:inline-block;padding:8px 12px;border-radius:8px;background:#dcfce7;color:#166534;font-weight:700}"
        "a{color:#2563eb;font-weight:700}</style></head><body>"
        "<div class=\"ok\">MediSmart backend actif</div>"
        "<h2>Google Drive est optionnel</h2>"
        "<p>Cette adresse est le serveur API. Une session Google Drive invalide ne bloque pas l'application.</p>"
        "<p>Ouvrez l'interface MediSmart sur "
        "<a href=\"http://127.0.0.1:5174\">127.0.0.1:5174</a> ou "
        "<a href=\"http://127.0.0.1:5173\">127.0.0.1:5173</a>.</p>"
        "</body></html>"
    )


def google_drive_oauth_result_html(title: str, message: str, *, ok: bool = False) -> HTMLResponse:
    safe_title = html.escape(title)
    safe_message = html.escape(message)
    event_type = "medismart:google-drive-connected" if ok else "medismart:google-drive-error"
    event_message = json.dumps(message)
    tone_bg = "#dcfce7" if ok else "#fef3c7"
    tone_color = "#166534" if ok else "#92400e"
    return HTMLResponse(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Google Drive</title>"
        "<style>body{font-family:Arial,sans-serif;margin:40px;color:#0f172a;line-height:1.5}"
        f".badge{{display:inline-block;padding:8px 12px;border-radius:8px;background:{tone_bg};color:{tone_color};font-weight:700}}"
        "a{color:#2563eb;font-weight:700}</style></head><body>"
        f"<div class=\"badge\">{safe_title}</div>"
        f"<p>{safe_message}</p>"
        "<p>MediSmart reste accessible. Google Drive sert uniquement aux sauvegardes.</p>"
        "<p><a href=\"http://127.0.0.1:5174\">Retour a MediSmart</a></p>"
        "<script>"
        "try {"
        "  if (window.opener && !window.opener.closed) {"
        f"    window.opener.postMessage({{type:{json.dumps(event_type)}, message:{event_message}}}, '*');"
        "    setTimeout(function(){ window.close(); }, 1500);"
        "  }"
        "} catch (e) {}"
        "</script>"
        "</body></html>"
    )


@app.get("/api/google-drive/oauth2/callback")
def api_google_drive_oauth_callback(
    request: Request,
    code: str = "",
    state: str = "",
    error: str = "",
    error_description: str = "",
) -> HTMLResponse:
    if error:
        message = error_description or error
        set_setting("GOOGLE_DRIVE_OAUTH_STATE", "")
        set_setting("GOOGLE_DRIVE_CODE_VERIFIER", "")
        return google_drive_oauth_result_html("Google Drive non connecte", message)
    expected_state = (get_setting("GOOGLE_DRIVE_OAUTH_STATE") or "").strip()
    if not code or not state or state != expected_state:
        set_setting("GOOGLE_DRIVE_OAUTH_STATE", "")
        set_setting("GOOGLE_DRIVE_CODE_VERIFIER", "")
        return google_drive_oauth_result_html("Google Drive non connecte", "Session OAuth invalide.")
    try:
        token_data = google_drive_exchange_code(code, google_drive_redirect_uri(request))
        access_token = str(token_data.get("access_token") or "")
        refresh_token = str(token_data.get("refresh_token") or google_drive_refresh_token() or "")
        if not access_token or not refresh_token:
            raise GoogleDriveError("Autorisation incomplete. Reessayez avec consentement Google.")
        connected_email = google_drive_user_email(access_token)
        expected_email = (get_setting("GOOGLE_DRIVE_BACKUP_EMAIL") or "").strip().lower()
        if expected_email and connected_email and connected_email.lower() != expected_email:
            raise GoogleDriveError(f"Compte connecte: {connected_email}. Email attendu: {expected_email}.")
        set_setting("GOOGLE_DRIVE_FOLDER_ID", "")
        set_setting("GOOGLE_DRIVE_FOLDER_WEB_LINK", "")
        folder = google_drive_ensure_folder(access_token)
        set_setting("GOOGLE_DRIVE_REFRESH_TOKEN", refresh_token)
        set_setting("GOOGLE_DRIVE_CONNECTED_EMAIL", connected_email)
        set_setting("GOOGLE_DRIVE_OAUTH_STATE", "")
        set_setting("GOOGLE_DRIVE_CODE_VERIFIER", "")
        audit("update", "app_settings", None, f"Google Drive connecte: {connected_email}")
    except GoogleDriveError as exc:
        message = str(exc)
        set_setting("GOOGLE_DRIVE_OAUTH_STATE", "")
        set_setting("GOOGLE_DRIVE_CODE_VERIFIER", "")
        return google_drive_oauth_result_html("Google Drive non connecte", message)
    folder_name = html.escape(str(folder.get("name") or google_drive_folder_name()))
    email_text = html.escape(connected_email or "Compte Google")
    event_email = json.dumps(connected_email or "")
    event_folder = json.dumps(str(folder.get("name") or google_drive_folder_name()))
    return HTMLResponse(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Google Drive connecte</title>"
        "<style>body{font-family:Arial,sans-serif;margin:40px;color:#0f172a;line-height:1.5}"
        ".ok{display:inline-block;padding:8px 12px;border-radius:8px;background:#dcfce7;color:#166534;font-weight:700}</style>"
        "</head><body>"
        "<div class=\"ok\">Google Drive connecte</div>"
        f"<h2>{email_text}</h2>"
        f"<p>Dossier pret: {folder_name}</p>"
        "<p>Vous pouvez fermer cet onglet. MediSmart reprend la sauvegarde automatiquement.</p>"
        "<script>"
        "try {"
        "  if (window.opener && !window.opener.closed) {"
        f"    window.opener.postMessage({{type:'medismart:google-drive-connected', email:{event_email}, folder:{event_folder}}}, '*');"
        "    setTimeout(function(){ window.close(); }, 1200);"
        "  }"
        "} catch (e) {}"
        "</script>"
        "</body></html>"
    )


@app.post("/api/backups", status_code=201)
def create_backup() -> dict[str, Any]:
    BACKUPS.mkdir(parents=True, exist_ok=True)

    # Use template database for fresh installations
    if not DB_PATH.exists():
        template_db_candidates = [
            # Tauri bundles "../data/file" as "_up_/data/file" in resources
            ROOT / "_up_" / "data" / "cardiologie_template.sqlite3",
            ROOT / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "_up_" / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "data" / "cardiologie_template.sqlite3",
            Path(sys.executable).resolve().parent / "cardiologie_template.sqlite3",
        ]
        if getattr(sys, "_MEIPASS", None):
            template_db_candidates.append(Path(sys._MEIPASS) / "_up_" / "data" / "cardiologie_template.sqlite3")
            template_db_candidates.append(Path(sys._MEIPASS) / "data" / "cardiologie_template.sqlite3")
            template_db_candidates.append(Path(sys._MEIPASS) / "cardiologie_template.sqlite3")
    
        for template_db in template_db_candidates:
            if template_db.is_file():
                shutil.copy2(template_db, DB_PATH)
                print(f"Initialized database from template: {template_db}")
                break
    if not DB_PATH.exists():
        raise HTTPException(status_code=404, detail="Base de donnees introuvable.")

    backup_filename = f"cardio_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.sqlite3"
    downloads_dir = resolve_medismart_downloads_dir()
    try:
        backup_path = downloads_dir / backup_filename
        create_sqlite_backup_snapshot(backup_path)
    except Exception:
        # Fallback to the legacy in-app folder if the user Downloads directory
        # is unavailable (e.g. locked-down kiosk profile, missing permissions).
        backup_path = BACKUPS / backup_filename
        try:
            create_sqlite_backup_snapshot(backup_path)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Sauvegarde impossible: {exc}") from exc

    drive_upload: dict[str, Any] | None = None
    drive_error = ""
    if google_drive_refresh_token() and google_drive_client_id():
        try:
            drive_upload = google_drive_upload_file(backup_path)
        except GoogleDriveError as exc:
            drive_error = str(exc)

    drive_copy = ""
    drive_dir, drive_status = resolve_google_drive_backup_dir()
    if not drive_upload and drive_dir:
        target_dir = Path(drive_dir) / google_drive_folder_name()
        target_dir.mkdir(parents=True, exist_ok=True)
        target_path = target_dir / backup_path.name
        shutil.copy2(backup_path, target_path)
        drive_copy = str(target_path)
        drive_status = "copied_to_drive_sync_folder" if drive_status == "configured" else "copied_to_auto_detected_drive"
    elif drive_upload:
        drive_status = "uploaded_to_google_drive"
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO backups (file_path, size_bytes) VALUES (?, ?)",
            (str(backup_path), backup_path.stat().st_size),
        )
    audit("backup", "database", cur.lastrowid, str(backup_path))
    return {
        "id": cur.lastrowid,
        "file_path": str(backup_path),
        "google_drive_email": get_setting("GOOGLE_DRIVE_BACKUP_EMAIL"),
        "google_drive_dir": drive_dir,
        "google_drive_status": drive_status,
        "google_drive_copy": drive_copy,
        "google_drive_uploaded": bool(drive_upload),
        "google_drive_file_id": (drive_upload or {}).get("id", ""),
        "google_drive_file_name": (drive_upload or {}).get("name", ""),
        "google_drive_web_link": (drive_upload or {}).get("webViewLink", ""),
        "google_drive_error": drive_error,
        "message": (
            "Backup envoye dans Google Drive."
            if drive_upload
            else "Backup copie dans le dossier Google Drive synchronise."
            if drive_copy
            else f"Backup local cree. Google Drive impossible: {drive_error}"
            if drive_error
            else "Configurez GOOGLE_DRIVE_BACKUP_DIR ou utilisez un dossier Google Drive synchronise localement."
        ),
    }


@app.get("/api/audit")
def audit_entries(limit: int = 100) -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall())
    return {"rows": rows}


@app.get("/api/export/patients.csv")
def export_patients_csv() -> FileResponse:
    out = DATA / "patients_export.csv"
    with connect() as conn, out.open("w", newline="", encoding="utf-8") as handle:
        rows = rows_to_dicts(conn.execute("SELECT * FROM patients ORDER BY nom, prenom").fetchall())
        writer = csv.DictWriter(handle, fieldnames=rows[0].keys() if rows else ["id", "nom", "prenom"])
        writer.writeheader()
        writer.writerows(rows)
    return FileResponse(out, media_type="text/csv", filename="patients_export.csv")


class SettingIn(BaseModel):
    key: str
    value: str


@app.get("/api/settings")
def api_get_settings() -> dict[str, Any]:
    settings = get_all_settings()
    return {"settings": settings}


@app.put("/api/settings")
def api_update_setting(payload: SettingIn) -> dict[str, Any]:
    set_setting(payload.key, payload.value)
    if payload.key.upper().startswith("AI_"):
        enforce_locked_ai_settings()
    if payload.key in SECRET_SETTING_KEYS:
        state = "configuree" if payload.value else "supprimee"
        audit("update", "app_settings", None, f"{payload.key} {state}")
    else:
        audit("update", "app_settings", None, f"{payload.key} = {payload.value}")
    return {"ok": True}


@app.get("/api/upload-mode")
def api_upload_mode() -> dict[str, Any]:
    """Return current upload mode status for the frontend."""
    mode = get_setting("UPLOAD_MODE")
    if mode == "remote" and tunnel_manager.find_binary():
        current = tunnel_manager.get_status()
        if current.get("status") not in {"running", "starting"}:
            tunnel_manager.start()
    tunnel = tunnel_manager.get_status()
    # If tunnel is live but setting wasn't persisted, treat as remote
    if (tunnel.get("url") or "").startswith("https://") and tunnel.get("status") == "running":
        mode = "remote"
    lan_ip = get_lan_ip()
    local_url = f"http://{lan_ip}:8000"
    public_pc_url = get_setting("PUBLIC_PC_UPLOAD_URL").strip().rstrip("/") or (tunnel.get("url") or "")
    vercel_url = get_setting("VERCEL_UPLOAD_URL").strip().rstrip("/") or DEFAULT_SETTINGS["VERCEL_UPLOAD_URL"]
    active_url = get_upload_base_url()
    remote_url = get_remote_upload_base_url()
    upload_ready = bool(active_url)
    return {
        "mode": mode,
        "lan_ip": lan_ip,
        "local_url": local_url,
        "remote_url": remote_url,
        "tunnel": tunnel,
        "active_url": active_url,
        "public_pc_upload_url": public_pc_url,
        "vercel_upload_url": vercel_url,
        "upload_ready": upload_ready,
        "status_label": "Internet upload ready" if mode == "remote" and remote_url else "Local upload ready",
        "setup_message": "" if upload_ready else "URL upload indisponible.",
        "cloudflared_available": tunnel["binary_found"],
    }


@app.post("/api/upload-mode/test")
def api_upload_mode_test() -> dict[str, Any]:
    base_url = get_upload_base_url()
    if not base_url:
        return {"ok": False, "message": "URL upload non disponible."}
    try:
        with urlopen(f"{base_url}/api/health", timeout=8) as response:
            return {"ok": response.status == 200, "status": response.status, "url": base_url}
    except Exception as exc:
        return {"ok": False, "url": base_url, "message": str(exc)}


@app.get("/api/qr/debug")
def api_qr_debug() -> dict[str, Any]:
    active_url = get_upload_base_url()
    routes = {route.path for route in app.routes}
    return {
        "lan_ip": get_lan_ip(),
        "active_url": active_url,
        "upload_mode": get_setting("UPLOAD_MODE") or "local",
        "remote_url": get_remote_upload_base_url(),
        "mobile_route_ok": "/m/{patient_id}" in routes,
        "upload_route_ok": "/api/patients/{patient_id}/documents/upload-mobile" in routes,
        "qr_format": f"{active_url}/m/{{patient_id}}?token=...",
    }


@app.post("/api/tunnel/start")
def api_tunnel_start() -> dict[str, Any]:
    result = tunnel_manager.start()
    if result.get("ok"):
        audit("start", "tunnel", None, "Demarrage tunnel Cloudflare")
    return result


@app.post("/api/tunnel/stop")
def api_tunnel_stop() -> dict[str, Any]:
    result = tunnel_manager.stop()
    audit("stop", "tunnel", None, "Arret tunnel Cloudflare")
    return result


@app.get("/api/tunnel/status")
def api_tunnel_status() -> dict[str, Any]:
    return tunnel_manager.get_status()


@app.get("/api/patients/{patient_id}/documents")
def list_patient_documents(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        rows = patient_documents_with_latest_ai(conn, patient_id)
    return {"rows": rows}


@app.on_event("startup")
def on_startup() -> None:
    """Auto-start tunnel if user previously enabled remote mode."""
    try:
        mode = get_setting("UPLOAD_MODE")
        if mode == "remote" and tunnel_manager.find_binary():
            tunnel_manager.start()
    except Exception:
        pass  # DB not ready yet or no setting â€” ignore


# =====================================================================
# MEDICINE DATABASE - Smart Search
# =====================================================================


class MedicineSearchResult(BaseModel):
    id: int
    brand_name: str
    dci: str | None = ""
    dosage_strength: str | None = ""
    form: str | None = ""
    route: str | None = ""
    source: str | None = "local"


@app.get("/api/medicines/search")
def search_medicines(q: str = "", limit: int = 100) -> dict[str, Any]:
    """Smart medicine autocomplete: search by brand, DCI, substance, CIS/CIP, indications.
    Uses FTS5 for sub-100ms results on 20k+ rows, falls back to LIKE if FTS5 unavailable."""
    term = q.strip()
    if len(term) < 2:
        return {"rows": []}

    with connect() as conn:
        # Try FTS5 first â€” instant ranked full-text search
        try:
            fts_rows = rows_to_dicts(conn.execute(
                """SELECT m.id, m.brand_name, m.dci, m.active_substance,
                          m.dosage_strength, m.form, m.route, m.source,
                          m.cis_code, m.cip_code, m.indications, m.laboratory,
                          m.default_posology, m.default_quantity
                   FROM medicines_fts f
                   JOIN medicines_db m ON m.id = f.rowid
                   WHERE medicines_fts MATCH ?
                   ORDER BY rank
                   LIMIT ?""",  # limit capped at 500
                (term + "*", min(limit, 500)),
            ).fetchall())
            if fts_rows:
                return {"rows": fts_rows, "engine": "fts5"}
        except Exception:
            pass  # FTS5 not available or not populated â€” fall through

        # Fallback: LIKE search with ranking
        like = f"%{term}%"
        rows = rows_to_dicts(conn.execute(
            """SELECT id, brand_name, dci, active_substance, dosage_strength, form, route, source,
                      cis_code, cip_code, indications, laboratory,
                      default_posology, default_quantity
               FROM medicines_db
               WHERE brand_name LIKE ? OR dci LIKE ? OR active_substance LIKE ?
                  OR cis_code LIKE ? OR cip_code LIKE ? OR indications LIKE ?
               ORDER BY
                 CASE WHEN brand_name LIKE ? THEN 0
                      WHEN dci LIKE ? THEN 1
                      ELSE 2 END,
                 brand_name
               LIMIT ?"""  ,
            (like, like, like, like, like, like, term + "%", term + "%", min(limit, 500)),
        ).fetchall())
    return {"rows": rows, "engine": "like"}


@app.get("/api/gestion-db/medicines")
def gestion_db_medicines_list(q: str = "", limit: int = 500) -> dict[str, Any]:
    """Parse GestionMedicale SQL backup â†’ personal medicine list with usage counts."""
    import re as _re

    import glob as _glob
    _sql_candidates = sorted(
        _glob.glob(str(Path(__file__).parent.parent / "GestionMedicaleDBbackup*.sql")), reverse=True
    )
    sql_path = Path(_sql_candidates[0]) if _sql_candidates else Path("")
    if not sql_path.exists():
        return {"rows": [], "total": 0, "error": "Fichier SQL introuvable"}

    try:
        content = sql_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        try:
            content = sql_path.read_text(encoding="latin-1", errors="replace")
        except Exception:
            return {"rows": [], "total": 0, "error": "Impossible de lire le fichier"}

    def _parse_rows(text: str, table: str) -> list:
        m = _re.search(rf"INSERT INTO `{_re.escape(table)}` VALUES\s*([\s\S]+?);", text)
        if not m:
            return []
        src = m.group(1).strip()
        rows: list = []
        row: list = []
        col: list = []
        in_str = False
        i = 0
        n = len(src)
        while i < n:
            c = src[i]
            if in_str:
                if c == '\\' and i + 1 < n:
                    nc = src[i + 1]
                    col.append("'" if nc == "'" else '\\' if nc == '\\' else '\n' if nc == 'n' else nc)
                    i += 2
                    continue
                if c == "'":
                    in_str = False
                    i += 1
                    continue
                col.append(c)
            else:
                if c == "'":
                    in_str = True
                    i += 1
                    continue
                if c == ',':
                    v = ''.join(col)
                    row.append(None if v == 'NULL' else v)
                    col = []
                    i += 1
                    continue
                if c == ')':
                    v = ''.join(col)
                    row.append(None if v == 'NULL' else v)
                    if row:
                        rows.append(row)
                    row = []
                    col = []
                    i += 1
                    continue
                if c not in ('(', ' ', '\n', '\r', '\t'):
                    col.append(c)
            i += 1
        return rows

    # Count usage from ordonnancemedicine (col index 3 = MedicineID)
    usage: dict[int, int] = {}
    for row in _parse_rows(content, "ordonnancemedicine"):
        if len(row) >= 4 and row[3] is not None:
            try:
                mid = int(str(row[3]).strip())
                usage[mid] = usage.get(mid, 0) + 1
            except Exception:
                pass

    # medicine columns: 0=ID 1=Name 2=Posologie 3=Qsp 4=Favorite 5=QuantiteMedecine
    #                   6=NombreMedecine 7=DCI 8=Laboratory 9=Description
    #                   10=DefaultQuantity 11=DefaultMedicineNbre 12=Speciality 13=Therapeutic
    medicines: list[dict[str, Any]] = []
    ql = q.strip().lower()
    for row in _parse_rows(content, "medicine"):
        if len(row) < 2 or not row[1]:
            continue
        try:
            med_id = int(str(row[0]).strip())
        except Exception:
            med_id = 0
        name = (row[1] or "").strip()
        if not name:
            continue
        posologie = (row[2] or "").strip()
        dci = (row[7] or "").strip() if len(row) > 7 else ""
        laboratory = (row[8] or "").strip() if len(row) > 8 else ""
        specialty = (row[12] or "").strip() if len(row) > 12 else ""
        try:
            favorite = bool(int(str(row[4] or "0").strip()))
        except Exception:
            favorite = False
        if ql and ql not in name.lower() and ql not in dci.lower():
            continue
        medicines.append({
            "id": med_id,
            "name": name,
            "posologie": posologie,
            "dci": dci,
            "laboratory": laboratory,
            "specialty": specialty,
            "favorite": favorite,
            "use_count": usage.get(med_id, 0),
        })

    medicines.sort(key=lambda m: (-m["use_count"], m["name"]))
    total = len(medicines)
    return {
        "rows": medicines[:limit],
        "total": total,
        "max_usage": max((m["use_count"] for m in medicines), default=0),
    }


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
# DIRECT MYSQL DUMP â†’ SQLITE IMPORT (GestionMedicale)
# Parses `INSERT INTO patient VALUES (...)` rows from a .sql backup file and
# inserts patients straight into MediSmart. No SQLite-conversion middleman.
# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
def _parse_mysql_inserts(text: str, table: str) -> list:
    """Robust MySQL dump parser â†’ list of value-tuples for given table.
    Handles multi-line INSERTs, escaped quotes, and NULLs."""
    import re as _re
    rows: list = []
    # Find every `INSERT INTO `table` VALUES ...;` block (mysqldump may emit several)
    for m in _re.finditer(
        rf"INSERT INTO `{_re.escape(table)}`\s*(?:\([^)]*\)\s*)?VALUES\s*([\s\S]+?);(?=\s*(?:INSERT|/\*|--|\Z))",
        text,
    ):
        src = m.group(1)
        i, n = 0, len(src)
        row: list = []
        col: list = []
        in_str = False
        depth = 0  # paren depth
        while i < n:
            c = src[i]
            if in_str:
                if c == "\\" and i + 1 < n:
                    nc = src[i + 1]
                    col.append({"n": "\n", "t": "\t", "r": "\r", "0": "\0",
                                "'": "'", '"': '"', "\\": "\\"}.get(nc, nc))
                    i += 2
                    continue
                if c == "'":
                    # Check for doubled '' inside string â†’ literal quote
                    if i + 1 < n and src[i + 1] == "'":
                        col.append("'")
                        i += 2
                        continue
                    in_str = False
                    i += 1
                    continue
                col.append(c)
                i += 1
                continue
            # not in string
            if c == "'":
                in_str = True
                i += 1
                continue
            if c == "(":
                if depth == 0:
                    row, col = [], []
                else:
                    col.append(c)
                depth += 1
                i += 1
                continue
            if c == ")":
                depth -= 1
                if depth == 0:
                    v = "".join(col).strip()
                    row.append(None if v == "NULL" else v)
                    rows.append(row)
                    row, col = [], []
                else:
                    col.append(c)
                i += 1
                continue
            if c == "," and depth == 1:
                v = "".join(col).strip()
                row.append(None if v == "NULL" else v)
                col = []
                i += 1
                continue
            if depth >= 1 and c not in (" ", "\n", "\r", "\t"):
                col.append(c)
            i += 1
    return rows


@app.post("/api/import/gestion-medicale-sql")
async def import_gestion_medicale_sql(
    file: UploadFile = File(...),
    dry_run: int = Form(0),
) -> dict[str, Any]:
    """One-click import: parse a GestionMedicale MySQL .sql dump and insert patients
    + medicines directly. Idempotent via `legacy_patient_id` UNIQUE constraint.

    Returns: { patients_imported, patients_skipped, medicines_imported, total_parsed, errors }
    """
    import secrets as _secrets

    # Read upload (binary, since file may have mixed encodings)
    raw = await file.read()
    try:
        text = raw.decode("utf-8", errors="replace")
    except Exception:
        text = raw.decode("latin-1", errors="replace")

    # Patient column indices in GestionMedicale schema
    P = {
        "id": 0, "wilaya_name": 5, "commune_name": 9, "village": 10,
        "first_name": 11, "last_name": 12, "sexe": 13, "birthday": 14,
        "age": 15, "phone": 16, "mobile1": 18, "mobile2": 19, "email": 20,
        "situation": 21, "profession": 30, "unique_code": 32,
        "atcd": 41, "blood": 45, "oriented_by": 51,
    }

    def _val(row: list, idx: int) -> str:
        return ("" if idx >= len(row) or row[idx] is None else str(row[idx])).strip()

    def _norm_sex(v: str) -> str:
        s = v.lower()
        if not s:
            return ""
        if s.startswith("m") or s == "1" or "homme" in s or "masc" in s:
            return "Masculin"
        if s.startswith("f") or s == "2" or "femme" in s or "fem" in s:
            return "FÃ©minin"
        return v

    def _norm_date(v: str) -> str:
        if not v or v.startswith("0000"):
            return ""
        return v.split(" ")[0][:10]

    def _build_address(row: list) -> str:
        parts = [_val(row, P["village"]), _val(row, P["commune_name"]), _val(row, P["wilaya_name"])]
        return ", ".join(p for p in parts if p)

    patient_rows = _parse_mysql_inserts(text, "patient")
    total = len(patient_rows)

    if dry_run:
        return {"total_parsed": total, "patients_imported": 0, "patients_skipped": 0,
                "medicines_imported": 0, "dry_run": True, "errors": []}

    imported = skipped = 0
    errors: list = []

    with connect() as conn:
        for row in patient_rows:
            try:
                legacy_id_str = _val(row, P["id"])
                if not legacy_id_str.isdigit():
                    skipped += 1
                    continue
                legacy_id = int(legacy_id_str)

                # Skip if already imported
                if conn.execute(
                    "SELECT 1 FROM patients WHERE legacy_patient_id = ? LIMIT 1",
                    (legacy_id,),
                ).fetchone():
                    skipped += 1
                    continue

                nom = _val(row, P["last_name"]) or "INCONNU"
                prenom = _val(row, P["first_name"]) or "INCONNU"
                phone = _val(row, P["phone"]) or _val(row, P["mobile1"]) or _val(row, P["mobile2"])
                age_str = _val(row, P["age"])
                age_int = int(age_str) if age_str.isdigit() else None
                code = _val(row, P["unique_code"]) or f"GM{legacy_id}"

                # Code must be unique â†’ suffix if collision
                if conn.execute("SELECT 1 FROM patients WHERE code = ? LIMIT 1", (code,)).fetchone():
                    code = f"{code}-{legacy_id}"

                conn.execute(
                    """INSERT INTO patients
                    (code, nom, prenom, date_naissance, age, sexe, groupe_sanguin,
                     situation_familiale, adresse, telephone, profession, oriente_par,
                     maladies, qr_token, legacy_patient_id)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (
                        code, nom, prenom,
                        _norm_date(_val(row, P["birthday"])),
                        age_int,
                        _norm_sex(_val(row, P["sexe"])),
                        _val(row, P["blood"]),
                        _val(row, P["situation"]),
                        _build_address(row),
                        phone,
                        _val(row, P["profession"]),
                        _val(row, P["oriented_by"]),
                        _val(row, P["atcd"]),
                        _secrets.token_hex(16),
                        legacy_id,
                    ),
                )
                imported += 1
            except Exception as e:
                errors.append({"legacy_id": _val(row, P["id"]), "error": str(e)[:200]})
                if len(errors) > 100:
                    break
        conn.commit()
        # Rebuild FTS so new patients are searchable
        try:
            rebuild_patients_fts(conn)
        except Exception:
            pass

    # Medicines: GestionMedicale columns â†’
    # (id, name, dosage, conditionnement, isActive, _, _, dci, lab, _, qty, posology, _, _)
    # We capture brand, dosage, form, dci, laboratory, default_posology, default_quantity.
    # UPSERT logic: if (brand+dosage) exists, enrich its empty fields; otherwise insert.
    medicines_imported = medicines_updated = 0
    try:
        med_rows = _parse_mysql_inserts(text, "medicine")
        with connect() as conn:
            for row in med_rows:
                try:
                    name = (_val(row, 1) or "").strip()
                    if not name:
                        continue
                    dosage = _val(row, 2)
                    cond = _val(row, 3)            # "B/30", "comprime"â€¦
                    dci = _val(row, 7)
                    lab = _val(row, 8)
                    qty = _val(row, 10)
                    poso = _val(row, 11)

                    existing = conn.execute(
                        "SELECT id, dosage_strength, dci, laboratory, default_posology, default_quantity "
                        "FROM medicines_db WHERE lower(brand_name) = lower(?) "
                        "AND (dosage_strength IS NULL OR dosage_strength = '' OR lower(dosage_strength) = lower(?)) "
                        "LIMIT 1",
                        (name, dosage),
                    ).fetchone()

                    if existing:
                        # Enrich any empty columns without overwriting non-empty data
                        eid = existing["id"]
                        updates: list = []
                        params: list = []
                        for col, new_val in (
                            ("dosage_strength", dosage),
                            ("dci", dci),
                            ("laboratory", lab),
                            ("default_posology", poso),
                            ("default_quantity", qty),
                            ("form", cond),
                        ):
                            if new_val and not (existing[col] if col in existing.keys() else None):
                                updates.append(f"{col} = ?")
                                params.append(new_val)
                        if updates:
                            params.append(eid)
                            conn.execute(
                                f"UPDATE medicines_db SET {', '.join(updates)}, last_updated = CURRENT_TIMESTAMP WHERE id = ?",
                                params,
                            )
                            medicines_updated += 1
                        continue

                    conn.execute(
                        """INSERT INTO medicines_db
                           (brand_name, dci, dosage_strength, form, laboratory,
                            default_posology, default_quantity, source)
                           VALUES (?,?,?,?,?,?,?,?)""",
                        (name, dci, dosage, cond, lab, poso, qty, "gestion_medicale"),
                    )
                    medicines_imported += 1
                except Exception:
                    continue
            conn.commit()
    except Exception as e:
        errors.append({"phase": "medicines", "error": str(e)[:200]})

    return {
        "total_parsed": total,
        "patients_imported": imported,
        "patients_skipped": skipped,
        "medicines_imported": medicines_imported,
        "medicines_updated": medicines_updated,
        "errors": errors[:20],
        "filename": file.filename,
    }


_gestion_full_import_state: dict[str, Any] = {
    "status": "idle",
    "started_at": "",
    "finished_at": "",
    "result": None,
    "error": "",
}
_gestion_full_import_lock = threading.Lock()


def _set_gestion_full_import_state(**updates: Any) -> None:
    with _gestion_full_import_lock:
        _gestion_full_import_state.update(updates)


@app.get("/api/import/gestion-medicale-full/status")
def gestion_medicale_full_status() -> dict[str, Any]:
    with _gestion_full_import_lock:
        return dict(_gestion_full_import_state)


@app.post("/api/import/gestion-medicale-full")
def start_gestion_medicale_full_import() -> dict[str, Any]:
    with _gestion_full_import_lock:
        if _gestion_full_import_state.get("status") == "running":
            return dict(_gestion_full_import_state)
        _gestion_full_import_state.update({
            "status": "running",
            "phase": "PrÃ©paration de l'importâ€¦",
            "started_at": now_iso(),
            "finished_at": "",
            "result": None,
            "error": "",
        })

    def _worker() -> None:
        try:
            result = _run_gestion_medicale_full_import()
            _set_gestion_full_import_state(status="done", phase="Import terminÃ©.", finished_at=now_iso(), result=result, error="")
        except Exception as exc:
            _set_gestion_full_import_state(status="error", phase="Erreur d'import.", finished_at=now_iso(), error=str(exc), result=None)

    threading.Thread(target=_worker, daemon=True).start()
    with _gestion_full_import_lock:
        return dict(_gestion_full_import_state)


def _run_gestion_medicale_full_import() -> dict[str, Any]:
    """Full one-click import from the GestionMedicale SQL backup on disk.
    Reads the latest GestionMedicaleDBbackup*.sql in the project root.
    Imports: patients, consultationsâ†’visits (with fees/vitals), appointments,
             medicines, antÃ©cÃ©dentsâ†’patient fields, exam results, ordonnances,
             courriers. Fully idempotent via legacy IDs.
    """
    import glob as _glob
    import warnings

    warnings.warn(
        "_run_gestion_medicale_full_import is deprecated. Use POST /api/import/legacy-sql/start.",
        DeprecationWarning,
        stacklevel=2,
    )
    from backend.legacy_sql_import import run_default_plan_import

    _candidates = sorted(
        _glob.glob(str(Path(__file__).parent.parent / "GestionMedicaleDBbackup*.sql")),
        reverse=True,
    )
    if not _candidates:
        raise HTTPException(404, "Aucun fichier GestionMedicaleDBbackup*.sql trouvÃƒÂ©.")
    return run_default_plan_import(Path(_candidates[0]))

    import secrets as _secrets
    import glob as _glob

    # â”€â”€ 1. Locate the SQL file â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    _candidates = sorted(
        _glob.glob(str(Path(__file__).parent.parent / "GestionMedicaleDBbackup*.sql")),
        reverse=True,
    )
    if not _candidates:
        raise HTTPException(404, "Aucun fichier GestionMedicaleDBbackup*.sql trouvÃ©.")
    sql_path = _candidates[0]
    try:
        _set_gestion_full_import_state(phase="Lecture du fichier SQLâ€¦")
        raw = Path(sql_path).read_bytes()
        text = raw.decode("utf-8", errors="replace")
    except Exception as e:
        raise HTTPException(500, f"Lecture du fichier impossible: {e}")

    # â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    def _v(row: list, idx: int) -> str:
        return ("" if idx >= len(row) or row[idx] is None else str(row[idx])).strip()

    def _f(row: list, idx: int) -> float:
        try: return float(_v(row, idx).replace(",", ".") or 0)
        except: return 0.0

    def _norm_sex(v: str) -> str:
        s = v.lower()
        if s.startswith("m") or s == "1" or "homme" in s or "masc" in s: return "Masculin"
        if s.startswith("f") or s == "2" or "femme" in s or "fem" in s:  return "FÃ©minin"
        return v

    def _norm_date(v: str) -> str:
        if not v or v.startswith("0000"): return ""
        return v.split(" ")[0][:10]

    def _build_addr(row: list, P: dict) -> str:
        return ", ".join(p for p in [_v(row, P["village"]), _v(row, P["commune_name"]), _v(row, P["wilaya_name"])] if p)

    # â”€â”€ 2. Parse all tables â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    P = {  # patient column indices
        "id": 0, "wilaya_name": 5, "commune_name": 9, "village": 10,
        "first_name": 11, "last_name": 12, "sexe": 13, "birthday": 14,
        "age": 15, "phone": 16, "mobile1": 18, "mobile2": 19,
        "situation": 21, "profession": 30, "unique_code": 32,
        "atcd": 41, "blood": 45, "oriented_by": 51,
    }
    _set_gestion_full_import_state(phase="Analyse des patientsâ€¦")
    patient_rows   = _parse_mysql_inserts(text, "patient")
    _set_gestion_full_import_state(phase="Analyse des consultationsâ€¦")
    consult_rows   = _parse_mysql_inserts(text, "consultation")
    _set_gestion_full_import_state(phase="Analyse des rendez-vousâ€¦")
    appt_rows      = _parse_mysql_inserts(text, "appointments")
    _set_gestion_full_import_state(phase="Analyse des mÃ©dicamentsâ€¦")
    medicine_rows  = _parse_mysql_inserts(text, "medicine")
    _set_gestion_full_import_state(phase="Analyse des antÃ©cÃ©dentsâ€¦")
    antecedent_rows= _parse_mysql_inserts(text, "antecedent")
    _set_gestion_full_import_state(phase="Analyse des examensâ€¦")
    exam_rows      = _parse_mysql_inserts(text, "examenpatientstore")
    _set_gestion_full_import_state(phase="Analyse des ordonnancesâ€¦")
    ordonnance_rows= _parse_mysql_inserts(text, "ordonnance")
    ordmed_rows    = _parse_mysql_inserts(text, "ordonnancemedicine")
    _set_gestion_full_import_state(phase="Analyse des courriersâ€¦")
    courrier_rows  = _parse_mysql_inserts(text, "courrier")

    report = {
        "sql_file": Path(sql_path).name,
        "patients":      {"imported": 0, "skipped": 0, "errors": []},
        "visits":        {"imported": 0, "skipped": 0, "errors": []},
        "appointments":  {"imported": 0, "skipped": 0},
        "medicines":     {"imported": 0, "updated": 0},
        "antecedents":   {"updated": 0},
        "exams":         {"attached": 0},
        "ordonnances":   {"attached": 0},
        "courriers":     {"imported": 0},
    }

    with connect() as conn:

        _set_gestion_full_import_state(phase="Import des patientsâ€¦")
        # â”€â”€ 3. PATIENTS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        legacy_to_ms: dict[int, int] = {}  # legacy_patient_id â†’ patients.id
        for row in patient_rows:
            try:
                leg_id_str = _v(row, P["id"])
                if not leg_id_str.isdigit():
                    report["patients"]["skipped"] += 1; continue
                leg_id = int(leg_id_str)
                existing = conn.execute(
                    "SELECT id FROM patients WHERE legacy_patient_id=? LIMIT 1", (leg_id,)
                ).fetchone()
                if existing:
                    legacy_to_ms[leg_id] = existing[0]
                    report["patients"]["skipped"] += 1; continue
                nom    = _v(row, P["last_name"])  or "INCONNU"
                prenom = _v(row, P["first_name"]) or "INCONNU"
                phone  = _v(row, P["phone"]) or _v(row, P["mobile1"]) or _v(row, P["mobile2"])
                age_s  = _v(row, P["age"])
                age_i  = int(age_s) if age_s.isdigit() else None
                code   = _v(row, P["unique_code"]) or f"GM{leg_id}"
                if conn.execute("SELECT 1 FROM patients WHERE code=? LIMIT 1", (code,)).fetchone():
                    code = f"{code}-{leg_id}"
                cur = conn.execute(
                    """INSERT INTO patients
                       (code,nom,prenom,date_naissance,age,sexe,groupe_sanguin,
                        situation_familiale,adresse,telephone,profession,oriente_par,
                        maladies,qr_token,legacy_patient_id)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (code, nom, prenom, _norm_date(_v(row, P["birthday"])), age_i,
                     _norm_sex(_v(row, P["sexe"])), _v(row, P["blood"]),
                     _v(row, P["situation"]), _build_addr(row, P), phone,
                     _v(row, P["profession"]), _v(row, P["oriented_by"]),
                     _v(row, P["atcd"]), _secrets.token_hex(16), leg_id),
                )
                ms_id = cur.lastrowid
                legacy_to_ms[leg_id] = ms_id
                report["patients"]["imported"] += 1
            except Exception as e:
                report["patients"]["errors"].append(str(e)[:120])

        # Rebuild FTS so new patients appear in search
        try: rebuild_patients_fts(conn)
        except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Import des antÃ©cÃ©dentsâ€¦")
        # â”€â”€ 4. ANTECEDENTS â†’ enrich patients.maladies â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        for row in antecedent_rows:
            try:
                leg_pid = _v(row, 5)
                if not leg_pid.isdigit(): continue
                ms_id = legacy_to_ms.get(int(leg_pid))
                if not ms_id:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (int(leg_pid),)).fetchone()
                    ms_id = r[0] if r else None
                if not ms_id: continue
                parts = [_v(row, 1), _v(row, 2), _v(row, 3), _v(row, 7)]
                text_atcd = " | ".join(p for p in parts if p)
                if not text_atcd: continue
                existing = conn.execute("SELECT maladies FROM patients WHERE id=?", (ms_id,)).fetchone()
                if existing and not (existing[0] or "").strip():
                    conn.execute("UPDATE patients SET maladies=?, updated_at=? WHERE id=?",
                                 (text_atcd, now_iso(), ms_id))
                    report["antecedents"]["updated"] += 1
            except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Import des consultationsâ€¦")
        # â”€â”€ 5. CONSULTATIONS â†’ visits â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        # consultation columns: 0=id, 1=patient_id, 2=motif_label, 3=fee_total,
        # 4=fee_paid, 5=date, 6=diagnostics, 9=chief_complaint, 10=poids,
        # 11=taille, 13=examens, 14=traitements, 18=tension_sys, 19=tension_dia,
        # 20=glycemie_or_fc
        for row in consult_rows:
            try:
                leg_cid_s = _v(row, 0)
                if not leg_cid_s.isdigit(): continue
                leg_cid = int(leg_cid_s)
                if conn.execute("SELECT 1 FROM visits WHERE legacy_consultation_id=? LIMIT 1", (leg_cid,)).fetchone():
                    report["visits"]["skipped"] += 1; continue
                leg_pid_s = _v(row, 1)
                if not leg_pid_s.isdigit(): continue
                leg_pid = int(leg_pid_s)
                ms_pid = legacy_to_ms.get(leg_pid)
                if not ms_pid:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (leg_pid,)).fetchone()
                    ms_pid = r[0] if r else None
                if not ms_pid:
                    report["visits"]["skipped"] += 1; continue
                date_v  = _norm_date(_v(row, 5)) or now_iso()[:10]
                fee     = _f(row, 3)
                fee_paid= _f(row, 4)
                motif   = _v(row, 9) or _v(row, 2) or ""
                diag    = _v(row, 6)
                examens = _v(row, 13)
                traitem = _v(row, 14)
                poids   = _f(row, 10) or None
                taille  = _f(row, 11) or None
                ta_s    = _v(row, 18)
                ta_d    = _v(row, 19)
                tension = f"{ta_s}/{ta_d}" if ta_s and ta_d else (ta_s or "")
                glyc    = _v(row, 20)
                ps = "paid" if fee > 0 and fee_paid >= fee else ("partial" if fee_paid > 0 else "pending")
                conn.execute(
                    """INSERT INTO visits
                       (patient_id,date_visite,motif,diagnostics,traitements,examens,
                        tension,frequence_cardiaque,glycemie,poids,tour_de_taille,taille,visit_fee,fee_paid,payment_status,
                        legacy_consultation_id,created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (ms_pid, date_v, motif, diag, traitem, examens,
                     tension, glyc, glyc, poids, None, taille, fee, fee_paid, ps,
                     leg_cid, now_iso()),
                )
                report["visits"]["imported"] += 1
            except Exception as e:
                report["visits"]["errors"].append(str(e)[:120])
        conn.commit()

        _set_gestion_full_import_state(phase="Import des rendez-vousâ€¦")
        # â”€â”€ 6. APPOINTMENTS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        # appointments columns: 0=id,1=date_debut,2=date_fin,3=patient_id(legacy),
        # 4=type,5=int,6=lieu,7=titre,8=notes,9=something
        for row in appt_rows:
            try:
                leg_pid_s = _v(row, 3)
                if not leg_pid_s.isdigit() or leg_pid_s == "0": continue
                leg_pid = int(leg_pid_s)
                ms_pid = legacy_to_ms.get(leg_pid)
                if not ms_pid:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (leg_pid,)).fetchone()
                    ms_pid = r[0] if r else None
                if not ms_pid: continue
                scheduled = _norm_date(_v(row, 1)) or now_iso()[:10]
                title = _v(row, 7) or _v(row, 4) or "Rendez-vous"
                notes = _v(row, 8)
                if conn.execute(
                    "SELECT 1 FROM appointments WHERE patient_id=? AND scheduled_at=? LIMIT 1",
                    (ms_pid, scheduled)
                ).fetchone(): continue
                conn.execute(
                    "INSERT INTO appointments (patient_id,scheduled_at,title,status,notes,created_at) VALUES (?,?,?,?,?,?)",
                    (ms_pid, scheduled, title, "done", notes, now_iso()),
                )
                report["appointments"]["imported"] += 1
            except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Import des mÃ©dicamentsâ€¦")
        # â”€â”€ 7. MEDICINES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        for row in medicine_rows:
            try:
                name  = (_v(row, 1) or "").strip()
                if not name: continue
                dosage= _v(row, 2); cond = _v(row, 3); dci = _v(row, 7)
                lab   = _v(row, 8); qty  = _v(row, 10); poso = _v(row, 11)
                existing = conn.execute(
                    "SELECT id,dosage_strength,dci,laboratory,default_posology,default_quantity,form "
                    "FROM medicines_db WHERE lower(brand_name)=lower(?) "
                    "AND (dosage_strength IS NULL OR dosage_strength='' OR lower(dosage_strength)=lower(?)) LIMIT 1",
                    (name, dosage),
                ).fetchone()
                if existing:
                    upds, params = [], []
                    for col, val in [("dosage_strength",dosage),("dci",dci),("laboratory",lab),
                                     ("default_posology",poso),("default_quantity",qty),("form",cond)]:
                        if val and not (existing[col] if col in existing.keys() else None):
                            upds.append(f"{col}=?"); params.append(val)
                    if upds:
                        params.append(existing["id"])
                        conn.execute(f"UPDATE medicines_db SET {','.join(upds)},last_updated=CURRENT_TIMESTAMP WHERE id=?", params)
                        report["medicines"]["updated"] += 1
                else:
                    conn.execute(
                        "INSERT INTO medicines_db (brand_name,dci,dosage_strength,form,laboratory,default_posology,default_quantity,source) VALUES (?,?,?,?,?,?,?,?)",
                        (name, dci, dosage, cond, lab, poso, qty, "gestion_medicale"),
                    )
                    report["medicines"]["imported"] += 1
            except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Rattachement des ordonnancesâ€¦")
        # â”€â”€ 8. ORDONNANCES â†’ attach prescription text to visits â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        # Build ordonnance_id â†’ medicine lines map from ordonnancemedicine
        # ordonnancemedicine: 0=id,1=ordonnance_id,3=med_id,6=brand,7=posologie,8=qte,10=dosage,11=dci
        ord_lines: dict[str, list] = {}
        for row in ordmed_rows:
            try:
                oid = _v(row, 1)
                if not oid: continue
                brand = _v(row, 6) or _v(row, 4) or "?"
                poso  = _v(row, 7); dos = _v(row, 10); qte = _v(row, 8)
                line  = brand + (f" {dos}" if dos else "") + (f" â€” {poso}" if poso else "") + (f" ({qte})" if qte else "")
                ord_lines.setdefault(oid, []).append(line)
            except Exception: pass
        # ordonnance: 0=id,3=patient_id(legacy),4=date
        for row in ordonnance_rows:
            try:
                oid = _v(row, 0); leg_pid_s = _v(row, 3)
                if not oid or not leg_pid_s.isdigit(): continue
                leg_pid = int(leg_pid_s)
                ms_pid = legacy_to_ms.get(leg_pid)
                if not ms_pid:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (leg_pid,)).fetchone()
                    ms_pid = r[0] if r else None
                if not ms_pid: continue
                lines = ord_lines.get(oid, [])
                if not lines: continue
                prescription_text = "\n".join(lines)
                date_ord = _norm_date(_v(row, 4)) or ""
                # Find matching visit (same patient + date)
                visit = conn.execute(
                    "SELECT id, traitements FROM visits WHERE patient_id=? AND date_visite=? ORDER BY id DESC LIMIT 1",
                    (ms_pid, date_ord),
                ).fetchone() if date_ord else None
                if visit:
                    existing_t = (visit["traitements"] or "").strip()
                    if not existing_t:
                        conn.execute("UPDATE visits SET traitements=? WHERE id=?", (prescription_text, visit["id"]))
                        report["ordonnances"]["attached"] += 1
                    elif prescription_text not in existing_t:
                        conn.execute("UPDATE visits SET traitements=? WHERE id=?",
                                     (existing_t + "\n" + prescription_text, visit["id"]))
                        report["ordonnances"]["attached"] += 1
            except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Rattachement des examensâ€¦")
        # â”€â”€ 9. EXAM RESULTS â†’ attach to visits â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        # examenpatientstore: 0=id,1=date,2=patient_id(legacy),3=type,4=nom,6=valeur
        exam_by_visit: dict[tuple, list] = {}
        for row in exam_rows:
            try:
                leg_pid_s = _v(row, 2)
                if not leg_pid_s.isdigit(): continue
                date_e = _norm_date(_v(row, 1))
                key = (int(leg_pid_s), date_e)
                nom = _v(row, 4); val = _v(row, 6)
                line = f"{nom}: {val}" if val and val not in ("0.0", "0.0000", "0") else nom
                exam_by_visit.setdefault(key, []).append(line)
            except Exception: pass
        for (leg_pid, date_e), lines in exam_by_visit.items():
            try:
                ms_pid = legacy_to_ms.get(leg_pid)
                if not ms_pid:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (leg_pid,)).fetchone()
                    ms_pid = r[0] if r else None
                if not ms_pid: continue
                exam_text = ", ".join(lines)
                visit = conn.execute(
                    "SELECT id, examens FROM visits WHERE patient_id=? AND date_visite=? ORDER BY id DESC LIMIT 1",
                    (ms_pid, date_e),
                ).fetchone() if date_e else None
                if visit:
                    existing_e = (visit["examens"] or "").strip()
                    if not existing_e:
                        conn.execute("UPDATE visits SET examens=? WHERE id=?", (exam_text, visit["id"]))
                        report["exams"]["attached"] += 1
            except Exception: pass
        conn.commit()

        _set_gestion_full_import_state(phase="Import des courriersâ€¦")
        # â”€â”€ 10. COURRIERS â†’ store as visits with motif "Courrier" â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        # courrier: 0=id,1=patient_id(legacy),3=date,5=text
        for row in courrier_rows:
            try:
                leg_pid_s = _v(row, 1)
                if not leg_pid_s.isdigit(): continue
                leg_pid = int(leg_pid_s)
                ms_pid = legacy_to_ms.get(leg_pid)
                if not ms_pid:
                    r = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=?", (leg_pid,)).fetchone()
                    ms_pid = r[0] if r else None
                if not ms_pid: continue
                date_c = _norm_date(_v(row, 3)) or now_iso()[:10]
                content = _v(row, 5) or _v(row, 4) or ""
                if not content: continue
                # Don't re-import same courrier (match by patient+date+first 50 chars)
                snippet = content[:50]
                if conn.execute(
                    "SELECT 1 FROM visits WHERE patient_id=? AND date_visite=? AND motif='Courrier' AND histoire LIKE ? LIMIT 1",
                    (ms_pid, date_c, snippet + "%"),
                ).fetchone(): continue
                conn.execute(
                    "INSERT INTO visits (patient_id,date_visite,motif,histoire,created_at) VALUES (?,?,?,?,?)",
                    (ms_pid, date_c, "Courrier", content, now_iso()),
                )
                report["courriers"]["imported"] += 1
            except Exception: pass
        conn.commit()

    report["total_imported"] = (
        report["patients"]["imported"] + report["visits"]["imported"] +
        report["appointments"]["imported"] + report["medicines"]["imported"] +
        report["courriers"]["imported"]
    )
    report["source_counts"] = {
        "patients": len(patient_rows), "consultations": len(consult_rows),
        "appointments": len(appt_rows), "medicines": len(medicine_rows),
        "antecedents": len(antecedent_rows), "exams": len(exam_rows),
        "ordonnances": len(ordonnance_rows), "courriers": len(courrier_rows),
    }
    return report


@app.post("/api/medicines")
def add_medicine_manual(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Manually add a single medicine to the local database."""
    brand = (payload.get("brand_name") or "").strip()
    if not brand:
        raise HTTPException(status_code=400, detail="brand_name is required")
    with connect() as conn:
        existing = conn.execute(
            "SELECT id FROM medicines_db WHERE lower(brand_name)=lower(?) AND (dci IS NULL OR lower(dci)=lower(?))",
            (brand, payload.get("dci") or ""),
        ).fetchone()
        if existing:
            return {"id": existing["id"], "created": False}
        cursor = conn.execute(
            """INSERT INTO medicines_db
               (brand_name, cis_code, cip_code, dci, active_substance, dosage_strength, form,
                route, marketing_status, laboratory, indications, contraindications, interactions,
                pregnancy_warnings, breastfeeding_warnings, renal_precautions, hepatic_precautions,
                rcp_link, specialty, default_posology, default_quantity, source, last_updated, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)""",
            (brand, payload.get("cis_code") or "", payload.get("cip_code") or "",
             payload.get("dci") or "", payload.get("active_substance") or payload.get("dci") or "",
             payload.get("dosage_strength") or "", payload.get("form") or "",
             payload.get("route") or "", payload.get("marketing_status") or "", payload.get("laboratory") or "",
             payload.get("indications") or "", payload.get("contraindications") or "",
             payload.get("interactions") or "", payload.get("pregnancy_warnings") or "",
             payload.get("breastfeeding_warnings") or "", payload.get("renal_precautions") or "",
             payload.get("hepatic_precautions") or "", payload.get("rcp_link") or "",
             payload.get("specialty") or "", payload.get("default_posology") or "",
             payload.get("default_quantity") or ""),
        )
        conn.commit()
        return {"id": cursor.lastrowid, "created": True}


@app.get("/api/medicines/stats")
def medicines_stats() -> dict[str, Any]:
    with connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS total FROM medicines_db").fetchone()["total"]
        by_source = rows_to_dicts(conn.execute(
            "SELECT source, COUNT(*) AS count FROM medicines_db GROUP BY source"
        ).fetchall())
    return {"total": total, "by_source": by_source, "last_sync": get_setting("MEDICINE_LAST_SYNC")}


@app.get("/api/medicines")
def list_medicines(
    q: str = "",
    source: str = "all",
    page: int = 1,
    page_size: int = 25,
) -> dict[str, Any]:
    """Paginated medicine directory for the UI."""
    term = q.strip()
    page = max(1, page)
    page_size = min(max(10, page_size), 100)
    offset = (page - 1) * page_size

    where: list[str] = []
    params: list[Any] = []

    if term:
        like = f"%{term}%"
        where.append(
            """(brand_name LIKE ? OR dci LIKE ? OR active_substance LIKE ?
                OR cis_code LIKE ? OR cip_code LIKE ? OR laboratory LIKE ?
                OR indications LIKE ? OR contraindications LIKE ?)"""
        )
        params.extend([like, like, like, like, like, like, like, like])

    if source and source != "all":
        where.append("lower(coalesce(source, 'local')) = lower(?)")
        params.append(source)

    where_sql = f"WHERE {' AND '.join(where)}" if where else ""

    with connect() as conn:
        total = conn.execute(
            f"SELECT COUNT(*) AS total FROM medicines_db {where_sql}",
            params,
        ).fetchone()["total"]
        rows = rows_to_dicts(conn.execute(
            f"""SELECT id, brand_name, dci, active_substance, dosage_strength, form,
                       route, marketing_status, source, cis_code, cip_code, laboratory,
                       indications, contraindications, interactions, pregnancy_warnings,
                       breastfeeding_warnings, renal_precautions, hepatic_precautions,
                       rcp_link, specialty, default_posology, default_quantity,
                       last_updated, created_at
                FROM medicines_db
                {where_sql}
                ORDER BY brand_name COLLATE NOCASE, dci COLLATE NOCASE
                LIMIT ? OFFSET ?""",
            [*params, page_size, offset],
        ).fetchall())

    return {
        "rows": rows,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)) if total else 1,
    }


# â”€â”€ BDPM import state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
_bdpm_import_state: dict[str, Any] = {"status": "idle", "imported": 0, "skipped": 0, "total": 0, "error": ""}


@app.get("/api/medicines/bdpm-status")
def bdpm_import_status() -> dict[str, Any]:
    return _bdpm_import_state


@app.post("/api/medicines/import-bdpm")
def import_bdpm(background_tasks: Any = None) -> dict[str, Any]:
    """Download and import French BDPM (Base de donnÃ©es publique des mÃ©dicaments) into medicines_db."""
    import threading as _threading

    if _bdpm_import_state.get("status") == "running":
        return {"ok": False, "message": "Import dÃ©jÃ  en coursâ€¦"}

    def _run() -> None:
        global _bdpm_import_state
        _bdpm_import_state = {"status": "running", "imported": 0, "skipped": 0, "total": 0, "error": ""}
        try:
            # CIS_bdpm.txt â€” main product file (tab-separated, latin-1)
            cis_url = "https://base-donnees-publique.medicaments.gouv.fr/fichier.php?fichier=CIS_bdpm.txt"
            # CIS_COMPO_bdpm.txt â€” composition (substance active / DCI)
            compo_url = "https://base-donnees-publique.medicaments.gouv.fr/fichier.php?fichier=CIS_COMPO_bdpm.txt"

            req_cis = UrlRequest(cis_url, headers={"User-Agent": "MediSmart/2.0"})
            req_compo = UrlRequest(compo_url, headers={"User-Agent": "MediSmart/2.0"})

            # Download CIS (main names)
            with urlopen(req_cis, timeout=60) as resp:
                raw_cis = resp.read().decode("latin-1", errors="replace")

            # Download compo (DCI / substance active)
            dci_map: dict[str, str] = {}
            try:
                with urlopen(req_compo, timeout=60) as resp:
                    raw_compo = resp.read().decode("latin-1", errors="replace")
                import io
                for row in csv.reader(io.StringIO(raw_compo), delimiter="\t"):
                    # cols: CIS, seq, substance, dosage, unit, nature, link_ref, modified
                    if len(row) >= 3:
                        cis_c, substance = row[0].strip(), row[2].strip()
                        if cis_c and substance:
                            existing = dci_map.get(cis_c, "")
                            if substance not in existing:
                                dci_map[cis_c] = (existing + " + " + substance).lstrip(" + ")
            except Exception:
                pass  # DCI lookup is optional

            import io as _io
            rows_cis = list(csv.reader(_io.StringIO(raw_cis), delimiter="\t"))
            _bdpm_import_state["total"] = len(rows_cis)

            imported = 0
            skipped = 0
            with connect() as conn:
                # Pre-load existing CIS codes for fast lookup
                existing_cis: set[str] = {
                    r[0] for r in conn.execute(
                        "SELECT cis_code FROM medicines_db WHERE cis_code IS NOT NULL"
                    ).fetchall()
                }
                batch_insert: list[tuple] = []
                batch_update: list[tuple] = []

                for row in rows_cis:
                    if len(row) < 7:
                        skipped += 1
                        continue
                    cis_code = row[0].strip()
                    name = row[1].strip()
                    form = row[2].strip()
                    route = row[3].strip()

                    if not name or not cis_code:
                        skipped += 1
                        continue

                    dci = dci_map.get(cis_code, "")

                    if cis_code in existing_cis:
                        batch_update.append((name, dci, form, route, cis_code))
                    else:
                        batch_insert.append((cis_code, name, dci, form, route))
                        existing_cis.add(cis_code)
                    imported += 1
                    _bdpm_import_state["imported"] = imported
                    _bdpm_import_state["skipped"] = skipped

                # Commit in chunks for progress feedback
                CHUNK = 500
                for i in range(0, len(batch_insert), CHUNK):
                    conn.executemany(
                        "INSERT INTO medicines_db (cis_code, brand_name, dci, form, route, source, specialty) VALUES (?,?,?,?,?,'bdpm','')",
                        batch_insert[i : i + CHUNK],
                    )
                for i in range(0, len(batch_update), CHUNK):
                    conn.executemany(
                        "UPDATE medicines_db SET brand_name=?, dci=?, form=?, route=?, source='bdpm' WHERE cis_code=?",
                        batch_update[i : i + CHUNK],
                    )

                rebuild_medicines_fts(conn)
            set_setting("MEDICINE_LAST_SYNC", now_iso())
            _bdpm_import_state["status"] = "done"
        except Exception as exc:
            _bdpm_import_state["status"] = "error"
            _bdpm_import_state["error"] = str(exc)

    _threading.Thread(target=_run, daemon=True).start()
    return {"ok": True, "message": "Import BDPM dÃ©marrÃ© en arriÃ¨re-plan."}


# =====================================================================
# SPECIALTY SMART-LISTS
# =====================================================================

@app.get("/api/medicines/specialties")
def list_specialties() -> dict[str, Any]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT DISTINCT specialty FROM medicines_db WHERE specialty IS NOT NULL AND specialty != '' ORDER BY specialty"
        ).fetchall()
    return {"specialties": [r["specialty"] for r in rows]}


@app.get("/api/medicines/by-specialty")
def medicines_by_specialty(specialty: str = "", limit: int = 50) -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """SELECT id, brand_name, dci, active_substance, dosage_strength, form, route, source,
                      cis_code, cip_code, indications, laboratory
               FROM medicines_db
               WHERE lower(specialty) = lower(?)
               ORDER BY brand_name
               LIMIT ?""",
            (specialty, limit),
        ).fetchall())
    return {"rows": rows}


# =====================================================================
# FAVORITES & RECENTLY-USED
# =====================================================================

@app.get("/api/medicines/favorites")
def list_favorite_medicines() -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """SELECT m.id, m.brand_name, m.dci, m.active_substance, m.dosage_strength, m.form,
                      m.route, m.source, m.cis_code, m.cip_code, m.indications, m.laboratory
               FROM favorite_medicines f
               JOIN medicines_db m ON m.id = f.medicine_id
               ORDER BY f.sort_order, f.created_at DESC"""
        ).fetchall())
    return {"rows": rows}


@app.post("/api/medicines/favorites")
def add_favorite_medicine(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    medicine_id = payload.get("medicine_id")
    if not medicine_id:
        raise HTTPException(status_code=400, detail="medicine_id requis")
    with connect() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO favorite_medicines (medicine_id) VALUES (?)",
            (medicine_id,),
        )
    return {"ok": True}


@app.delete("/api/medicines/favorites/{medicine_id}")
def remove_favorite_medicine(medicine_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM favorite_medicines WHERE medicine_id = ?", (medicine_id,))
    return {"ok": True}


@app.get("/api/medicines/recent")
def list_recent_medicines(limit: int = 20) -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """SELECT m.id, m.brand_name, m.dci, m.active_substance, m.dosage_strength, m.form,
                      m.route, m.source, m.cis_code, m.cip_code, m.indications, m.laboratory
               FROM recent_medicines r
               JOIN medicines_db m ON m.id = r.medicine_id
               ORDER BY r.last_used DESC
               LIMIT ?""",
            (limit,),
        ).fetchall())
    return {"rows": rows}


def _touch_recent_medicine(conn: sqlite3.Connection, medicine_id: int) -> None:
    """Bump or insert a medicine into the recently-used list."""
    existing = conn.execute(
        "SELECT id FROM recent_medicines WHERE medicine_id = ?", (medicine_id,)
    ).fetchone()
    if existing:
        conn.execute(
            "UPDATE recent_medicines SET last_used = ?, use_count = use_count + 1 WHERE medicine_id = ?",
            (now_iso(), medicine_id),
        )
    else:
        conn.execute(
            "INSERT INTO recent_medicines (medicine_id, last_used) VALUES (?, ?)",
            (medicine_id, now_iso()),
        )


@app.get("/api/medicines/{medicine_id}")
def get_medicine(medicine_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM medicines_db WHERE id = ?", (medicine_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Medicament introuvable")
    return {"medicine": dict(row)}


# =====================================================================
# PRESCRIPTION WORKFLOW
# =====================================================================


class PrescriptionItemIn(BaseModel):
    medicine_id: int | None = None
    medicine_name: str
    dci: str | None = ""
    dosage: str | None = ""
    frequency: str | None = ""
    duration: str | None = ""
    instructions: str | None = ""
    quantity: str | None = ""
    renewable: bool = False
    is_free_text: bool = False


class PrescriptionWorkflowIn(BaseModel):
    patient_id: int
    visit_id: int | None = None
    items: list[PrescriptionItemIn] = PydanticField(default_factory=list)
    doctor_validated: bool = False


class PrescriptionUpdateIn(BaseModel):
    visit_id: int | None = None
    items: list[PrescriptionItemIn] = PydanticField(default_factory=list)
    doctor_validated: bool = False


@app.post("/api/prescriptions/workflow", status_code=201)
def create_prescription_workflow(payload: PrescriptionWorkflowIn) -> dict[str, Any]:
    """Create a structured prescription with items and safety check."""
    med_names = [item.medicine_name for item in payload.items if not item.is_free_text]
    check = cardio_check(AICheckIn(patient_id=payload.patient_id, medications=med_names))
    lines = []
    for item in payload.items:
        if item.is_free_text:
            lines.append(item.medicine_name)
        else:
            parts = [item.medicine_name]
            if item.dosage:
                parts.append(item.dosage)
            if item.frequency:
                parts.append(item.frequency)
            if item.duration:
                parts.append(f"pendant {item.duration}")
            if item.instructions:
                parts.append(f"({item.instructions})")
            lines.append(" - ".join(parts))
    with connect() as conn:
        cur = conn.execute(
            """INSERT INTO prescriptions (patient_id, visit_id, lines, ai_warnings, consultation_summary, doctor_validated)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                payload.patient_id,
                payload.visit_id,
                json.dumps(lines, ensure_ascii=False),
                json.dumps(check["warnings"], ensure_ascii=False),
                check.get("summary", ""),
                1 if payload.doctor_validated else 0,
            ),
        )
        prescription_id = cur.lastrowid
        for idx, item in enumerate(payload.items):
            conn.execute(
                """INSERT INTO prescription_items
                   (prescription_id, medicine_id, medicine_name, dci, dosage, frequency,
                    duration, instructions, quantity, renewable, is_free_text, sort_order)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    prescription_id, item.medicine_id, item.medicine_name, item.dci,
                    item.dosage, item.frequency, item.duration, item.instructions,
                    item.quantity, 1 if item.renewable else 0,
                    1 if item.is_free_text else 0, idx,
                ),
            )
            if item.medicine_id:
                _touch_recent_medicine(conn, item.medicine_id)
    audit("create", "prescriptions", prescription_id, "Ordonnance structuree")
    return {"id": prescription_id, "warnings": check["warnings"], "suggestions": check.get("suggestions", [])}


@app.put("/api/prescriptions/{prescription_id}")
def update_prescription(prescription_id: int, payload: PrescriptionUpdateIn) -> dict[str, Any]:
    """Update a saved prescription and replace its editable item rows."""
    with connect() as conn:
        row = conn.execute(
            "SELECT id, patient_id FROM prescriptions WHERE id = ?",
            (prescription_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Ordonnance introuvable")

        med_names = [item.medicine_name for item in payload.items if not item.is_free_text and item.medicine_name.strip()]
        check = cardio_check(AICheckIn(patient_id=row["patient_id"], medications=med_names))
        lines: list[str] = []
        for item in payload.items:
            if item.is_free_text:
                if item.medicine_name.strip():
                    lines.append(item.medicine_name.strip())
                continue
            parts = [item.medicine_name.strip()]
            if item.dosage:
                parts.append(item.dosage)
            if item.frequency:
                parts.append(item.frequency)
            if item.duration:
                parts.append(f"pendant {item.duration}")
            if item.instructions:
                parts.append(f"({item.instructions})")
            lines.append(" - ".join(part for part in parts if part))

        conn.execute(
            """UPDATE prescriptions
               SET visit_id=?, lines=?, ai_warnings=?, consultation_summary=?, doctor_validated=?
               WHERE id=?""",
            (
                payload.visit_id,
                json.dumps(lines, ensure_ascii=False),
                json.dumps(check["warnings"], ensure_ascii=False),
                check.get("summary", ""),
                1 if payload.doctor_validated else 0,
                prescription_id,
            ),
        )
        conn.execute("DELETE FROM prescription_items WHERE prescription_id = ?", (prescription_id,))
        for idx, item in enumerate(payload.items):
            name = item.medicine_name.strip()
            if not name:
                continue
            conn.execute(
                """INSERT INTO prescription_items
                   (prescription_id, medicine_id, medicine_name, dci, dosage, frequency,
                    duration, instructions, quantity, renewable, is_free_text, sort_order)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    prescription_id, item.medicine_id, name, item.dci,
                    item.dosage, item.frequency, item.duration, item.instructions,
                    item.quantity, 1 if item.renewable else 0,
                    1 if item.is_free_text else 0, idx,
                ),
            )
            if item.medicine_id:
                _touch_recent_medicine(conn, item.medicine_id)
    audit("update", "prescriptions", prescription_id, "Ordonnance modifiee")
    return {"id": prescription_id, "ok": True, "warnings": check["warnings"], "suggestions": check.get("suggestions", [])}


@app.get("/api/prescriptions/{prescription_id}/items")
def get_prescription_items(prescription_id: int) -> dict[str, Any]:
    with connect() as conn:
        items = rows_to_dicts(conn.execute(
            "SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order",
            (prescription_id,),
        ).fetchall())
    return {"items": items}


def _document_print_shell_css() -> str:
    """Table header/footer groups reserve footer space on every printed page."""
    return """
  .doc-shell{width:100%;border-collapse:collapse;border-spacing:0}
  .doc-shell thead{display:table-header-group}
  .doc-shell tfoot{display:table-footer-group}
  .doc-shell tbody{display:table-row-group}
  .doc-shell td{padding:0;vertical-align:top}
  .doc-shell__ftr{border-top:1px solid #000;padding-top:5px;font-size:8pt;text-align:center;color:#374151;background:#fff}
  .doc-shell__body{vertical-align:top}"""


def _document_signature_print_css() -> str:
    return """
  .sig-block{margin-top:10mm;text-align:right;font-size:9pt;color:#374151;page-break-inside:avoid;break-inside:avoid}
  .sig-line{height:1px;background:#cbd5e1;width:140px;margin-left:auto;margin-bottom:5px}"""


def _document_signature_html() -> str:
    return """
<div class="sig-block">
  <div class="sig-line"></div>
  <div style="font-style:italic">Signature et Cachet du M&eacute;decin</div>
</div>"""


def render_prescription_preview_html(row: sqlite3.Row, items: list[dict] | None = None) -> str:
    import html as ht
    settings = get_all_settings()
    doctor_name = settings.get("DOCTOR_NAME") or "Dr. MÃ©decin"
    if not doctor_name.lower().strip().startswith("dr"):
        doctor_name = f"Dr. {doctor_name}"
    doc_spec    = settings.get("DOCTOR_SPECIALTY") or ""
    doc_num     = settings.get("DOCTOR_ORDER_NUMBER") or ""
    doc_phone   = settings.get("DOCTOR_PHONE") or ""
    doc_email   = settings.get("DOCTOR_EMAIL") or ""
    doc_address = settings.get("DOCTOR_ADDRESS") or ""
    city        = settings.get("CLINIC_CITY") or ""
    logo_b64    = settings.get("DOCTOR_LOGO_B64") or ""

    today = datetime.now().strftime("%d/%m/%Y")
    pat_nom    = ht.escape(str(row["nom"] or "").upper())
    pat_prenom = ht.escape(str(row["prenom"] or ""))
    pat_age    = ht.escape(str(row["age"] or ""))
    pat_dob    = ht.escape(str(row["date_naissance"] or "")[:10])

    logo_html = (
        f'<img src="{logo_b64}" style="max-height:70px;max-width:80px;object-fit:contain;" alt="logo"/>'
        if logo_b64 else ""
    )

    # Build medication lines â€” prefer structured items, fall back to raw lines JSON
    lines_html = ""
    if items:
        for idx, it in enumerate(items):
            name    = ht.escape(str(it.get("medicine_name") or ""))
            if it.get("is_free_text"):
                lines_html += f"""
            <div class="rx-line">
              <span class="rx-num">{idx + 1}.</span>
              <div class="rx-content">
                <div class="rx-name rx-free-text">{name}</div>
              </div>
            </div>"""
                continue
            dosage  = ht.escape(str(it.get("dosage") or ""))
            freq    = ht.escape(str(it.get("frequency") or ""))
            dur     = ht.escape(str(it.get("duration") or ""))
            qty     = ht.escape(str(it.get("quantity") or ""))
            instr   = ht.escape(str(it.get("instructions") or ""))
            dci     = ht.escape(str(it.get("dci") or ""))
            detail_parts = [p for p in [dosage, freq, (f"pendant {dur}" if dur else ""), (f"QtÃ©: {qty}" if qty else "")] if p]
            detail_str = " &mdash; ".join(detail_parts)
            lines_html += f"""
            <div class="rx-line">
              <span class="rx-num">{idx + 1}.</span>
              <div class="rx-content">
                <div class="rx-name">{name}{(' <span class="rx-dci">(' + dci + ')</span>') if dci else ''}</div>
                {('<div class="rx-detail">' + detail_str + '</div>') if detail_str else ''}
                {('<div class="rx-instr">' + instr + '</div>') if instr else ''}
              </div>
            </div>"""
    else:
        # Fallback: raw lines JSON
        raw_lines = json.loads(row["lines"] or "[]")
        for idx, line in enumerate(raw_lines):
            lines_html += f"""
            <div class="rx-line">
              <span class="rx-num">{idx + 1}.</span>
              <div class="rx-content">
                <div class="rx-name">{ht.escape(str(line))}</div>
              </div>
            </div>"""

    if not lines_html:
        lines_html = '<p style="color:#9ca3af;font-style:italic;font-size:10pt;">Aucun mÃ©dicament saisi.</p>'

    doc_addr_full = doc_address
    footer_parts = " &nbsp;|&nbsp; ".join(p for p in [
        (f"&#9990; {ht.escape(doc_phone)}" if doc_phone else ""),
        (f"&#9993; {ht.escape(doc_email)}" if doc_email else ""),
        (f"&#9492; {ht.escape(doc_addr_full)}" if doc_addr_full else ""),
    ] if p)

    return f"""<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="utf-8">
<title>Ordonnance &mdash; {pat_nom} {pat_prenom}</title>
<style>
  *{{box-sizing:border-box;margin:0;padding:0}}
  body{{font-family:'Times New Roman',serif;font-size:10.5pt;color:#111;background:#fff}}
  @page{{size:A5;margin:8mm 10mm}}
  .hdr-tbl{{width:100%;border-collapse:collapse;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:4px}}
  .hdr-tbl td{{vertical-align:top;padding:0 6px}}
  .hdr-left{{width:38%}}
  .hdr-center{{width:24%;text-align:center;vertical-align:middle}}
  .hdr-right{{width:38%;text-align:right}}
  .doc-name{{font-size:11.5pt;font-weight:bold;margin-bottom:1px}}
  .doc-spec{{font-size:9pt;font-weight:bold}}
  .doc-ordre{{font-size:8pt;margin-top:2px}}
  .hdr-right .rl{{font-size:9pt;margin:1px 0}}
  .sep{{border:none;border-top:2px solid #000;margin:6px 0 8px}}
  .title-wrap{{display:flex;align-items:center;justify-content:center;margin:6px 0 10px}}
  .title-box{{font-size:11pt;font-weight:700;text-transform:uppercase;letter-spacing:.4px;padding:4px 24px;border:2px solid #000;font-family:'Times New Roman',serif}}
  .rx-line{{display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-bottom:1px solid #f3f4f6}}
  .rx-num{{font-size:10pt;font-weight:700;color:#374151;min-width:18px;flex-shrink:0;padding-top:1px}}
  .rx-content{{flex:1}}
  .rx-name{{font-size:11pt;font-weight:700;color:#0f172a;line-height:1.4}}
  .rx-free-text{{white-space:pre-line}}
  .rx-dci{{font-size:9pt;font-weight:400;color:#64748b;font-style:italic}}
  .rx-detail{{font-size:9.5pt;color:#374151;margin-top:2px}}
  .rx-instr{{font-size:9pt;color:#64748b;font-style:italic;margin-top:1px}}
  {_document_print_shell_css()}
  {_document_signature_print_css()}
  .rx-line{{page-break-inside:avoid;break-inside:avoid}}
  .no-print{{display:block;text-align:center;margin:16px 0}}
  .print-btn{{padding:8px 24px;background:#1d4ed8;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600}}
  @media print{{.no-print{{display:none!important}}}}
</style>
</head><body>

<table class="doc-shell">
<thead><tr><td>
<table class="hdr-tbl"><tr>
  <td class="hdr-left">
    <div class="doc-name">{ht.escape(doctor_name)}</div>
    <div class="doc-spec">{ht.escape(doc_spec)}</div>
    {('<div class="doc-ordre">N&deg; d\'ordre des m&eacute;decins : ' + ht.escape(doc_num) + '</div>') if doc_num else ''}
  </td>
  <td class="hdr-center">{logo_html}</td>
  <td class="hdr-right">
    <div class="rl">Date&nbsp;: <strong>{today}</strong></div>
    <div class="rl">Nom&nbsp;: <strong>{pat_nom}</strong></div>
    <div class="rl">Pr&eacute;nom&nbsp;: <strong>{pat_prenom}</strong></div>
    {('<div class="rl">Age&nbsp;: <strong>' + pat_age + ' ans</strong></div>') if pat_age else ''}
    {('<div class="rl">N&eacute;(e) le&nbsp;: <strong>' + pat_dob + '</strong></div>') if pat_dob and not pat_age else ''}
  </td>
</tr></table>
<hr class="sep"/>
<div class="title-wrap">
  <div class="title-box">Ordonnance m&eacute;dicale</div>
</div>
</td></tr></thead>
<tfoot><tr><td class="doc-shell__ftr">{footer_parts}</td></tr></tfoot>
<tbody><tr><td class="doc-shell__body">
{lines_html}
{_document_signature_html()}
</td></tr></tbody>
</table>

<div class="no-print">
  <button class="print-btn" onclick="window.print()">&#128438; Imprimer / Enregistrer PDF</button>
</div>
</body></html>"""


@app.get("/api/prescriptions/{prescription_id}/preview", response_class=HTMLResponse)
def prescription_preview(prescription_id: int) -> str:
    with connect() as conn:
        row = conn.execute(
            """
            SELECT pr.*, p.nom, p.prenom, p.age, p.code, p.date_naissance, p.telephone
            FROM prescriptions pr JOIN patients p ON p.id = pr.patient_id
            WHERE pr.id = ?
            """,
            (prescription_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Ordonnance introuvable")
        items = rows_to_dicts(conn.execute(
            "SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY sort_order",
            (prescription_id,),
        ).fetchall())
        try:
            templated = render_saved_category_template(
                conn,
                "ordonnance",
                dict(row),
                prescription_template_extra(row, items if items else None),
                "Ordonnance",
            )
            if templated:
                return templated
        except Exception:
            pass
    return render_prescription_preview_html(row, items if items else None)


@app.get("/api/prescription-templates")
def list_prescription_templates() -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM prescription_templates ORDER BY name"
        ).fetchall())
    for row in rows:
        row["items"] = json.loads(row.get("items_json") or "[]")
    return {"rows": rows}


# =====================================================================
# MEDICINE SAFETY CHECKER (enhanced)
# =====================================================================


def normalize_medication_safety_level(value: Any) -> str:
    text = str(value or "").strip().lower()
    if text in {"danger", "red", "rouge", "risky", "risque", "unsafe", "contre_indique", "contre-indique"}:
        return "danger"
    if text in {"warning", "warn", "yellow", "jaune", "caution", "prudence", "risque_possible", "precaution"}:
        return "warning"
    return "ok"


def medication_db_context(conn: sqlite3.Connection, med_name: str) -> dict[str, Any]:
    needle = (med_name or "").strip().lower()
    if not needle:
        return {"requested_name": med_name}
    available_columns = {
        row["name"] for row in conn.execute("PRAGMA table_info(medicines_db)").fetchall()
    }
    wanted_columns = [
        "brand_name",
        "dci",
        "active_substance",
        "specialty",
        "indications",
        "contraindications",
        "interactions",
        "pregnancy_warnings",
        "breastfeeding_warnings",
        "renal_precautions",
        "hepatic_precautions",
        "dosage_strength",
        "form",
        "route",
    ]
    select_columns = [col for col in wanted_columns if col in available_columns]
    search_columns = [col for col in ("brand_name", "dci", "active_substance") if col in available_columns]
    if not select_columns or not search_columns:
        return {"requested_name": med_name, "found_in_local_db": False}
    where_sql = " OR ".join([f"lower(coalesce({col}, '')) LIKE ?" for col in search_columns])
    row = conn.execute(
        f"SELECT {', '.join(select_columns)} FROM medicines_db WHERE {where_sql} LIMIT 1",
        tuple(f"%{needle}%" for _ in search_columns),
    ).fetchone()
    if not row:
        return {"requested_name": med_name, "found_in_local_db": False}
    data = dict(row)
    data["requested_name"] = med_name
    data["found_in_local_db"] = True
    return {key: value for key, value in data.items() if value not in (None, "")}


def medication_name_match(source: Any, target: Any) -> bool:
    a = re.sub(r"\s+", " ", str(source or "").lower()).strip()
    b = re.sub(r"\s+", " ", str(target or "").lower()).strip()
    if not a or not b:
        return False
    if a == b or a in b or b in a:
        return True
    a_first = a.split()[0] if a.split() else ""
    b_first = b.split()[0] if b.split() else ""
    return bool(a_first and b_first and a_first == b_first)


def first_non_empty(*values: Any) -> str:
    for value in values:
        text = str(value or "").strip()
        if text:
            return text
    return ""


def extract_ai_medication_verdict_items(value: Any) -> list[dict[str, Any]]:
    if isinstance(value, list):
        return [item for item in value if isinstance(item, dict)]
    if not isinstance(value, dict):
        return []
    for key in ("verdicts", "medications", "medicaments", "drugs", "items", "results"):
        rows = value.get(key)
        if isinstance(rows, dict):
            rows = list(rows.values())
        if isinstance(rows, list):
            items = [item for item in rows if isinstance(item, dict)]
            if items:
                return items
    for key in ("analysis", "structured", "data", "result", "response", "content", "answer", "message", "summary", "text"):
        nested = value.get(key)
        if isinstance(nested, (dict, list)):
            items = extract_ai_medication_verdict_items(nested)
            if items:
                return items
        elif isinstance(nested, str) and ("{" in nested or "[" in nested):
            items = extract_ai_medication_verdict_items(parse_ai_json_text(nested))
            if items:
                return items
    return []


def infer_medication_verdicts_from_text(raw_text: str, medications: list[str]) -> list[dict[str, str]]:
    text = repair_mojibake_text(raw_text)
    lines = [line.strip(" -•\t") for line in re.split(r"[\r\n]+", text) if line.strip()]
    verdicts: list[dict[str, str]] = []
    for med in medications:
        clean = (med or "").strip()
        if not clean:
            continue
        med_first = re.escape(clean.split()[0])
        med_lines = [line for line in lines if re.search(rf"\b{med_first}\b", line, re.IGNORECASE)]
        if not med_lines:
            continue
        joined = limited_text(" ".join(med_lines), 220)
        level = "ok"
        if re.search(r"\b(danger|contre[- ]?indiqu|allerg|interaction majeure|eviter|éviter)\b", joined, re.IGNORECASE):
            level = "danger"
        elif re.search(r"\b(warning|attention|prudence|surveillance|adapter|verifier|vérifier|risque|interaction)\b", joined, re.IGNORECASE):
            level = "warning"
        verdicts.append({"medication": clean, "level": level, "remark": joined, "source": "cloud"})
    return verdicts


def parse_ai_medication_verdicts(raw_text: str, medications: list[str]) -> list[dict[str, str]]:
    parsed = parse_ai_json_text(raw_text)
    raw_verdicts = extract_ai_medication_verdict_items(parsed)
    verdicts: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw_verdicts:
        if not isinstance(item, dict):
            continue
        med = first_non_empty(
            item.get("medication"),
            item.get("medicine"),
            item.get("medicament"),
            item.get("drug"),
            item.get("name"),
            item.get("nom"),
            item.get("medicine_name"),
            item.get("medication_name"),
        )
        if not med:
            continue
        requested_med = next((name for name in medications if medication_name_match(med, name)), med)
        level = normalize_medication_safety_level(item.get("level") or item.get("status") or item.get("risk"))
        remark = limited_text(first_non_empty(
            item.get("remark"),
            item.get("message"),
            item.get("reason"),
            item.get("comment"),
            item.get("conclusion"),
            item.get("recommendation"),
            item.get("details"),
        ), 220)
        if not remark:
            remark = "A verifier cliniquement avant validation."
        if requested_med.lower() in seen:
            continue
        verdicts.append({"medication": requested_med, "level": level, "remark": remark, "source": "cloud"})
        seen.add(requested_med.lower())
    if verdicts:
        return verdicts
    return infer_medication_verdicts_from_text(raw_text, medications)


def cloud_medication_safety_check(
    patient_id: int,
    medications: list[str],
    cloud_url: str | None = "",
    cloud_token: str | None = "",
) -> dict[str, Any]:
    clean_meds = [item.strip() for item in medications if item and item.strip()]
    if not clean_meds:
        return {"enabled": False, "verdicts": [], "model": "", "provider": "", "error": ""}
    with connect() as conn:
        patient_context = compact_patient_context(conn, patient_id)
        medicines = [medication_db_context(conn, name) for name in clean_meds]
    system = (
        "Tu es un assistant d'aide a la decision medicale pour un medecin. "
        "Analyse la securite de chaque medicament pour CE patient uniquement. "
        "Utilise l'age, sexe, allergies, maladies chroniques, traitements actuels, constantes, biologie, ECG, imagerie, documents et interactions entre les medicaments listes. "
        "Ne remplace pas le medecin. Sois prudent et concis."
    )
    user = (
        "Retourne UNIQUEMENT un JSON valide, sans markdown, sans resume et sans texte autour, au format:\n"
        "{\"verdicts\":[{\"medication\":\"nom\",\"level\":\"ok|warning|danger\",\"remark\":\"phrase courte en francais\"}]}\n\n"
        "Tu dois retourner exactement une entree par medicament de medications_requested, en reprenant le meme nom dans le champ medication.\n"
        "Definitions:\n"
        "- ok: pas de risque evident d'apres les donnees fournies; rappeler la surveillance utile.\n"
        "- warning: prudence, adaptation, surveillance ou information manquante importante.\n"
        "- danger: allergie, contre-indication forte, interaction majeure ou risque patient important.\n\n"
        + limited_text(json.dumps({
            "patient_context": patient_context,
            "medications_requested": clean_meds,
            "medications_to_check": medicines,
        }, ensure_ascii=False, default=str), 9000)
    )
    messages = [
        ChatMessage(role="system", content=system),
        ChatMessage(role="user", content=user),
    ]
    request_payload = {
        "messages": [asdict(item) for item in messages],
        "action_type": "chat",
        "max_tokens": 900,
    }
    model = LOCKED_AI_MODEL
    provider = "cloud"
    try:
        def call_cloud_medication_check() -> dict[str, Any]:
            if (cloud_url or "").strip() and (cloud_token or "").strip():
                return _cloud_ai_request_with_token(cloud_url or "", cloud_token or "", "/api/me/ai/chat", request_payload, timeout=90)
            return _cloud_ai_request("/api/me/ai/chat", request_payload, timeout=90)

        if (cloud_url or "").strip() and (cloud_token or "").strip() or cloud_ai_configured():
            try:
                response = call_cloud_medication_check()
            except HTTPException as exc:
                if not _is_missing_ai_key_error(getattr(exc, "detail", exc)):
                    raise
                # Some doctor cloud accounts have document-analysis credits enabled but not generic chat.
                # Retry through the same cloud IA channel used by document analysis before reporting setup trouble.
                request_payload["action_type"] = "pdf_analysis"
                response = call_cloud_medication_check()
        else:
            provider = normalize_ai_provider(get_setting("AI_PROVIDER") or DEFAULT_SETTINGS["AI_PROVIDER"])
            model = ai_model_for_provider(provider)
            api_key = ai_api_key_for_provider(provider)
            if provider == "disabled" or not model or not api_key:
                return {
                    "enabled": False,
                    "verdicts": [],
                    "model": "",
                    "provider": provider,
                    "error": "IA non connectee: connectez l'IA Cloud ou configurez une cle API IA.",
                }
            local_response = make_chat_provider(provider, model, max_new_tokens=900).chat(messages)
            raw_text = (local_response.content or "").strip()
            verdicts = parse_ai_medication_verdicts(raw_text, clean_meds)
            return {"enabled": True, "verdicts": verdicts, "model": model, "provider": provider, "error": ""}
    except HTTPException as exc:
        return {"enabled": True, "verdicts": [], "model": model, "provider": provider, "error": str(getattr(exc, "detail", exc))[:300]}
    except AIProviderError as exc:
        return {"enabled": True, "verdicts": [], "model": model, "provider": provider, "error": str(exc)[:300]}
    raw_text = _extract_cloud_text(response).strip()
    verdicts = parse_ai_medication_verdicts(raw_text, clean_meds)
    return {"enabled": True, "verdicts": verdicts, "model": str(response.get("model") or model), "provider": provider, "error": ""}


def cloud_prescription_text(patient_id: int, prompt: str, current_medications: list[str]) -> dict[str, Any]:
    if not cloud_ai_configured():
        raise HTTPException(status_code=409, detail="Configuration IA Cloud incomplete")
    model = LOCKED_AI_MODEL
    with connect() as conn:
        patient_context = compact_patient_context(conn, patient_id)
    system = (
        "Tu es un assistant medical prudent pour la redaction d'ordonnances. "
        "Tu aides uniquement a preparer une proposition a verifier par le medecin."
    )
    user = (
        "Propose une ordonnance structuree pour ce patient.\n"
        "Retourne une ligne par medicament au format exact:\n"
        "NOM | DOSAGE | POSOLOGIE | DUREE | INSTRUCTIONS\n\n"
        f"CONTEXTE CLINIQUE DEMANDE: {prompt.strip()}\n"
        f"MEDICAMENTS DEJA LISTES: {', '.join(current_medications) or 'aucun'}\n\n"
        "CONTEXTE PATIENT:\n"
        + limited_text(json.dumps(patient_context, ensure_ascii=False, default=str), 7000)
    )
    response = _cloud_ai_request(
        "/api/me/ai/chat",
        {
            "messages": [
                asdict(ChatMessage(role="system", content=system)),
                asdict(ChatMessage(role="user", content=user)),
            ],
            "action_type": "chat",
            "max_tokens": 900,
        },
        timeout=90,
    )
    answer = _extract_cloud_text(response).strip()
    if not answer:
        raise HTTPException(status_code=502, detail="IA Cloud: reponse vide")
    return {"answer": answer, "provider": "cloud", "model": str(response.get("model") or model)}


@app.post("/api/safety-check")
def safety_check_enhanced(payload: AICheckIn) -> dict[str, Any]:
    """Enhanced safety checker using medicines_db with detailed alerts."""
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cardio = cardio_summary_for_patient(conn, payload.patient_id)
        profile = cardio["profile"]
        latest_lab = latest_or_empty(cardio["labs"])
        latest_vital = latest_or_empty(cardio["vitals"])

    allergies = split_terms(patient["allergies"])
    diseases = split_terms(patient["maladies"])
    warnings: list[dict[str, str]] = []

    for med_name in payload.medications:
        med_lower = med_name.lower().strip()
        if not med_lower:
            continue
        with connect() as conn:
            med = conn.execute(
                "SELECT * FROM medicines_db WHERE lower(brand_name) LIKE ? OR lower(dci) LIKE ? LIMIT 1",
                (f"%{med_lower}%", f"%{med_lower}%"),
            ).fetchone()
        if not med:
            warnings.append({"level": "info", "message": f"{med_name}: non trouve dans la base medicaments."})
            continue
        med = dict(med)
        label = med["brand_name"]
        # Allergy check
        for allergy in allergies:
            if allergy and (allergy in label.lower() or allergy in (med.get("dci") or "").lower() or allergy in (med.get("active_substance") or "").lower()):
                warnings.append({"level": "danger", "message": f"{label}: ALLERGIE potentielle ({allergy})"})
        # Contraindication check
        contras = med.get("contraindications") or ""
        try:
            contra_list = json.loads(contras) if contras.startswith("[") else [contras]
        except Exception:
            contra_list = [contras]
        for disease in diseases:
            for c in contra_list:
                if disease and (disease in c.lower() or c.lower() in disease):
                    warnings.append({"level": "danger", "message": f"{label}: contre-indication avec {disease}"})
        # Interaction check between prescribed meds
        interactions = med.get("interactions") or ""
        try:
            inter_list = json.loads(interactions) if interactions.startswith("[") else [interactions]
        except Exception:
            inter_list = [interactions]
        for other in payload.medications:
            if other.lower().strip() != med_lower:
                for i in inter_list:
                    if other.lower().strip() in i.lower() or i.lower() in other.lower().strip():
                        warnings.append({"level": "warning", "message": f"{label}: interaction possible avec {other}"})
        # Renal check
        if latest_lab.get("creatinine") and latest_lab["creatinine"] > 1.5:
            renal = med.get("renal_precautions") or ""
            if renal or any(kw in (med.get("indications") or "").lower() for kw in ["iec", "ara2", "diuretique", "anticoagul"]):
                warnings.append({"level": "warning", "message": f"{label}: creatinine elevee ({latest_lab['creatinine']}), adapter dose renale"})
        # Hepatic check
        if profile.get("abnormal_liver_function"):
            hepatic = med.get("hepatic_precautions") or ""
            if hepatic or "hepat" in (med.get("contraindications") or "").lower():
                warnings.append({"level": "warning", "message": f"{label}: precaution hepatique requise"})
        # Pregnancy check
        if patient["sexe"] and "fem" in patient["sexe"].lower() and (patient["age"] or 0) < 50:
            preg = med.get("pregnancy_warnings") or ""
            if preg or "grossesse" in (med.get("contraindications") or "").lower():
                warnings.append({"level": "warning", "message": f"{label}: verifier grossesse (femme en age de procreer)"})
        # Age check
        if patient["age"] and patient["age"] >= 75:
            warnings.append({"level": "info", "message": f"{label}: patient >= 75 ans, adapter posologie"})

    if not warnings:
        warnings.append({"level": "ok", "message": "Aucun probleme detecte dans la base locale."})

    ai_result = cloud_medication_safety_check(payload.patient_id, payload.medications, payload.cloud_url, payload.cloud_token)
    return {
        "warnings": warnings,
        "ai_verdicts": ai_result.get("verdicts") or [],
        "ai": {
            "enabled": bool(ai_result.get("enabled")),
            "provider": ai_result.get("provider") or "cloud",
            "model": ai_result.get("model") or "",
            "error": ai_result.get("error") or "",
        },
        "disclaimer": "Aide a la decision uniquement. Le medecin valide.",
    }


@app.post("/api/ai/prescription")
def api_ai_prescription(payload: PrescriptionAIIn) -> dict[str, Any]:
    if not payload.prompt.strip():
        raise HTTPException(status_code=400, detail="Contexte clinique requis")
    return cloud_prescription_text(payload.patient_id, payload.prompt, payload.current_medications)


# =====================================================================
# ANTHROPOMETRIC RECORDS (BMI / Waist circumference)
# =====================================================================


class AnthropometricIn(BaseModel):
    measured_at: str | None = None
    weight_kg: float | None = None
    height_cm: float | None = None
    waist_circumference_cm: float | None = None
    head_circumference_cm: float | None = None
    notes: str | None = ""


def compute_bmi_category(bmi: float | None) -> str:
    if bmi is None:
        return ""
    if bmi < 18.5:
        return "Insuffisance ponderale"
    if bmi < 25:
        return "Poids normal"
    if bmi < 30:
        return "Surpoids"
    return "Obesite"


def compute_waist_risk(waist_cm: float | None, sexe: str | None) -> str:
    if not waist_cm or not sexe:
        return ""
    sex_lower = sexe.lower()
    if "masc" in sex_lower or "homme" in sex_lower:
        return "Risque eleve" if waist_cm >= 102 else "Normal"
    if "fem" in sex_lower:
        return "Risque eleve" if waist_cm >= 88 else "Normal"
    return ""


@app.post("/api/patients/{patient_id}/anthropometry", status_code=201)
def add_anthropometry(patient_id: int, payload: AnthropometricIn) -> dict[str, Any]:
    bmi = calculate_bmi(payload.weight_kg, payload.height_cm)
    bmi_cat = compute_bmi_category(bmi)
    with connect() as conn:
        patient = conn.execute("SELECT sexe FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        waist_risk = compute_waist_risk(payload.waist_circumference_cm, patient["sexe"])
        cur = conn.execute(
            """INSERT INTO anthropometric_records
               (patient_id, measured_at, weight_kg, height_cm, waist_circumference_cm, head_circumference_cm, bmi, bmi_category, waist_risk, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                patient_id, payload.measured_at or now_iso(), payload.weight_kg,
                payload.height_cm, payload.waist_circumference_cm, payload.head_circumference_cm,
                bmi, bmi_cat, waist_risk, payload.notes,
            ),
        )
        record_id = cur.lastrowid
    audit("create", "anthropometric_records", record_id, f"IMC {bmi} - {bmi_cat}")
    return {"id": record_id, "bmi": bmi, "bmi_category": bmi_cat, "waist_risk": waist_risk}


@app.get("/api/patients/{patient_id}/anthropometry")
def get_anthropometry(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM anthropometric_records WHERE patient_id = ? ORDER BY measured_at DESC LIMIT 50",
            (patient_id,),
        ).fetchall())
    return {"rows": rows}


# =====================================================================
# DOCUMENT TEMPLATES
# =====================================================================


class DocumentTemplateIn(BaseModel):
    name: str
    category: str = "general"
    body_html: str = ""
    is_default: bool = False


@app.get("/api/document-templates")
def list_document_templates() -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM document_templates ORDER BY category, name"
        ).fetchall())
    return {"rows": rows}


@app.get("/api/document-templates/{template_id}")
def get_document_template(template_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM document_templates WHERE id = ?", (template_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Modele introuvable")
    return {"template": dict(row)}


@app.post("/api/document-templates", status_code=201)
def create_document_template(payload: DocumentTemplateIn) -> dict[str, Any]:
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO document_templates (name, category, body_html, is_default) VALUES (?, ?, ?, ?)",
            (payload.name, payload.category, payload.body_html, 1 if payload.is_default else 0),
        )
        template_id = cur.lastrowid
    audit("create", "document_templates", template_id, payload.name)
    return {"id": template_id}


@app.put("/api/document-templates/{template_id}")
def update_document_template(template_id: int, payload: DocumentTemplateIn) -> dict[str, Any]:
    with connect() as conn:
        exists = conn.execute("SELECT id FROM document_templates WHERE id = ?", (template_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Modele introuvable")
        conn.execute(
            "UPDATE document_templates SET name=?, category=?, body_html=?, is_default=?, updated_at=? WHERE id=?",
            (payload.name, payload.category, payload.body_html, 1 if payload.is_default else 0, now_iso(), template_id),
        )
    audit("update", "document_templates", template_id, payload.name)
    return {"ok": True}


@app.delete("/api/document-templates/{template_id}")
def delete_document_template(template_id: int) -> dict[str, Any]:
    with connect() as conn:
        exists = conn.execute("SELECT id FROM document_templates WHERE id = ?", (template_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Modele introuvable")
        conn.execute("DELETE FROM document_templates WHERE id = ?", (template_id,))
    return {"ok": True}


@app.post("/api/document-templates/{template_id}/duplicate", status_code=201)
def duplicate_document_template(template_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM document_templates WHERE id = ?", (template_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Modele introuvable")
        cur = conn.execute(
            "INSERT INTO document_templates (name, category, body_html, variables) VALUES (?, ?, ?, ?)",
            (f"{row['name']} (copie)", row["category"], row["body_html"], row["variables"]),
        )
        new_id = cur.lastrowid
    return {"id": new_id}


# =====================================================================
# GENERATED DOCUMENTS (render template â†’ PDF)
# =====================================================================


class GenerateDocumentIn(BaseModel):
    patient_id: int
    template_id: int | None = None
    title: str = ""
    body_html: str = ""
    variables: dict[str, str] = PydanticField(default_factory=dict)


class GeneratedDocumentUpdateIn(BaseModel):
    title: str = ""
    body_html: str = ""
    rendered_text: str | None = None


class RenderDocumentTemplateIn(BaseModel):
    patient_id: int
    category: str = "ordonnance"
    template_id: int | None = None
    title: str = ""
    body_html: str = ""
    variables: dict[str, str] = PydanticField(default_factory=dict)
    prescription_items: list[dict[str, Any]] = PydanticField(default_factory=list)
    bilan_items: list[dict[str, Any]] = PydanticField(default_factory=list)
    doctor_note: str = ""


def render_template_variables(html: str, variables: dict[str, str]) -> str:
    """Replace {{key}} placeholders with values."""
    result = html
    for key, value in variables.items():
        result = result.replace("{{" + key + "}}", value or "")
    result = replace_legacy_template_logo(result, variables.get("clinic_logo_img", ""))
    return result


def latest_document_template_for_category(conn: sqlite3.Connection, category: str) -> sqlite3.Row | None:
    """Return the preferred saved template for a document category."""
    try:
        return conn.execute(
            """SELECT * FROM document_templates
               WHERE lower(category) = lower(?)
               ORDER BY datetime(COALESCE(updated_at, created_at, '1970-01-01')) DESC, is_default DESC, id DESC
               LIMIT 1""",
            (category,),
        ).fetchone()
    except sqlite3.OperationalError:
        try:
            return conn.execute(
                """SELECT * FROM document_templates
                   WHERE lower(category) = lower(?)
                   ORDER BY id DESC
                   LIMIT 1""",
                (category,),
            ).fetchone()
        except sqlite3.OperationalError:
            return None


def strip_template_meta_py(html_body: str) -> str:
    return re.sub(r"^\s*<!--\s*ms-template-meta:[\s\S]*?-->\s*", "", html_body or "", flags=re.IGNORECASE)


def parse_template_meta_py(html_body: str) -> dict[str, str]:
    match = re.match(r"^\s*<!--\s*ms-template-meta:([\s\S]*?)\s*-->", html_body or "", flags=re.IGNORECASE)
    if not match:
        return {}
    try:
        data = json.loads(match.group(1))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def is_complete_html_document(html_body: str) -> bool:
    return bool(re.match(r"^\s*(?:<!doctype|<html\b|<head\b)", html_body or "", flags=re.IGNORECASE))


def normalize_saved_template_body_py(html_body: str) -> str:
    """Remove legacy header/footer wrappers so saved templates render in the unified page shell."""
    value = strip_template_meta_py(html_body or "")
    if not value.strip() or is_complete_html_document(value):
        return value
    try:
        from bs4 import BeautifulSoup

        soup = BeautifulSoup(value, "html.parser")
        full_page = soup.find(attrs={"data-template-layout": "full-page"})
        container = full_page if full_page is not None else soup

        def block_text(node: Any) -> str:
            return re.sub(r"\s+", " ", node.get_text(" ", strip=True) if hasattr(node, "get_text") else "").strip().lower()

        def block_markup(node: Any) -> str:
            return str(node or "").lower()

        header_token_re = re.compile(
            r"\{\{(doctor\.name|doctor\.specialty|doctor\.order_number|doctor_template_name|doctor_specialty_template|"
            r"doctor_order_number|clinic_logo_img|clinic_logo_data_url|date|date_time_short|patient\.nom|patient\.prenom|"
            r"patient_name_upper|patient_first_name_upper|patient_age|patient_birth_date)\}\}",
            re.IGNORECASE,
        )
        footer_token_re = re.compile(
            r"\{\{(doctor\.phone|doctor\.email|doctor\.address|doctor\.city|doctor_phone_template|doctor_email_template|"
            r"doctor_address_template|doctor_address_note_template|clinic_city_template)\}\}",
            re.IGNORECASE,
        )

        def is_header_node(node: Any) -> bool:
            if not getattr(node, "name", None):
                return False
            text = block_text(node)
            markup = block_markup(node)
            if re.search(r"<h[1-6]\b", markup, flags=re.IGNORECASE):
                return False
            return bool(header_token_re.search(markup)) or bool(
                re.match(r"^(dr\.?|date\s*:|nom\s*:|prenom\s*:|age\s*:|specialite|spécialité|logo cabinet|nom medecin|nom médecin|n ordre)\b", text, flags=re.IGNORECASE)
            )

        def is_footer_node(node: Any) -> bool:
            if not getattr(node, "name", None):
                return False
            text = block_text(node)
            markup = block_markup(node)
            return bool(footer_token_re.search(markup)) or bool(re.match(r"^(telephone|téléphone|email|e-mail|adresse|adresse cabinet|ville)\b", text, flags=re.IGNORECASE)) or bool(re.match(r"^\*{2,}.*\*{2,}\.?$", text))

        for child in list(container.children):
            if not getattr(child, "name", None):
                continue
            if not is_header_node(child):
                break
            child.decompose()

        for child in reversed(list(container.children)):
            if not getattr(child, "name", None):
                continue
            if not is_footer_node(child):
                break
            child.decompose()

        if full_page is not None:
            return "".join(str(child) for child in full_page.children).strip() or "<p></p>"
        return str(soup).strip() or "<p></p>"
    except Exception:
        return value


def build_template_variables(patient: dict[str, Any], extra: dict[str, str] | None = None) -> dict[str, str]:
    """Build standard variable dict from patient + settings."""
    settings = get_all_settings()
    specialty = settings.get("DOCTOR_SPECIALTY", "Cardiologie")
    doctor_name = settings.get("DOCTOR_NAME", "")
    patient_sex = str(patient.get("sexe") or "").strip().lower()
    is_female = patient_sex.startswith("f")
    patient_last = str(patient.get("nom") or "")
    patient_first = str(patient.get("prenom") or "")
    patient_full_name = " ".join([part for part in [patient_first, patient_last.upper()] if part]).strip()
    patient_full_upper = " ".join([part for part in [patient_last, patient_first] if part]).upper()
    specialty_label = specialty.lower().replace("medecin ", "").strip() or specialty.lower()
    clinic_city = settings.get("CLINIC_CITY", "") or ""
    logo_data_url = clinic_logo_data_url()
    now = datetime.now()
    date_short = now.strftime("%d/%m/%Y")
    time_short = now.strftime("%H:%M")
    variables = {
        "doctor.name": doctor_name,
        "doctor.specialty": specialty,
        "doctor.order_number": settings.get("DOCTOR_ORDER_NUMBER", "") or "22/620/13",
        "doctor.phone": settings.get("DOCTOR_PHONE", ""),
        "doctor.email": settings.get("DOCTOR_EMAIL", ""),
        "doctor.address": settings.get("DOCTOR_ADDRESS", ""),
        "doctor.city": clinic_city,
        "doctor_name": doctor_name,
        "doctor_specialty": specialty,
        "doctor_specialty_lower": specialty.lower(),
        "doctor_specialty_template": specialty.upper() if specialty else "MEDECIN CARDIOLOGUE",
        "doctor_specialty_label": specialty_label,
        "doctor_template_name": format_doctor_template_name(doctor_name),
        "doctor_order_number": settings.get("DOCTOR_ORDER_NUMBER", "") or "22/620/13",
        "doctor_phone": settings.get("DOCTOR_PHONE", ""),
        "doctor_email": settings.get("DOCTOR_EMAIL", ""),
        "doctor_address": settings.get("DOCTOR_ADDRESS", ""),
        "doctor_phone_template": normalized_template_phone(settings.get("DOCTOR_PHONE", "")),
        "doctor_email_template": normalized_template_email(settings.get("DOCTOR_EMAIL", "")),
        "doctor_address_template": normalized_template_address(settings.get("DOCTOR_ADDRESS", ""), clinic_city),
        "doctor_address_note_template": settings.get("DOCTOR_ADDRESS_NOTE", "") or "(ex :rue Gambetta)",
        "clinic_city_template": clinic_city,
        "clinic_name": settings.get("CLINIC_NAME", "Cabinet de Cardiologie"),
        "clinic_logo_data_url": logo_data_url,
        "clinic_logo_img": clinic_logo_img_html(logo_data_url),
        "patient.nom": patient_last.upper(),
        "patient.prenom": patient_first,
        "patient.fullname": patient_full_name,
        "patient.age": str(patient.get("age") or ""),
        "patient.age_complet": f"{patient.get('age')} ans" if patient.get("age") not in (None, "") else "",
        "patient.date_naissance": format_display_date(patient.get("date_naissance") or ""),
        "patient.sexe": str(patient.get("sexe") or ""),
        "patient.telephone": str(patient.get("telephone") or ""),
        "patient.adresse": str(patient.get("adresse") or ""),
        "patient.code": str(patient.get("code") or ""),
        "patient.profession": str(patient.get("profession") or ""),
        "patient.groupe_sanguin": str(patient.get("groupe_sanguin") or ""),
        "patient.allergies": str(patient.get("allergies") or ""),
        "patient.maladies": str(patient.get("maladies") or ""),
        "patient_name": patient_last,
        "patient_first_name": patient_first,
        "patient_name_upper": patient_last.upper(),
        "patient_first_name_upper": patient_first.upper(),
        "patient_full_name_upper": patient_full_upper,
        "patient_age": str(patient.get("age") or ""),
        "patient_birth_date": format_display_date(patient.get("date_naissance") or ""),
        "patient_phone": str(patient.get("telephone") or ""),
        "patient_address": str(patient.get("adresse") or ""),
        "patient_code": str(patient.get("code") or ""),
        "patient_sexe": str(patient.get("sexe") or ""),
        "patient_profession": str(patient.get("profession") or ""),
        "patient_allergies": str(patient.get("allergies") or ""),
        "patient_maladies": str(patient.get("maladies") or ""),
        "patient_antecedents": str(patient.get("antecedents") or ""),
        "patient_subject": "la patiente" if is_female else "le patient",
        "patient_birth_verb": "nee" if is_female else "ne",
        "patient_birth_label": "nee en" if is_female else "ne le",
        "patient_request_label": "l'interessee" if is_female else "l'interesse",
        "date": date_short,
        "date_long": date_short,
        "heure": time_short,
        "time_now": time_short,
        "date_today": date_short,
        "date_time_short": date_short,
        "date_time_long": date_short,
        "date_time_full": f"{date_short} {time_short}",
        "diagnosis": "",
        "diagnostic": "",
        "treatment": "",
        "duration": "",
        "duree": "",
        "motif": "",
        "motif_consultation": "",
        "examen_clinique": "",
        "conclusion": "",
        "observations": "",
        "antecedents": str(patient.get("antecedents") or patient.get("maladies") or ""),
        "allergies": str(patient.get("allergies") or ""),
        "school_year": current_school_year(),
    }
    if extra:
        variables.update(extra)
    return variables


def render_saved_category_template(
    conn: sqlite3.Connection,
    category: str,
    patient: dict[str, Any],
    extra: dict[str, str],
    fallback_title: str,
) -> str | None:
    tmpl = latest_document_template_for_category(conn, category)
    if not tmpl or not (tmpl["body_html"] or "").strip():
        return None
    title = tmpl["name"] or fallback_title
    variables = build_template_variables(patient, extra)
    return render_template_document_html(tmpl["body_html"] or "", variables, title, category)


def document_variables_for_category(variables: dict[str, str], category: str) -> tuple[dict[str, str], str]:
    category = (category or "").lower().strip()
    if category not in {"ordonnance", "bilan"}:
        return variables, ""
    clean = dict(variables)
    source_city = str(clean.get("clinic_city_template") or clean.get("doctor.city") or clean.get("doctor_city") or "").strip()
    clean["doctor.city"] = ""
    clean["doctor_city"] = ""
    clean["clinic_city_template"] = ""
    clean["doctor_address_template"] = clean.get("doctor_address") or clean.get("doctor.address") or ""
    return clean, source_city


def strip_category_footer_city(rendered: str, city: str) -> str:
    city = str(city or "").strip()
    if not city:
        return rendered
    escaped = re.escape(city)
    cleaned = re.sub(rf"\s*\*{{2,}}\s*{escaped}\s*\*{{2,}}\.?", "", rendered, flags=re.IGNORECASE)
    cleaned = re.sub(rf"\s*(?:,|â€”|—|-|&mdash;|/)\s*{escaped}", "", cleaned, flags=re.IGNORECASE)
    return cleaned


def render_template_document_html(template_html: str, variables: dict[str, str], title: str, category: str) -> str:
    """Render a saved document template exactly once, with the config editor's A5 shell."""
    raw_html = template_html or ""
    meta = parse_template_meta_py(raw_html)
    template_body = strip_template_meta_py(raw_html)
    variables, removed_city = document_variables_for_category(variables, category)
    if is_complete_html_document(template_body):
        rendered_complete = render_template_variables(template_body, variables)
        return strip_category_footer_city(rendered_complete, removed_city)
    body_html = render_template_variables(normalize_saved_template_body_py(raw_html), variables)
    body_html = strip_category_footer_city(body_html, removed_city)

    paper = str(meta.get("paper") or ("A5" if category in {"ordonnance", "bilan"} else "A4")).upper()
    if paper not in {"A5", "A4"}:
        paper = "A5"
    orientation = str(meta.get("orientation") or "portrait").lower()
    page_size = f"{paper} landscape" if orientation == "landscape" else paper
    margin_key = str(meta.get("margin") or "normal").lower()
    margins = {
        "compact": "7mm 9mm",
        "normal": "10mm 12mm",
        "large": "15mm 18mm",
    }
    margin_css = margins.get(margin_key, margins["normal"])

    logo = variables.get("clinic_logo_data_url", "")
    logo_html = clinic_logo_img_html(logo)
    doctor_name = html.escape(format_doctor_display_name(variables.get("doctor_name") or ""))
    specialty = html.escape(variables.get("doctor_specialty") or "")
    order_number = html.escape(variables.get("doctor_order_number") or "")
    date_short = html.escape(variables.get("date_time_short") or datetime.now().strftime("%d/%m/%Y"))
    patient_nom = html.escape(variables.get("patient_name_upper") or "")
    patient_prenom = html.escape(variables.get("patient_first_name_upper") or variables.get("patient_first_name") or "")
    patient_age = html.escape(variables.get("patient_age") or "")
    patient_birth = html.escape(variables.get("patient_birth_date") or "")
    footer_address_parts = [variables.get("doctor_address") or ""]
    if category not in {"ordonnance", "bilan"}:
        footer_address_parts.append(variables.get("clinic_city_template") or "")
    footer_address = ", ".join(p for p in footer_address_parts if p)
    footer_parts = " &nbsp;|&nbsp; ".join(part for part in [
        f"&#9990; {html.escape(variables.get('doctor_phone') or '')}" if variables.get("doctor_phone") else "",
        f"&#9993; {html.escape(variables.get('doctor_email') or '')}" if variables.get("doctor_email") else "",
        f"&#9492; {html.escape(footer_address)}" if footer_address else "",
    ] if part)
    safe_title = html.escape(title or "Document")
    page_width, page_height = (148, 210) if paper == "A5" else (210, 297)
    if orientation == "landscape":
        page_width, page_height = page_height, page_width

    return f"""<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{safe_title}</title>
  <style>
    @page {{ size: {page_size}; margin: 0; }}
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; padding: 0; color: #111; font-family: 'Times New Roman', Times, serif; font-size: 11pt; line-height: 1.45; }}
    body {{ min-height: 100vh; padding: 24px 0; background: #e7ebf0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
    .doc-page {{ width: {page_width}mm; min-height: {page_height}mm; margin: 0 auto; padding: {margin_css}; background: #fff; box-shadow: 0 16px 34px rgba(15,23,42,.17), 0 2px 6px rgba(15,23,42,.08); }}
    .doc-shell {{ width: 100%; border-collapse: collapse; border-spacing: 0; }}
    .doc-shell thead {{ display: table-header-group; }}
    .doc-shell tfoot {{ display: table-footer-group; }}
    .doc-shell td {{ padding: 0; vertical-align: top; }}
    .hdr-tbl {{ width: 100%; border-collapse: collapse; border-bottom: 2px solid #111; margin-bottom: 8px; }}
    .hdr-tbl td {{ padding: 0 3px 7px; vertical-align: top; }}
    .hdr-left {{ width: 38%; }}
    .hdr-center {{ width: 24%; text-align: center; vertical-align: middle; }}
    .hdr-right {{ width: 38%; text-align: right; }}
    .doc-name {{ font-size: 12pt; font-weight: 700; }}
    .doc-spec {{ font-size: 10pt; }}
    .doc-ordre, .hdr-right .rl {{ font-size: 9pt; }}
    .hdr-center img {{ max-width: 26mm; max-height: 20mm; object-fit: contain; }}
    .body {{ min-height: 132mm; font-size: 11pt; line-height: 1.55; }}
    .body p {{ margin: 0 0 4pt; page-break-inside: avoid; break-inside: avoid; }}
    .body h1, .body h2, .body h3 {{ margin: 7pt 0 4pt; line-height: 1.2; }}
    .body h1 {{ font-size: 21pt; }}
    .body h2 {{ font-size: 17pt; }}
    .body h3 {{ font-size: 14pt; }}
    .body ul, .body ol {{ margin: 4pt 0; padding-left: 18pt; }}
    .body table {{ width: 100%; border-collapse: collapse; margin: 7pt 0; }}
    .body td, .body th {{ border: 1px solid #cbd5e1; padding: 5px 7px; vertical-align: top; }}
    .body img {{ max-width: 100%; height: auto; }}
    .sig-block {{ margin-top: 10mm; text-align: right; font-size: 9pt; color: #374151; page-break-inside: avoid; break-inside: avoid; }}
    .sig-line {{ height: 1px; background: #cbd5e1; width: 140px; margin-left: auto; margin-bottom: 5px; }}
    .doc-shell__ftr {{ border-top: 1px solid #000; padding-top: 5px; font-size: 8pt; text-align: center; color: #374151; background: #fff; }}
    @media print {{ body {{ min-height: 0; padding: 0; background: #fff; }} .doc-page {{ margin: 0; box-shadow: none; }} }}
  </style>
</head>
<body>
  <div class="doc-page">
  <table class="doc-shell">
    <thead>
      <tr><td>
        <table class="hdr-tbl"><tr>
          <td class="hdr-left">
            <div class="doc-name">{doctor_name}</div>
            <div class="doc-spec">{specialty}</div>
            {f'<div class="doc-ordre">N&deg; d&rsquo;ordre des m&eacute;decins : {order_number}</div>' if order_number else ''}
          </td>
          <td class="hdr-center">{logo_html}</td>
          <td class="hdr-right">
            <div class="rl">Date&nbsp;: <strong>{date_short}</strong></div>
            {f'<div class="rl">Nom&nbsp;: <strong>{patient_nom}</strong></div>' if patient_nom else ''}
            {f'<div class="rl">Pr&eacute;nom&nbsp;: <strong>{patient_prenom}</strong></div>' if patient_prenom else ''}
            {f'<div class="rl">Age&nbsp;: <strong>{patient_age} ans</strong></div>' if patient_age else ''}
            {f'<div class="rl">N&eacute;(e) le&nbsp;: <strong>{patient_birth}</strong></div>' if patient_birth and not patient_age else ''}
          </td>
        </tr></table>
      </td></tr>
    </thead>
    <tfoot><tr><td class="doc-shell__ftr">{footer_parts}</td></tr></tfoot>
    <tbody><tr><td>
      <div class="body">{body_html}</div>
      <div class="sig-block"><div class="sig-line"></div><div style="font-style:italic">Signature et Cachet du Medecin</div></div>
    </td></tr></tbody>
  </table>
  </div>
</body>
</html>"""


def prescription_template_extra(row: sqlite3.Row, items: list[dict] | None = None) -> dict[str, str]:
    parts: list[str] = []
    plain_parts: list[str] = []
    if items is not None:
        for idx, item in enumerate(items, start=1):
            if item.get("is_free_text"):
                text_raw = str(item.get("medicine_name") or "").strip()
                if not text_raw:
                    continue
                text = html.escape(text_raw)
                plain_parts.append(f"{idx}. {text_raw}")
                parts.append(
                    '<p style="margin:0 0 4pt;padding-left:10pt;font-size:11pt;line-height:1.4;page-break-inside:avoid;white-space:pre-line">'
                    f"<strong>{idx}.</strong> {text}</p>"
                )
                continue
            title_raw = " ".join(str(part) for part in [item.get("medicine_name") or "", item.get("dosage") or ""] if part).strip()
            dci_raw = str(item.get("dci") or "")
            raw_details = [
                str(value)
                for value in [
                    item.get("frequency") or "",
                    f"pendant {item.get('duration')}" if item.get("duration") else "",
                    f"Qte: {item.get('quantity')}" if item.get("quantity") else "",
                    item.get("instructions") or "",
                ]
                if value
            ]
            title = html.escape(title_raw)
            dci = html.escape(dci_raw)
            detail_html = " - ".join(html.escape(value) for value in raw_details)
            plain_parts.append(
                f"{idx}. {title_raw}"
                + (f" ({dci_raw})" if dci_raw else "")
                + (f" - {' - '.join(raw_details)}" if raw_details else "")
            )
            parts.append(
                '<p style="margin:0 0 4pt;padding-left:10pt;font-size:11pt;line-height:1.4;page-break-inside:avoid">'
                f"<strong>{idx}. {title}</strong>"
                + (f" <em>({dci})</em>" if dci else "")
                + (f" - {detail_html}" if detail_html else "")
                + "</p>"
            )
    else:
        try:
            raw_value = ""
            if hasattr(row, "keys") and "lines" in row.keys():
                raw_value = row["lines"] or ""
            elif isinstance(row, dict):
                raw_value = row.get("lines", "") or ""
            raw_lines = json.loads(raw_value or "[]")
        except Exception:
            raw_lines = []
        for idx, line in enumerate(raw_lines, start=1):
            value = html.escape(str(line))
            plain_parts.append(f"{idx}. {line}")
            parts.append(
                '<p style="margin:0 0 4pt;padding-left:10pt;font-size:11pt;line-height:1.4;page-break-inside:avoid">'
                f"<strong>{idx}. {value}</strong></p>"
            )
    treatment = "".join(parts) or '<p style="color:#94a3b8;font-style:italic">Aucun medicament prescrit</p>'
    treatment_text = "\n".join(plain_parts)
    return {
        "treatment": treatment,
        "medications": treatment,
        "ordonnance": treatment,
        "prescription_lines": treatment,
        "treatment_text": treatment_text,
        "medications_text": treatment_text,
        "ordonnance_text": treatment_text,
    }


def bilan_template_extra(bilan: sqlite3.Row | dict[str, Any], items: list[dict]) -> dict[str, str]:
    groups: dict[str, list[str]] = {}
    plain_parts: list[str] = []
    for item in items:
        category = str(item.get("category") or "Autre")
        name = str(item.get("catalog_name") or item.get("custom_name") or item.get("name") or "").strip()
        if not name:
            continue
        groups.setdefault(category, []).append(name)
        plain_parts.append(name)
    blocks: list[str] = []
    for category, names in groups.items():
        items_html = "".join(f"<li>{html.escape(name)}</li>" for name in names)
        blocks.append(
            '<div style="margin:0 0 8pt;page-break-inside:avoid">'
            f'<div style="font-weight:700;text-transform:uppercase;margin-bottom:3pt">{html.escape(category)}</div>'
            f'<ul style="margin:0;padding-left:16pt">{items_html}</ul></div>'
        )
    note = str(bilan["doctor_note"] or "") if hasattr(bilan, "keys") and "doctor_note" in bilan.keys() else str(getattr(bilan, "get", lambda *_: "")("doctor_note", "") or "")
    note_html = f'<p style="margin-top:8pt"><strong>Note:</strong> {html.escape(note)}</p>' if note else ""
    exams_html = "".join(blocks) or '<p style="color:#94a3b8;font-style:italic">Aucun examen demande</p>'
    exams_html += note_html
    exams_text = "\n".join(plain_parts)
    return {
        "treatment": exams_html,
        "bilan": exams_html,
        "examens": exams_html,
        "exams": exams_html,
        "bilan_items": exams_html,
        "examens_text": exams_text,
        "bilan_items_text": exams_text,
        "doctor_note": html.escape(note),
    }


@app.post("/api/generated-documents", status_code=201)
def generate_document(payload: GenerateDocumentIn) -> dict[str, Any]:
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        template_html = payload.body_html
        template_name = payload.title
        template_category = "general"
        if payload.template_id:
            tmpl = conn.execute("SELECT * FROM document_templates WHERE id = ?", (payload.template_id,)).fetchone()
            if tmpl:
                template_html = template_html or tmpl["body_html"]
                template_name = template_name or tmpl["name"]
                template_category = tmpl["category"] or template_category
        variables = build_template_variables(dict(patient), payload.variables)
        rendered = render_template_document_html(template_html, variables, template_name, template_category)
        cur = conn.execute(
            """INSERT INTO generated_documents (patient_id, template_id, title, body_html, rendered_text)
               VALUES (?, ?, ?, ?, ?)""",
            (payload.patient_id, payload.template_id, template_name, template_html, rendered),
        )
        doc_id = cur.lastrowid
    audit("create", "generated_documents", doc_id, template_name)
    return {"id": doc_id, "rendered_html": rendered, "title": template_name}


@app.post("/api/document-templates/render")
def render_document_template_preview(payload: RenderDocumentTemplateIn) -> dict[str, Any]:
    category = (payload.category or "general").lower().strip()
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (payload.patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        tmpl = None
        if payload.template_id:
            tmpl = conn.execute("SELECT * FROM document_templates WHERE id = ?", (payload.template_id,)).fetchone()
        if not tmpl:
            tmpl = latest_document_template_for_category(conn, category)
        if tmpl:
            template_html = payload.body_html or tmpl["body_html"] or ""
            template_name = payload.title or tmpl["name"] or "Document"
            category = tmpl["category"] or category
        else:
            template_name = payload.title or "Document"
            template_html = payload.body_html or (
                "<h2 style=\"text-align:center\"><strong>ORDONNANCE</strong></h2><p>{{treatment}}</p>"
                if category == "ordonnance"
                else "<h2 style=\"text-align:center\"><strong>DEMANDE DE BILAN</strong></h2><p>{{bilan}}</p>"
            )

    extra = dict(payload.variables or {})
    if category == "ordonnance":
        extra.update(prescription_template_extra({}, payload.prescription_items))
    if category == "bilan":
        extra.update(bilan_template_extra({"doctor_note": payload.doctor_note}, payload.bilan_items))
    variables = build_template_variables(dict(patient), extra)
    rendered = render_template_document_html(template_html, variables, template_name, category)
    return {"rendered_html": rendered, "title": template_name, "category": category}


def brand_document_html(body_html: str, variables: dict[str, str], title: str, category: str) -> str:
    category = (category or "").lower().strip()
    if category not in {"ordonnance", "bilan", "certificat", "rapport", "courrier"}:
        return body_html
    lower_body = (body_html or "").lower()
    if is_standalone_print_document(body_html) or "width:210mm" in lower_body or "max-width:700px" in lower_body or "data-template-layout=\"full-page\"" in lower_body:
        return body_html

    logo = variables.get("clinic_logo_data_url", "")
    logo_html = f'<img src="{html.escape(logo, quote=True)}" alt="Logo" style="width:46px;height:46px;object-fit:contain;" />' if logo else ""
    clinic_name = html.escape(variables.get("clinic_name", "Cabinet de Cardiologie"))
    doctor_name = html.escape(variables.get("doctor_name", "Dr"))
    specialty = html.escape(variables.get("doctor_specialty", "Cardiologie"))
    order_number = html.escape(variables.get("doctor_order_number", ""))
    phone = html.escape(variables.get("doctor_phone", ""))
    email = html.escape(variables.get("doctor_email", ""))
    address = html.escape(variables.get("doctor_address", ""))
    date_today = html.escape(variables.get("date_today", datetime.now().strftime("%d/%m/%Y")))
    patient_name = html.escape(variables.get("patient_name", ""))
    patient_first_name = html.escape(variables.get("patient_first_name", ""))
    patient_birth_date = html.escape(variables.get("patient_birth_date", ""))
    patient_age = html.escape(variables.get("patient_age", ""))

    header_right = "<br/>".join([part for part in [clinic_name, address, phone, email] if part])
    patient_block = f"<strong>Patient:</strong> {patient_name} {patient_first_name}<br/><strong>Ne(e) le:</strong> {patient_birth_date or 'N/A'} | <strong>Age:</strong> {patient_age or 'N/A'} ans"
    fallback_titles = {
        "ordonnance": "ORDONNANCE",
        "bilan": "DEMANDE D'EXAMENS COMPLEMENTAIRES",
        "certificat": "CERTIFICAT MEDICAL",
        "rapport": "COMPTE RENDU",
        "courrier": "COURRIER",
    }
    title_text = html.escape(title or fallback_titles.get(category, "DOCUMENT"))

    return f"""
<div style="width:100%; min-height:194mm; margin:0; box-sizing:border-box; background:#fff; color:#0f172a; font-family: Arial, Helvetica, sans-serif;">
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; padding-bottom:9px; border-bottom:2px solid #101828;">
        <div style="display:flex; align-items:flex-start; gap:8px; min-width:0;">
            {logo_html}
            <div style="line-height:1.35;">
                <div style="font-size:12px; font-weight:700;">{clinic_name}</div>
                <div style="font-size:11px; font-weight:700;">{doctor_name} - {specialty}</div>
                {f'<div style="font-size:9px;">NÂ° Ordre: {order_number}</div>' if order_number else ''}
            </div>
        </div>
        <div style="text-align:right; font-size:9.5px; line-height:1.35; white-space:pre-line;">
            <div style="font-weight:700;">{date_today}</div>
            <div>{header_right}</div>
        </div>
    </div>
    <div style="margin-top:10px; text-align:center;">
        <div style="display:inline-block; min-width:230px; padding:6px 12px; border:2px solid #101828; font-size:15px; font-weight:800; letter-spacing:.5px; line-height:1.25;">
            {title_text}
        </div>
    </div>
    <div style="margin-top:10px; padding:8px 10px; border:1px solid #cbd5e1; background:#f8fafc; font-size:10px; line-height:1.5;">
        {patient_block}
    </div>
    <div style="margin-top:12px; min-height:114mm; font-size:11px; line-height:1.65;">
        {body_html}
    </div>
    <div style="margin-top:12px; border-top:1px solid #cbd5e1; padding-top:7px; font-size:9px; color:#475569; text-align:center; line-height:1.45;">
        <div>Document Ã©tabli au cabinet. La validation mÃ©dicale, la signature et le cachet restent sous la responsabilitÃ© du mÃ©decin.</div>
        <div>{phone + (' | ' if phone and email else '') + email if (phone or email) else ''}</div>
    </div>
</div>
"""


@app.get("/api/generated-documents/{doc_id}")
def get_generated_document(doc_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM generated_documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document introuvable")
    return {"document": dict(row)}


@app.put("/api/generated-documents/{doc_id}")
def update_generated_document(doc_id: int, payload: GeneratedDocumentUpdateIn) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("SELECT * FROM generated_documents WHERE id = ?", (doc_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Document introuvable")
        title = (payload.title or row["title"] or "Document").strip()
        body_html = payload.body_html if payload.body_html is not None else (row["body_html"] or "")
        rendered_text = payload.rendered_text if payload.rendered_text is not None else body_html
        conn.execute(
            """UPDATE generated_documents
               SET title=?, body_html=?, rendered_text=?, pdf_path=NULL
               WHERE id=?""",
            (title, body_html, rendered_text, doc_id),
        )
    audit("update", "generated_documents", doc_id, title)
    return {"id": doc_id, "ok": True, "title": title}


def printable_document_page(title: str, rendered_html: str) -> str:
    if is_standalone_print_document(rendered_html):
        return rendered_html
    safe_title = html.escape(title or "Document")
    sheet_class = "sheet sheet--full-page" if is_full_page_document(rendered_html) else "sheet"
    needs_signature = "sig-block" not in rendered_html and "Signature et Cachet" not in rendered_html
    needs_shell = "doc-shell" not in rendered_html
    signature_css = _document_signature_print_css() if needs_signature else ""
    shell_css = _document_print_shell_css() if needs_shell else ""
    signature_html = _document_signature_html() if needs_signature else ""
    return f"""<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{safe_title}</title>
  <style>
    @page {{ size: A5; margin: 0; }}
    body {{ margin: 0; font-family: Arial, Helvetica, sans-serif; background: #eef4fb; }}
    .toolbar {{ max-width: 148mm; margin: 24px auto 12px; display: flex; justify-content: flex-end; gap: 10px; }}
    .toolbar button {{ border: 0; border-radius: 999px; padding: 10px 18px; background: #2563eb; color: #fff; font-weight: 700; cursor: pointer; }}
    .toolbar button.secondary {{ background: #fff; color: #1e3a5f; border: 1px solid #cbd5e1; }}
    .sheet {{ width: 148mm; min-height: 210mm; margin: 0 auto 24px; box-sizing: border-box; background: #fff; box-shadow: 0 18px 40px rgba(15, 23, 42, .12); padding: 8mm; }}
    .sheet--full-page {{ padding: 0; overflow: hidden; }}
    {shell_css}
    {signature_css}
    @media print {{
      body {{ background: #fff; }}
      .toolbar {{ display: none; }}
      .sheet {{ margin: 0 auto; box-shadow: none; }}
    }}
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="secondary" onclick="window.close()">Fermer</button>
    <button onclick="window.print()">Imprimer</button>
  </div>
  <div class="{sheet_class}">{rendered_html}</div>
  {signature_html}
</body>
</html>"""


@app.get("/api/patients/{patient_id}/generated-documents")
def list_patient_generated_documents(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM generated_documents WHERE patient_id = ? ORDER BY created_at DESC",
            (patient_id,),
        ).fetchall())
    return {"rows": rows}


@app.get("/api/generated-documents/{doc_id}/pdf")
def generated_document_pdf(doc_id: int) -> FileResponse:
    """Generate PDF from a rendered document using reportlab."""
    if canvas is None or A4 is None:
        raise HTTPException(status_code=503, detail="reportlab non installe")
    with connect() as conn:
        row = conn.execute(
            """SELECT gd.*, p.nom, p.prenom, p.age, p.code, p.date_naissance, p.sexe
               FROM generated_documents gd JOIN patients p ON p.id = gd.patient_id
               WHERE gd.id = ?""",
            (doc_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document introuvable")
    patient = {
        "nom": row["nom"] or "",
        "prenom": row["prenom"] or "",
    }
    if is_sport_dispense_document(row):
        pdf_path = build_sport_dispense_certificate_pdf(row, doc_id)
        with connect() as conn:
            conn.execute("UPDATE generated_documents SET pdf_path = ? WHERE id = ?", (str(pdf_path), doc_id))
        return FileResponse(pdf_path, media_type="application/pdf", filename=_pdf_filename(patient, "CER"))
    pdf_path = DATA / f"document_{doc_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4
    margin_x = 50

    settings = get_all_settings()
    patient = {
        "nom": row["nom"], "prenom": row["prenom"], "age": row["age"],
        "date_naissance": row["date_naissance"], "telephone": "",
    }
    title_raw = (row["title"] or "Document MÃ©dical").strip()
    title_lines = [title_raw[:60]]
    body_y = _draw_clinic_letterhead(c, width, height, settings, patient, title_lines)

    # Strip HTML tags for plain-text PDF rendering
    text = re.sub(r"<[^>]+>", "\n", row["rendered_text"] or row["body_html"] or "")
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    y = body_y
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica", 11)
    for line in text.split("\n"):
        line = line.strip()
        if not line:
            y -= 10
            continue
        if y < 160:
            _draw_clinic_footer(c, width)
            c.showPage()
            body_y = _draw_clinic_letterhead(c, width, height, settings, patient, title_lines)
            y = body_y
            c.setFont("Helvetica", 11)
        c.drawString(margin_x, y, line[:100])
        y -= 16
    _draw_clinic_footer(c, width)
    c.save()
    # Save path back
    with connect() as conn:
        conn.execute("UPDATE generated_documents SET pdf_path = ? WHERE id = ?", (str(pdf_path), doc_id))
    patient = {
        "nom": row["nom"] or "",
        "prenom": row["prenom"] or "",
    }
    return FileResponse(pdf_path, media_type="application/pdf", filename=_pdf_filename(patient, "CER"))


@app.post("/api/generated-documents/{doc_id}/preview")
def preview_document(doc_id: int, payload: GenerateDocumentIn | None = None) -> dict[str, Any]:
    """Return rendered HTML for preview."""
    with connect() as conn:
        row = conn.execute("SELECT * FROM generated_documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document introuvable")
    return {"rendered_html": row["rendered_text"] or row["body_html"]}


@app.get("/api/generated-documents/{doc_id}/printable", response_class=HTMLResponse)
def printable_generated_document(doc_id: int) -> str:
    with connect() as conn:
        row = conn.execute("SELECT * FROM generated_documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document introuvable")
    return printable_document_page(row["title"] or "Document", row["rendered_text"] or row["body_html"] or "")


# =====================================================================
# BDPM IMPORT (French public medicine database)
# =====================================================================


def _parse_bdpm_cis(text: str) -> dict[str, dict]:
    """CIS_bdpm.txt â†’ {cis: {brand_name, form, route, status, laboratory}}"""
    entries: dict[str, dict] = {}
    for line in text.strip().split("\n"):
        parts = line.split("\t")
        if len(parts) < 4:
            continue
        cis = parts[0].strip()
        if not cis:
            continue
        entries[cis] = {
            "brand_name": parts[1].strip() if len(parts) > 1 else "",
            "form": parts[2].strip() if len(parts) > 2 else "",
            "route": parts[3].strip() if len(parts) > 3 else "",
            "marketing_status": parts[6].strip() if len(parts) > 6 else "",
            "laboratory": parts[10].strip() if len(parts) > 10 else "",
        }
    return entries


def _parse_bdpm_compo(text: str) -> dict[str, list[dict]]:
    """CIS_COMPO_bdpm.txt â†’ {cis: [{substance, dosage}, ...]}"""
    out: dict[str, list[dict]] = {}
    for line in text.strip().split("\n"):
        parts = line.split("\t")
        if len(parts) < 5:
            continue
        cis = parts[0].strip()
        substance = parts[3].strip() if len(parts) > 3 else ""
        dosage = parts[4].strip() if len(parts) > 4 else ""
        if not cis or not substance:
            continue
        out.setdefault(cis, []).append({"substance": substance, "dosage": dosage})
    return out


@app.post("/api/medicines/import-bdpm")
def import_bdpm_from_upload(
    file: UploadFile | None = File(None),
) -> dict[str, Any]:
    """Import BDPM dataset into medicines_db.

    Accepts EITHER:
    - A single CIS_bdpm.txt (tab-separated)
    - A ZIP archive containing CIS_bdpm.txt + CIS_COMPO_bdpm.txt (recommended â€” adds DCI/dosage)

    Safe merge: uses CIS as unique key, updates existing rows without breaking prescriptions.
    """
    if not file:
        raise HTTPException(status_code=400, detail="Fichier BDPM requis (CIS_bdpm.txt ou .zip)")

    import zipfile, io
    raw = file.file.read()
    cis_text = ""
    compo_text = ""

    # Detect ZIP by magic bytes
    if raw[:2] == b"PK":
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                for name in zf.namelist():
                    lower = name.lower()
                    if lower.endswith("cis_bdpm.txt") or lower == "cis_bdpm.txt":
                        cis_text = zf.read(name).decode("utf-8", errors="replace")
                    elif "compo" in lower and lower.endswith(".txt"):
                        compo_text = zf.read(name).decode("utf-8", errors="replace")
        except zipfile.BadZipFile:
            raise HTTPException(status_code=400, detail="Archive ZIP invalide")
    else:
        cis_text = raw.decode("utf-8", errors="replace")

    if not cis_text:
        raise HTTPException(status_code=400, detail="CIS_bdpm.txt introuvable dans le fichier")

    cis_entries = _parse_bdpm_cis(cis_text)
    compo_entries = _parse_bdpm_compo(compo_text) if compo_text else {}

    imported = 0
    updated = 0
    with connect() as conn:
        for cis, base in cis_entries.items():
            # Derive DCI + active substance from composition data when available
            subs = compo_entries.get(cis, [])
            dci = ", ".join(s["substance"] for s in subs) if subs else ""
            dosage_strength = ", ".join(f'{s["substance"]} {s["dosage"]}'.strip() for s in subs) if subs else ""

            # Fallback: parse from the commercial name
            if not dci and base["brand_name"]:
                name = base["brand_name"]
                # BDPM commercial names often end with ", <form> <strength>"
                # Use the first word as a heuristic DCI
                first_word = name.split(",")[0].split(" ")[0].strip()
                if len(first_word) > 2:
                    dci = first_word.title()

            existing = conn.execute("SELECT id FROM medicines_db WHERE cis_code = ?", (cis,)).fetchone()
            if existing:
                conn.execute(
                    """UPDATE medicines_db SET
                       brand_name = COALESCE(NULLIF(?, ''), brand_name),
                       dci = COALESCE(NULLIF(?, ''), dci),
                       active_substance = COALESCE(NULLIF(?, ''), active_substance),
                       form = COALESCE(NULLIF(?, ''), form),
                       route = COALESCE(NULLIF(?, ''), route),
                       dosage_strength = COALESCE(NULLIF(?, ''), dosage_strength),
                       marketing_status = COALESCE(NULLIF(?, ''), marketing_status),
                       laboratory = COALESCE(NULLIF(?, ''), laboratory),
                       source = 'bdpm',
                       last_updated = ?
                       WHERE cis_code = ?""",
                    (
                        base["brand_name"], dci, dci, base["form"], base["route"],
                        dosage_strength, base["marketing_status"], base["laboratory"],
                        now_iso(), cis,
                    ),
                )
                updated += 1
            else:
                conn.execute(
                    """INSERT INTO medicines_db
                       (cis_code, brand_name, dci, active_substance, form, route,
                        dosage_strength, marketing_status, laboratory, source)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'bdpm')""",
                    (
                        cis, base["brand_name"], dci, dci, base["form"], base["route"],
                        dosage_strength, base["marketing_status"], base["laboratory"],
                    ),
                )
                imported += 1

            # Persist individual substances in the normalized table (deduped)
            if subs:
                med_row = conn.execute("SELECT id FROM medicines_db WHERE cis_code = ?", (cis,)).fetchone()
                if med_row:
                    med_id = med_row["id"]
                    conn.execute("DELETE FROM medicine_substances WHERE medicine_id = ?", (med_id,))
                    for s in subs:
                        conn.execute(
                            "INSERT INTO medicine_substances (medicine_id, substance_name, dosage) VALUES (?, ?, ?)",
                            (med_id, s["substance"], s["dosage"]),
                        )

        set_setting("MEDICINE_LAST_SYNC", now_iso())
        rebuild_medicines_fts(conn)

    audit("import", "medicines_db", None, f"BDPM import: {imported} nouveaux, {updated} mis Ã  jour")
    return {
        "ok": True,
        "imported": imported,
        "updated": updated,
        "total_cis": len(cis_entries),
        "with_composition": len(compo_entries),
    }


@app.post("/api/medicines/auto-download-bdpm")
def auto_download_bdpm() -> dict[str, Any]:
    """One-click: download the latest BDPM files from the official public French drug database,
    then import them. Requires internet. No API key. ~15,000 medications."""
    import urllib.request
    BASE_URL = "https://base-donnees-publique.medicaments.gouv.fr/telechargement.php"
    # Official public exports â€” both files are plain TXT, UTF-8, tab-separated
    urls = {
        "cis": f"{BASE_URL}?fichier=CIS_bdpm.txt",
        "compo": f"{BASE_URL}?fichier=CIS_COMPO_bdpm.txt",
    }
    try:
        req_cis = urllib.request.Request(urls["cis"], headers={"User-Agent": "MediSmartPro/1.0"})
        cis_text = urllib.request.urlopen(req_cis, timeout=60).read().decode("utf-8", errors="replace")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"TÃ©lÃ©chargement BDPM CIS Ã©chouÃ©: {e}")
    try:
        req_compo = urllib.request.Request(urls["compo"], headers={"User-Agent": "MediSmartPro/1.0"})
        compo_text = urllib.request.urlopen(req_compo, timeout=60).read().decode("utf-8", errors="replace")
    except Exception:
        compo_text = ""  # non-fatal â€” we can still import CIS alone

    cis_entries = _parse_bdpm_cis(cis_text)
    compo_entries = _parse_bdpm_compo(compo_text) if compo_text else {}

    if not cis_entries:
        raise HTTPException(status_code=502, detail="Fichier BDPM vide ou invalide")

    imported = 0
    updated = 0
    with connect() as conn:
        for cis, base in cis_entries.items():
            subs = compo_entries.get(cis, [])
            dci = ", ".join(s["substance"] for s in subs) if subs else ""
            dosage_strength = ", ".join(f'{s["substance"]} {s["dosage"]}'.strip() for s in subs) if subs else ""
            if not dci and base["brand_name"]:
                first_word = base["brand_name"].split(",")[0].split(" ")[0].strip()
                if len(first_word) > 2:
                    dci = first_word.title()

            existing = conn.execute("SELECT id FROM medicines_db WHERE cis_code = ?", (cis,)).fetchone()
            if existing:
                conn.execute(
                    """UPDATE medicines_db SET
                       brand_name = COALESCE(NULLIF(?, ''), brand_name),
                       dci = COALESCE(NULLIF(?, ''), dci),
                       active_substance = COALESCE(NULLIF(?, ''), active_substance),
                       form = COALESCE(NULLIF(?, ''), form),
                       route = COALESCE(NULLIF(?, ''), route),
                       dosage_strength = COALESCE(NULLIF(?, ''), dosage_strength),
                       marketing_status = COALESCE(NULLIF(?, ''), marketing_status),
                       laboratory = COALESCE(NULLIF(?, ''), laboratory),
                       source = 'bdpm',
                       last_updated = ?
                       WHERE cis_code = ?""",
                    (base["brand_name"], dci, dci, base["form"], base["route"],
                     dosage_strength, base["marketing_status"], base["laboratory"],
                     now_iso(), cis),
                )
                updated += 1
            else:
                conn.execute(
                    """INSERT INTO medicines_db
                       (cis_code, brand_name, dci, active_substance, form, route,
                        dosage_strength, marketing_status, laboratory, source)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'bdpm')""",
                    (cis, base["brand_name"], dci, dci, base["form"], base["route"],
                     dosage_strength, base["marketing_status"], base["laboratory"]),
                )
                imported += 1
        set_setting("MEDICINE_LAST_SYNC", now_iso())
        rebuild_medicines_fts(conn)

    audit("import", "medicines_db", None, f"BDPM auto-download: {imported} nouveaux, {updated} mis Ã  jour")
    return {
        "ok": True,
        "imported": imported,
        "updated": updated,
        "total_cis": len(cis_entries),
        "with_composition": len(compo_entries),
        "source": "auto-download",
    }


# =====================================================================
# JSON / CSV BULK IMPORT (custom datasets: Algerian, hospital, etc.)
# =====================================================================

@app.post("/api/medicines/import-bulk")
def import_medicines_bulk(
    file: UploadFile = File(...),
    format_hint: str = Form("auto"),  # "json", "csv", "auto"
) -> dict[str, Any]:
    """Import a JSON or CSV file containing medications into medicines_db.

    JSON format (array of objects):
    [
      {
        "brand_name": "Doliprane",
        "dci": "Paracetamol",
        "dosage_strength": "500 mg",
        "form": "comprimÃ©",
        "route": "orale",
        "indications": "Douleur, FiÃ¨vre",
        "laboratory": "Sanofi",
        "atc_code": "N02BE01"
      }
    ]

    CSV format (header row required):
    brand_name,dci,dosage_strength,form,route,indications,laboratory

    Deduplication: existing entries matched by (brand_name, dosage_strength, form) are updated.
    """
    import csv as csv_mod
    raw = file.file.read()
    text = raw.decode("utf-8-sig", errors="replace")

    # Auto-detect format
    fmt = format_hint
    if fmt == "auto":
        fmt = "json" if text.strip().startswith(("[", "{")) else "csv"

    meds: list[dict[str, Any]] = []
    if fmt == "json":
        try:
            data = json.loads(text)
            meds = data if isinstance(data, list) else [data]
        except json.JSONDecodeError as e:
            raise HTTPException(status_code=400, detail=f"JSON invalide: {e}")
    else:
        reader = csv_mod.DictReader(text.splitlines())
        meds = list(reader)

    if not meds:
        raise HTTPException(status_code=400, detail="Aucun mÃ©dicament trouvÃ© dans le fichier")

    imported = 0
    updated = 0
    skipped = 0
    errors = []

    with connect() as conn:
        for i, med in enumerate(meds):
            brand = str(med.get("brand_name", med.get("brand", ""))).strip()
            if not brand:
                skipped += 1
                continue

            dci = str(med.get("dci", med.get("generic_name", med.get("active_substance", "")))).strip()
            dosage = str(med.get("dosage_strength", med.get("dosage", med.get("strength", "")))).strip()
            form = str(med.get("form", med.get("dosage_form", ""))).strip()
            route = str(med.get("route", "")).strip()
            indications = str(med.get("indications", "")).strip()
            laboratory = str(med.get("laboratory", med.get("brand", ""))).strip()
            atc = str(med.get("atc_code", "")).strip()
            cis = str(med.get("cis_code", "")).strip()
            cip = str(med.get("cip_code", "")).strip()
            contraindications = str(med.get("contraindications", "")).strip()
            interactions = str(med.get("interactions", "")).strip()
            pregnancy = str(med.get("pregnancy_warnings", "")).strip()
            breastfeeding = str(med.get("breastfeeding_warnings", "")).strip()
            renal = str(med.get("renal_precautions", "")).strip()
            hepatic = str(med.get("hepatic_precautions", "")).strip()

            # Deduplication key: brand + dosage + form
            dup = conn.execute(
                """SELECT id FROM medicines_db
                   WHERE lower(brand_name) = lower(?)
                     AND lower(COALESCE(dosage_strength, '')) = lower(?)
                     AND lower(COALESCE(form, '')) = lower(?)""",
                (brand, dosage, form),
            ).fetchone()

            try:
                if dup:
                    conn.execute(
                        """UPDATE medicines_db SET
                           dci = COALESCE(NULLIF(?, ''), dci),
                           active_substance = COALESCE(NULLIF(?, ''), active_substance),
                           form = COALESCE(NULLIF(?, ''), form),
                           route = COALESCE(NULLIF(?, ''), route),
                           dosage_strength = COALESCE(NULLIF(?, ''), dosage_strength),
                           indications = COALESCE(NULLIF(?, ''), indications),
                           contraindications = COALESCE(NULLIF(?, ''), contraindications),
                           interactions = COALESCE(NULLIF(?, ''), interactions),
                           pregnancy_warnings = COALESCE(NULLIF(?, ''), pregnancy_warnings),
                           breastfeeding_warnings = COALESCE(NULLIF(?, ''), breastfeeding_warnings),
                           renal_precautions = COALESCE(NULLIF(?, ''), renal_precautions),
                           hepatic_precautions = COALESCE(NULLIF(?, ''), hepatic_precautions),
                           laboratory = COALESCE(NULLIF(?, ''), laboratory),
                           cis_code = COALESCE(NULLIF(?, ''), cis_code),
                           cip_code = COALESCE(NULLIF(?, ''), cip_code),
                           source = 'bulk-import',
                           last_updated = ?
                           WHERE id = ?""",
                        (
                            dci, dci, form, route, dosage, indications,
                            contraindications, interactions, pregnancy, breastfeeding,
                            renal, hepatic, laboratory, cis, cip,
                            now_iso(), dup["id"],
                        ),
                    )
                    updated += 1
                else:
                    conn.execute(
                        """INSERT INTO medicines_db
                           (brand_name, dci, active_substance, form, route, dosage_strength,
                            indications, contraindications, interactions, pregnancy_warnings,
                            breastfeeding_warnings, renal_precautions, hepatic_precautions,
                            laboratory, cis_code, cip_code, source)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bulk-import')""",
                        (
                            brand, dci, dci, form, route, dosage, indications,
                            contraindications, interactions, pregnancy, breastfeeding,
                            renal, hepatic, laboratory, cis, cip,
                        ),
                    )
                    imported += 1
            except Exception as e:
                errors.append({"row": i + 1, "brand": brand, "error": str(e)})

        # Rebuild FTS5 so new meds are searchable immediately
        rebuild_medicines_fts(conn)

    audit("import", "medicines_db", None, f"Bulk import: {imported} nouveaux, {updated} mis Ã  jour, {skipped} ignorÃ©s")
    return {
        "ok": True,
        "imported": imported,
        "updated": updated,
        "skipped": skipped,
        "errors": errors[:20],  # cap error list
        "total_in_file": len(meds),
    }


# =====================================================================
# VISIT TYPES / MOTIFS
# =====================================================================


@app.get("/api/visit-types")
def list_visit_types() -> dict[str, Any]:
    with connect() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM visit_types WHERE active=1 ORDER BY name").fetchall())
    return {"rows": rows}


@app.post("/api/visit-types", status_code=201)
def create_visit_type(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = payload.get("name", "").strip()
    price = float(payload.get("price", 0))
    if not name:
        raise HTTPException(status_code=400, detail="Nom requis")
    with connect() as conn:
        cur = conn.execute("INSERT OR IGNORE INTO visit_types (name, price) VALUES (?, ?)", (name, price))
    return {"id": cur.lastrowid, "ok": True}


@app.put("/api/visit-types/{vt_id}")
def update_visit_type(vt_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE visit_types SET name=?, price=?, active=? WHERE id=?",
            (payload.get("name", ""), float(payload.get("price", 0)), int(payload.get("active", 1)), vt_id),
        )
    return {"ok": True}


# =====================================================================
# BILAN (LAB/EXAM ORDER) API
# =====================================================================


@app.post("/api/bilan-catalog")
def add_bilan_catalog_item(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Manually add a new exam to the bilan catalog."""
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="name is required")
    category = (payload.get("category") or "Autre").strip()
    with connect() as conn:
        existing = conn.execute("SELECT id FROM bilan_catalog WHERE lower(name)=lower(?)", (name,)).fetchone()
        if existing:
            return {"id": existing["id"], "created": False}
        cursor = conn.execute(
            "INSERT INTO bilan_catalog (name, category, active, sort_order) VALUES (?, ?, 1, 999)",
            (name, category),
        )
        conn.commit()
        return {"id": cursor.lastrowid, "created": True, "name": name, "category": category}


@app.get("/api/bilan-catalog")
def list_bilan_catalog(category: str = "", q: str = "") -> dict[str, Any]:
    """Return bilan catalog, optionally filtered by category or search."""
    with connect() as conn:
        if category and q:
            rows = rows_to_dicts(conn.execute(
                "SELECT * FROM bilan_catalog WHERE active=1 AND category=? AND lower(name) LIKE ? ORDER BY sort_order, name",
                (category, f"%{q.lower()}%"),
            ).fetchall())
        elif category:
            rows = rows_to_dicts(conn.execute(
                "SELECT * FROM bilan_catalog WHERE active=1 AND category=? ORDER BY sort_order, name",
                (category,),
            ).fetchall())
        elif q:
            rows = rows_to_dicts(conn.execute(
                "SELECT * FROM bilan_catalog WHERE active=1 AND lower(name) LIKE ? ORDER BY sort_order, name",
                (f"%{q.lower()}%",),
            ).fetchall())
        else:
            rows = rows_to_dicts(conn.execute(
                "SELECT * FROM bilan_catalog WHERE active=1 ORDER BY category, sort_order, name"
            ).fetchall())
        cats = [r["category"] for r in conn.execute(
            "SELECT DISTINCT category FROM bilan_catalog WHERE active=1 ORDER BY category"
        ).fetchall()]
    return {"rows": rows, "categories": cats}


@app.post("/api/patients/{patient_id}/bilans", status_code=201)
def create_bilan(patient_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Create a new bilan (exam order) for a patient with selected exam items."""
    items = payload.get("items", [])  # list of {catalog_id, custom_name}
    note = payload.get("doctor_note", "")
    visit_id = payload.get("visit_id")
    date = payload.get("requested_date", now_iso())

    with connect() as conn:
        p = conn.execute("SELECT id FROM patients WHERE id=?", (patient_id,)).fetchone()
        if not p:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        cur = conn.execute(
            "INSERT INTO bilans (patient_id, visit_id, requested_date, doctor_note) VALUES (?,?,?,?)",
            (patient_id, visit_id, date, note),
        )
        bilan_id = cur.lastrowid
        for it in items:
            conn.execute(
                "INSERT INTO bilan_items (bilan_id, catalog_id, custom_name) VALUES (?,?,?)",
                (bilan_id, it.get("catalog_id"), it.get("custom_name", "")),
            )
    audit("create", "bilans", bilan_id, f"Bilan crÃ©Ã© pour patient {patient_id}")
    return {"id": bilan_id, "ok": True}


@app.get("/api/patients/{patient_id}/prescriptions")
def list_patient_prescriptions(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        prescriptions = rows_to_dicts(conn.execute(
            "SELECT * FROM prescriptions WHERE patient_id=? ORDER BY created_at DESC",
            (patient_id,),
        ).fetchall())
        for p in prescriptions:
            p["items"] = rows_to_dicts(conn.execute(
                "SELECT * FROM prescription_items WHERE prescription_id=? ORDER BY sort_order",
                (p["id"],),
            ).fetchall())
    return {"rows": prescriptions}


@app.get("/api/patients/{patient_id}/bilans")
def list_bilans(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        bilans = rows_to_dicts(conn.execute(
            "SELECT * FROM bilans WHERE patient_id=? ORDER BY requested_date DESC",
            (patient_id,),
        ).fetchall())
        for b in bilans:
            b["items"] = rows_to_dicts(conn.execute(
                """SELECT bi.*, bc.name AS catalog_name, bc.category
                   FROM bilan_items bi
                   LEFT JOIN bilan_catalog bc ON bc.id = bi.catalog_id
                   WHERE bi.bilan_id = ?
                   ORDER BY bi.id""",
                (b["id"],),
            ).fetchall())
    return {"rows": bilans}


@app.put("/api/bilans/{bilan_id}")
def update_bilan(bilan_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        existing = conn.execute("SELECT id FROM bilans WHERE id=?", (bilan_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Bilan introuvable")
        requested_date = payload.get("requested_date")
        conn.execute(
            """UPDATE bilans
               SET doctor_note=?,
                   status=?,
                   requested_date=COALESCE(?, requested_date),
                   updated_at=?
               WHERE id=?""",
            (payload.get("doctor_note", ""), payload.get("status", "requested"), requested_date, now_iso(), bilan_id),
        )
        if "items" in payload:
            submitted = payload.get("items") or []
            existing_ids = {
                int(row["id"])
                for row in conn.execute("SELECT id FROM bilan_items WHERE bilan_id=?", (bilan_id,)).fetchall()
            }
            kept_ids: set[int] = set()
            for item in submitted:
                name = str(item.get("custom_name") or item.get("name") or item.get("catalog_name") or "").strip()
                catalog_id = item.get("catalog_id") or None
                if not name and not catalog_id:
                    continue
                item_id = item.get("id")
                try:
                    item_id = int(item_id) if item_id not in (None, "") else None
                except (TypeError, ValueError):
                    item_id = None
                values = (
                    catalog_id,
                    name if not catalog_id else (item.get("custom_name") or ""),
                    item.get("result", "") or "",
                    item.get("result_date", "") or "",
                    item.get("unit", "") or "",
                    item.get("reference_range", "") or "",
                    item.get("status", "pending") or "pending",
                )
                if item_id and item_id in existing_ids:
                    conn.execute(
                        """UPDATE bilan_items
                           SET catalog_id=?, custom_name=?, result=?, result_date=?,
                               unit=?, reference_range=?, status=?
                           WHERE id=? AND bilan_id=?""",
                        (*values, item_id, bilan_id),
                    )
                    kept_ids.add(item_id)
                else:
                    cur = conn.execute(
                        """INSERT INTO bilan_items
                           (bilan_id, catalog_id, custom_name, result, result_date, unit, reference_range, status)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                        (bilan_id, *values),
                    )
                    kept_ids.add(cur.lastrowid)
            for item_id in existing_ids - kept_ids:
                conn.execute("DELETE FROM bilan_items WHERE id=? AND bilan_id=?", (item_id, bilan_id))
    audit("update", "bilans", bilan_id, "Bilan modifie")
    return {"ok": True}


@app.put("/api/bilan-items/{item_id}/result")
def update_bilan_item_result(item_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE bilan_items SET result=?, result_date=?, unit=?, reference_range=?, status=? WHERE id=?",
            (
                payload.get("result", ""),
                payload.get("result_date", now_iso()),
                payload.get("unit", ""),
                payload.get("reference_range", ""),
                payload.get("status", "done"),
                item_id,
            ),
        )
    return {"ok": True}


@app.delete("/api/bilans/{bilan_id}")
def delete_bilan(bilan_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM bilans WHERE id=?", (bilan_id,))
    return {"ok": True}


@app.get("/api/bilans/{bilan_id}/print")
def print_bilan(bilan_id: int) -> dict[str, Any]:
    """Return bilan data + doctor header (JSON) for client-side rendering."""
    with connect() as conn:
        bilan = conn.execute(
            """SELECT b.*, p.nom, p.prenom, p.date_naissance, p.sexe, p.telephone, p.age
               FROM bilans b JOIN patients p ON p.id = b.patient_id
               WHERE b.id=?""",
            (bilan_id,),
        ).fetchone()
        if not bilan:
            raise HTTPException(status_code=404, detail="Bilan introuvable")
        items = rows_to_dicts(conn.execute(
            """SELECT bi.*, bc.name AS catalog_name, bc.category
               FROM bilan_items bi
               LEFT JOIN bilan_catalog bc ON bc.id = bi.catalog_id
               WHERE bi.bilan_id = ? ORDER BY bc.category, bi.id""",
            (bilan_id,),
        ).fetchall())
        s = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM app_settings").fetchall()}
    doctor = {
        "name": s.get("DOCTOR_NAME", ""),
        "specialty": s.get("DOCTOR_SPECIALTY", ""),
        "order_number": s.get("DOCTOR_ORDER_NUMBER", ""),
        "phone": s.get("DOCTOR_PHONE", "") or s.get("CABINET_PHONE", ""),
        "address": s.get("DOCTOR_ADDRESS", "") or s.get("CABINET_ADDRESS", ""),
        "clinic_name": s.get("CLINIC_NAME", "") or s.get("CABINET_NAME", ""),
        "clinic_city": s.get("CLINIC_CITY", ""),
        "logo_b64": s.get("DOCTOR_LOGO_B64", ""),
    }
    return {"bilan": dict(bilan), "items": items, "doctor": doctor}


@app.get("/api/bilans/{bilan_id}/preview", response_class=HTMLResponse)
def preview_bilan_html(bilan_id: int) -> HTMLResponse:
    """Return a fully self-contained printable HTML page for the bilan (like ordonnance preview)."""
    with connect() as conn:
        bilan = conn.execute(
            """SELECT b.*, p.nom, p.prenom, p.date_naissance, p.sexe, p.telephone, p.age,
                      p.code, p.adresse, p.profession, p.allergies, p.maladies, p.antecedents
               FROM bilans b JOIN patients p ON p.id = b.patient_id WHERE b.id=?""",
            (bilan_id,),
        ).fetchone()
        if not bilan:
            raise HTTPException(status_code=404, detail="Bilan introuvable")
        items = rows_to_dicts(conn.execute(
            """SELECT bi.*, bc.name AS catalog_name, bc.category
               FROM bilan_items bi
               LEFT JOIN bilan_catalog bc ON bc.id = bi.catalog_id
               WHERE bi.bilan_id = ? ORDER BY bc.category, bi.id""",
            (bilan_id,),
        ).fetchall())
        s = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM app_settings").fetchall()}
        try:
            templated = render_saved_category_template(
                conn,
                "bilan",
                dict(bilan),
                bilan_template_extra(bilan, items),
                "Bilan",
            )
            if templated:
                return HTMLResponse(content=templated)
        except Exception:
            pass

    b = dict(bilan)
    doc_name = s.get("DOCTOR_NAME", "Dr. MÃ©decin")
    doc_spec = s.get("DOCTOR_SPECIALTY", "")
    doc_num = s.get("DOCTOR_ORDER_NUMBER", "")
    doc_phone = s.get("DOCTOR_PHONE", "") or s.get("CABINET_PHONE", "")
    doc_addr = s.get("DOCTOR_ADDRESS", "") or s.get("CABINET_ADDRESS", "")
    clinic = s.get("CLINIC_NAME", "") or s.get("CABINET_NAME", "")
    city = s.get("CLINIC_CITY", "")
    logo_b64 = s.get("DOCTOR_LOGO_B64", "")

    import html as ht
    today = datetime.now().strftime("%d/%m/%Y")
    pat_name = ht.escape(f"{b.get('nom','').upper()} {b.get('prenom','')}")
    pat_dob = ht.escape(str(b.get("date_naissance", "") or "")[:10])
    pat_age = ht.escape(str(b.get("age", "") or ""))
    pat_sex = ht.escape(str(b.get("sexe", "") or ""))

    # Group items by category
    by_cat: dict[str, list[str]] = {}
    for it in items:
        cat = it.get("category") or "Autre"
        name = ht.escape(it.get("catalog_name") or it.get("custom_name") or "")
        by_cat.setdefault(cat, []).append(name)

    cat_colors = {"Biologie": "#1d4ed8", "Radiologie": "#7c3aed", "Autre": "#059669"}
    cat_html = ""
    for cat, names in by_cat.items():
        color = cat_colors.get(cat, "#374151")
        items_html = "".join(f"<li>{n}</li>" for n in names)
        cat_html += f"""
        <div class="cat-block">
          <div class="cat-title" style="color:{color};">{ht.escape(cat)}</div>
          <ul>{items_html}</ul>
        </div>"""

    note_html = ""
    if b.get("doctor_note"):
        note_html = f'<div class="note">Note: {ht.escape(str(b["doctor_note"]))}</div>'

    logo_html = ""
    if logo_b64:
        logo_html = f'<img src="{logo_b64}" style="max-height:70px;max-width:80px;object-fit:contain;" alt="logo"/>'

    doc_addr_full = doc_addr

    html_page = f"""<!DOCTYPE html>
<html lang="fr"><head>
<meta charset="utf-8">
<title>Bilan â€” {pat_name}</title>
<style>
  *{{box-sizing:border-box;margin:0;padding:0}}
  body{{font-family:'Times New Roman',serif;font-size:10.5pt;color:#111;background:#fff}}
  @page{{size:A5;margin:8mm 10mm}}
  .hdr-tbl{{width:100%;border-collapse:collapse;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:4px}}
  .hdr-tbl td{{vertical-align:top;padding:0 6px}}
  .hdr-left{{width:38%}}
  .hdr-center{{width:24%;text-align:center;vertical-align:middle}}
  .hdr-right{{width:38%;text-align:right}}
  .doc-name{{font-size:11.5pt;font-weight:bold;margin-bottom:1px}}
  .doc-spec{{font-size:9pt;font-weight:bold}}
  .doc-ordre{{font-size:8pt;margin-top:2px}}
  .hdr-right .rl{{font-size:9pt;margin:1px 0}}
  .sep{{border:none;border-top:2px solid #000;margin:6px 0 10px}}
  .title-line{{font-size:11pt;font-weight:700;text-align:center;margin:8px 0 6px;letter-spacing:.3px}}
  .cat-block{{margin-bottom:8px}}
  .cat-title{{font-size:9.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px;color:#374151}}
  ul{{list-style:none;padding-left:0}}
  li{{padding:2.5px 0 2.5px 16px;border-bottom:1px solid #f3f4f6;position:relative;font-size:10pt;page-break-inside:avoid;break-inside:avoid}}
  li::before{{content:"\\2610";position:absolute;left:0;color:#9ca3af}}
  .cat-block{{page-break-inside:auto;break-inside:auto}}
  .cat-title{{page-break-after:avoid;break-after:avoid}}
  .note{{margin-top:10px;font-size:9pt;color:#6b7280;border-top:1px dashed #d1d5db;padding-top:6px;page-break-inside:avoid;break-inside:avoid}}
  {_document_print_shell_css()}
  {_document_signature_print_css()}
  .no-print{{display:block;text-align:center;margin:16px 0}}
  .print-btn{{padding:8px 24px;background:#1d4ed8;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600}}
  @media print{{.no-print{{display:none!important}}}}
</style>
</head><body>

<table class="doc-shell">
<thead><tr><td>
<table class="hdr-tbl"><tr>
  <td class="hdr-left">
    <div class="doc-name">{ht.escape(doc_name)}</div>
    <div class="doc-spec">{ht.escape(doc_spec)}</div>
    {('<div class="doc-ordre">N&deg; d\'ordre des m&eacute;decins : ' + ht.escape(doc_num) + '</div>') if doc_num else ''}
  </td>
  <td class="hdr-center">{logo_html}</td>
  <td class="hdr-right">
    <div class="rl">Date&nbsp;: <strong>{today}</strong></div>
    <div class="rl">Nom&nbsp;: <strong>{ht.escape(b.get('nom','').upper())}</strong></div>
    <div class="rl">Pr&eacute;nom&nbsp;: <strong>{ht.escape(str(b.get('prenom','') or ''))}</strong></div>
    {('<div class="rl">Age&nbsp;: <strong>' + ht.escape(pat_age) + ' ans</strong></div>') if pat_age else ''}
    {('<div class="rl">N&eacute;(e) le&nbsp;: <strong>' + ht.escape(pat_dob) + '</strong></div>') if pat_dob and not pat_age else ''}
  </td>
</tr></table>
<hr class="sep"/>
<div class="title-line">Demande d&rsquo;examens compl&eacute;mentaires</div>
</td></tr></thead>
<tfoot><tr><td class="doc-shell__ftr">
  {('&#9990; ' + ht.escape(doc_phone) + ' &nbsp;&nbsp;') if doc_phone else ''}
  {('&#9993; ' + ht.escape(s.get('DOCTOR_EMAIL','') or '')) if s.get('DOCTOR_EMAIL') else ''}
  {('&nbsp;&nbsp;&#9492; ' + ht.escape(doc_addr_full)) if doc_addr_full else ''}
</td></tr></tfoot>
<tbody><tr><td class="doc-shell__body">
{cat_html}
{note_html}
{_document_signature_html()}
</td></tr></tbody>
</table>

<div class="no-print"><button class="print-btn" onclick="window.print()">&#128438; Imprimer / Enregistrer PDF</button></div>
</body></html>"""
    return HTMLResponse(content=html_page)


def build_a5_bilan_pdf(row: sqlite3.Row, bilan_id: int) -> FileResponse:
    """Build A5 bilan PDF with clinic letterhead, grouped exam items, and footer."""
    if canvas is None or A5 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    settings = get_all_settings()
    pdf_path = DATA / f"bilan_{bilan_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A5)
    width, height = A5
    margin_x = 50

    patient = {
        "nom": row["nom"] or "",
        "prenom": row["prenom"] or "",
        "age": row["age"] or "",
        "date_naissance": row["date_naissance"] or "",
        "telephone": row["telephone"] or "",
    }

    body_y = _draw_clinic_letterhead(c, width, height, settings, patient, ["Demande d'examens complementaires"])

    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica", 10)
    y = body_y
    line_height = 17
    footer_floor = 105

    def new_page() -> float:
        nonlocal y
        _draw_clinic_footer(c, width, include_city=False)
        c.showPage()
        y = _draw_clinic_letterhead(c, width, height, settings, patient, ["Demande d'examens complementaires"])
        c.setFont("Helvetica", 10)
        return y

    def draw_wrapped(text: str, x: float, y_pos: float, max_chars: int = 70) -> float:
        y_cur = y_pos
        for raw_line in str(text or "").splitlines() or [""]:
            words = raw_line.split()
            current = ""
            for word in words:
                candidate = f"{current} {word}".strip()
                if len(candidate) > max_chars and current:
                    if y_cur < footer_floor:
                        y_cur = new_page()
                    c.drawString(x, y_cur, current)
                    y_cur -= line_height
                    current = word
                else:
                    current = candidate
            if current:
                if y_cur < footer_floor:
                    y_cur = new_page()
                c.drawString(x, y_cur, current)
                y_cur -= line_height
            else:
                y_cur -= line_height
        return y_cur

    try:
        items = json.loads(row["items_json"] or "[]")
    except Exception:
        items = []

    # Group by category
    by_cat: dict[str, list[str]] = {}
    for it in items:
        cat = it.get("category") or "Autre"
        name = it.get("catalog_name") or it.get("custom_name") or ""
        by_cat.setdefault(cat, []).append(name)

    for cat, names in by_cat.items():
        if y < footer_floor + line_height + 4:
            y = new_page()
        c.setFont("Helvetica-Bold", 10)
        c.drawString(margin_x, y, cat.upper())
        y -= line_height + 2
        c.setFont("Helvetica", 10)
        for name in names:
            if y < footer_floor:
                y = new_page()
                c.setFont("Helvetica", 10)
            y = draw_wrapped(f"  - {name}", margin_x, y) - 2
        y -= 4

    if row["doctor_note"]:
        if y < footer_floor + line_height * 2:
            y = new_page()
        c.setFont("Helvetica-Bold", 10)
        c.drawString(margin_x, y, "Note:")
        y -= line_height
        c.setFont("Helvetica", 10)
        y = draw_wrapped(str(row["doctor_note"]), margin_x, y)

    _draw_clinic_footer(c, width, include_city=False)
    c.save()
    patient = {
        "nom": row["nom"] or "",
        "prenom": row["prenom"] or "",
    }
    return FileResponse(pdf_path, media_type="application/pdf", filename=_pdf_filename(patient, "BIL"))


@app.get("/api/bilans/{bilan_id}/pdf")
def bilan_pdf(bilan_id: int) -> FileResponse:
    """Return a generated A5 PDF for the bilan."""
    with connect() as conn:
        row = conn.execute(
            """SELECT b.*, p.nom, p.prenom, p.age, p.code, p.date_naissance, p.telephone,
                      (SELECT json_group_array(json_object('catalog_name', bc.name, 'custom_name', bi.custom_name, 'category', bc.category))
                       FROM bilan_items bi LEFT JOIN bilan_catalog bc ON bc.id = bi.catalog_id WHERE bi.bilan_id = b.id) AS items_json
               FROM bilans b JOIN patients p ON p.id = b.patient_id WHERE b.id=?""",
            (bilan_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Bilan introuvable")
    return build_a5_bilan_pdf(row, bilan_id)


# =====================================================================
# PATIENT MEDICAL SCORES API
# =====================================================================


class PatientScoreCreate(BaseModel):
    score_code: str
    score_version: str = "1.0"
    inputs: dict[str, Any]
    visit_id: int | None = None
    notes: str | None = None
    # Client-sent result fields are accepted but ignored on persistence.
    # Documented here for parity with the OpenAPI surface; the server
    # recomputes from `inputs` and persists its own values.
    result_value: float | None = None
    result_label: str | None = None
    risk_level: str | None = None
    risk_label: str | None = None


class PatientScoreOut(BaseModel):
    id: int
    patient_id: int
    visit_id: int | None
    score_code: str
    score_version: str
    inputs: dict[str, Any] | None         # deserialized JSON object
    inputs_raw: str | None = None          # set when inputs_json is malformed
    result_value: float | None
    result_label: str | None
    risk_level: str | None
    risk_label: str | None
    notes: str | None
    computed_at: str
    created_at: str


class PatientScoresList(BaseModel):
    items: list[PatientScoreOut]


def _row_to_patient_score(row: sqlite3.Row) -> PatientScoreOut:
    """Deserialize a `patient_scores` row into a `PatientScoreOut`.

    Handles malformed `inputs_json`: when JSON parsing fails, returns the
    row with `inputs=None` and `inputs_raw=<stored string>` so the frontend
    can still render with the saved labels (REQ-13.5).
    """
    raw = row["inputs_json"]
    inputs: dict[str, Any] | None
    inputs_raw: str | None
    try:
        parsed = json.loads(raw) if raw else None
        if isinstance(parsed, dict):
            inputs = parsed
            inputs_raw = None
        else:
            inputs = None
            inputs_raw = raw
    except (json.JSONDecodeError, TypeError):
        inputs = None
        inputs_raw = raw
    return PatientScoreOut(
        id=row["id"],
        patient_id=row["patient_id"],
        visit_id=row["visit_id"],
        score_code=row["score_code"],
        score_version=row["score_version"],
        inputs=inputs,
        inputs_raw=inputs_raw,
        result_value=row["result_value"],
        result_label=row["result_label"],
        risk_level=row["risk_level"],
        risk_label=row["risk_label"],
        notes=row["notes"],
        computed_at=row["computed_at"],
        created_at=row["created_at"],
    )


@app.get("/api/patients/{patient_id}/scores", response_model=PatientScoresList)
def list_patient_scores(patient_id: int) -> PatientScoresList:
    with connect() as conn:
        patient = conn.execute(
            "SELECT id FROM patients WHERE id = ?", (patient_id,)
        ).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        rows = conn.execute(
            "SELECT * FROM patient_scores WHERE patient_id = ? "
            "ORDER BY computed_at DESC, id DESC",
            (patient_id,),
        ).fetchall()
    return PatientScoresList(items=[_row_to_patient_score(r) for r in rows])


@app.get("/api/patient-scores/{score_id}", response_model=PatientScoreOut)
def get_patient_score(score_id: int) -> PatientScoreOut:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM patient_scores WHERE id = ?", (score_id,)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Score introuvable")
    return _row_to_patient_score(row)


@app.delete("/api/patient-scores/{score_id}", status_code=204)
def delete_patient_score(score_id: int) -> Response:
    with connect() as conn:
        cur = conn.execute("DELETE FROM patient_scores WHERE id = ?", (score_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Score introuvable")
    return Response(status_code=204)


@app.post(
    "/api/patients/{patient_id}/scores",
    response_model=PatientScoreOut,
    status_code=201,
)
def create_patient_score(
    patient_id: int, payload: PatientScoreCreate
) -> PatientScoreOut:
    """Create a new patient score row.

    Server-authoritative: client-sent ``result_value``, ``result_label``,
    ``risk_level`` and ``risk_label`` fields are ignored. The server
    re-validates ``inputs`` and re-computes the result via
    :func:`backend.scores_catalog.compute_and_interpret` before persisting.
    """
    from backend import scores_catalog as _scores

    if payload.score_code not in _scores.CATALOG:
        raise HTTPException(
            status_code=400, detail=f"Score inconnu : {payload.score_code}"
        )

    with connect() as conn:
        patient = conn.execute(
            "SELECT id FROM patients WHERE id = ?", (patient_id,)
        ).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")

        if payload.visit_id is not None:
            visit = conn.execute(
                "SELECT id FROM visits WHERE id = ? AND patient_id = ?",
                (payload.visit_id, patient_id),
            ).fetchone()
            if not visit:
                raise HTTPException(
                    status_code=400, detail="Visite invalide pour ce patient"
                )

        try:
            computed = _scores.compute_and_interpret(
                payload.score_code, payload.inputs
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            # KeyError from validate() on a missing required key, or from
            # _scores.get() when score_code is unknown (already guarded above).
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        cur = conn.execute(
            """
            INSERT INTO patient_scores
                (patient_id, visit_id, score_code, score_version, inputs_json,
                 result_value, result_label, risk_level, risk_label, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id,
                payload.visit_id,
                payload.score_code,
                payload.score_version,
                json.dumps(payload.inputs, ensure_ascii=False),
                computed["result_value"],
                computed["result_label"],
                computed["risk_level"],
                computed["risk_label"],
                payload.notes,
            ),
        )
        new_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM patient_scores WHERE id = ?", (new_id,)
        ).fetchone()

    return _row_to_patient_score(row)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
# Score preview / PDF / export-pdf helpers (tasks 3.6, 3.7)
# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


# Color tokens for risk_level â€” kept in sync with the design's
# "Color tokens" table and the HTML preview's `.risk-*` classes.
_SCORE_RISK_COLORS_HTML: dict[str, tuple[str, str]] = {
    "low":       ("#d1fae5", "#065f46"),
    "moderate":  ("#fef3c7", "#92400e"),
    "high":      ("#fed7aa", "#9a3412"),
    "very_high": ("#fecaca", "#991b1b"),
}

# Same colors normalized to RGB float tuples for reportlab.
_SCORE_RISK_COLORS_RGB: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]] = {
    "low":       ((0.819, 0.980, 0.898), (0.024, 0.376, 0.275)),
    "moderate":  ((0.996, 0.952, 0.780), (0.572, 0.255, 0.055)),
    "high":      ((0.996, 0.843, 0.667), (0.604, 0.204, 0.071)),
    "very_high": ((0.996, 0.820, 0.792), (0.600, 0.106, 0.118)),
}


def _format_score_input_value(value: Any) -> str:
    """Render an input value for HTML/PDF tables (Oui/Non for bool, em-dash for None)."""
    if isinstance(value, bool):
        return "Oui" if value else "Non"
    if value is None:
        return "â€”"
    return str(value)


def _format_score_computed_at(computed_at: str | None) -> str:
    """Format an ISO timestamp as ``dd/MM/yyyy HH:mm`` (best effort)."""
    if not computed_at:
        return ""
    raw = str(computed_at)
    # Try common shapes: "YYYY-MM-DD HH:MM:SS", ISO 8601, etc.
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(raw[: len(fmt) + 5].split(".")[0], fmt).strftime(
                "%d/%m/%Y %H:%M"
            )
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(raw.replace("Z", "")).strftime("%d/%m/%Y %H:%M")
    except ValueError:
        return raw


def _build_score_preview_html(row: dict[str, Any]) -> str:
    """Build the self-contained printable HTML page for a single score row."""
    from backend import scores_catalog as _scores

    settings = get_all_settings()
    with connect() as conn:
        patient = conn.execute(
            "SELECT * FROM patients WHERE id = ?", (row["patient_id"],)
        ).fetchone()

    patient_d = dict(patient) if patient else {}
    defn = _scores.CATALOG.get(row["score_code"])

    # Parse inputs (may be malformed â†’ fall back to a <pre> block).
    inputs_obj: dict[str, Any] | None = None
    inputs_raw_str: str | None = None
    raw = row.get("inputs_json")
    try:
        parsed = json.loads(raw) if raw else None
        if isinstance(parsed, dict):
            inputs_obj = parsed
        else:
            inputs_raw_str = raw if raw is not None else ""
    except (json.JSONDecodeError, TypeError):
        inputs_raw_str = raw if raw is not None else ""

    # Doctor / clinic header.
    clinic_name = settings.get("CLINIC_NAME") or settings.get("CABINET_NAME") or ""
    doctor_name = (settings.get("DOCTOR_NAME") or "Dr. MÃ©decin").strip()
    speciality = settings.get("DOCTOR_SPECIALTY") or ""
    doctor_email = settings.get("DOCTOR_EMAIL") or ""
    doctor_phone = settings.get("DOCTOR_PHONE") or settings.get("CABINET_PHONE") or ""
    doctor_address = settings.get("DOCTOR_ADDRESS") or settings.get("CABINET_ADDRESS") or ""
    logo_b64 = settings.get("DOCTOR_LOGO_B64") or ""

    pat_nom = str(patient_d.get("nom") or "").upper()
    pat_prenom = str(patient_d.get("prenom") or "")
    pat_dob = str(patient_d.get("date_naissance") or "")[:10]
    pat_sex = str(patient_d.get("sexe") or "")
    pat_age = str(patient_d.get("age") or "")

    display_name = (defn or {}).get("display_name") or row.get("score_code") or ""
    score_code = row.get("score_code") or ""
    citation = (defn or {}).get("citation") or ""

    # Inputs table â€” render in catalog order when we have a definition;
    # otherwise fall back to insertion order from the stored JSON.
    rows_html: list[str] = []
    if inputs_obj is not None:
        if defn:
            for input_def in defn["inputs"]:
                key = input_def["key"]
                label = input_def.get("label", key)
                value = inputs_obj.get(key)
                rows_html.append(
                    f'<tr><td>{html.escape(label)}</td>'
                    f'<td>{html.escape(_format_score_input_value(value))}</td></tr>'
                )
        else:
            for key, value in inputs_obj.items():
                rows_html.append(
                    f'<tr><td>{html.escape(str(key))}</td>'
                    f'<td>{html.escape(_format_score_input_value(value))}</td></tr>'
                )
        inputs_html = (
            '<table class="inputs"><tbody>' + "".join(rows_html) + "</tbody></table>"
        )
    else:
        inputs_html = (
            '<pre style="background:#f8fafc;padding:6px;font-size:9pt;'
            'white-space:pre-wrap;word-break:break-all">'
            + html.escape(inputs_raw_str or "")
            + "</pre>"
        )

    risk_level = row.get("risk_level") or "low"
    if risk_level not in _SCORE_RISK_COLORS_HTML:
        risk_level = "low"
    result_label = row.get("result_label") or ""
    risk_label = row.get("risk_label") or ""

    notes_html = ""
    notes_value = row.get("notes")
    if notes_value:
        notes_html = (
            '<div class="notes"><strong>Notes :</strong> '
            + html.escape(str(notes_value))
            + "</div>"
        )

    logo_html = ""
    if logo_b64:
        logo_html = (
            f'<img class="logo" src="{html.escape(logo_b64)}" '
            'style="max-height:60px;max-width:80px;object-fit:contain" alt="logo"/>'
        )

    contact_line_parts: list[str] = []
    if doctor_phone:
        contact_line_parts.append(html.escape(doctor_phone))
    if doctor_email:
        contact_line_parts.append(html.escape(doctor_email))
    contact_line = " Â· ".join(contact_line_parts)

    patient_block_parts: list[str] = []
    name_line = f"{pat_nom} {pat_prenom}".strip()
    if name_line:
        patient_block_parts.append(f"<strong>{html.escape(name_line)}</strong>")
    if pat_dob:
        patient_block_parts.append(f"nÃ©(e) le {html.escape(pat_dob)}")
    if pat_sex:
        patient_block_parts.append(html.escape(pat_sex))
    if pat_age:
        patient_block_parts.append(f"{html.escape(pat_age)} ans")
    patient_block_html = " â€” ".join(patient_block_parts)

    computed_at_fmt = _format_score_computed_at(row.get("computed_at"))

    html_page = f"""<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Score â€” {html.escape(name_line) or html.escape(display_name)}</title>
  <style>
    *{{box-sizing:border-box;margin:0;padding:0}}
    body{{font-family:Arial,sans-serif;font-size:10pt;color:#0f172a;background:#fff;padding:0 0 22mm}}
    @page{{size:A5;margin:12mm}}
    .header{{display:flex;align-items:center;border-bottom:1px solid #cbd5e1;padding-bottom:8px;gap:10px}}
    .doctor{{flex:1}}
    .doctor .clinic{{font-weight:700;font-size:11pt}}
    .patient-block{{margin:10px 0;padding:8px;background:#f8fafc;border-left:3px solid #2563eb}}
    .score-title{{font-size:14pt;font-weight:700;margin:12px 0 4px}}
    .score-title .code{{font-size:9pt;color:#64748b;font-weight:400}}
    .citation{{font-style:italic;color:#475569;font-size:9pt;margin-bottom:6px}}
    table.inputs{{width:100%;border-collapse:collapse;margin:8px 0}}
    table.inputs td{{padding:3px 6px;border-bottom:1px dashed #e2e8f0;vertical-align:top}}
    table.inputs td:first-child{{color:#475569;width:60%}}
    .result-block{{padding:10px;border-radius:6px;text-align:center;margin:12px 0}}
    .risk-low{{background:#d1fae5;color:#065f46}}
    .risk-moderate{{background:#fef3c7;color:#92400e}}
    .risk-high{{background:#fed7aa;color:#9a3412}}
    .risk-very_high{{background:#fecaca;color:#991b1b}}
    .result-block .value{{font-size:18pt;font-weight:800}}
    .result-block .risk{{font-size:11pt;margin-top:2px}}
    .notes{{margin-top:14px;padding:6px;border:1px dashed #cbd5e1}}
    .footer{{position:fixed;bottom:6mm;left:12mm;right:12mm;font-size:8pt;color:#94a3b8;text-align:center}}
    .no-print{{text-align:center;margin:14px 0}}
    .print-btn{{padding:8px 22px;background:#2563eb;color:#fff;border:0;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600}}
    @media print{{.no-print{{display:none!important}}}}
  </style>
</head>
<body>
  <div class="header">
    <div class="doctor">
      <div class="clinic">{html.escape(clinic_name)}</div>
      <div>Dr {html.escape(doctor_name)}{(' â€” ' + html.escape(speciality)) if speciality else ''}</div>
      {('<div>' + contact_line + '</div>') if contact_line else ''}
      {('<div>' + html.escape(doctor_address) + '</div>') if doctor_address else ''}
    </div>
    {logo_html}
  </div>

  <div class="patient-block">{patient_block_html}</div>

  <div class="score-title">{html.escape(display_name)} <span class="code">({html.escape(score_code)})</span></div>
  <div class="citation">Source : {html.escape(citation)}</div>

  {inputs_html}

  <div class="result-block risk-{html.escape(risk_level)}">
    <div class="value">{html.escape(result_label)}</div>
    <div class="risk">{html.escape(risk_label)}</div>
  </div>

  {notes_html}

  <div class="footer">CalculÃ© le {html.escape(computed_at_fmt)} â€” Document local. Validation par le cardiologue.</div>

  <div class="no-print"><button class="print-btn" onclick="window.print()">Imprimer / Enregistrer PDF</button></div>
</body>
</html>"""
    return html_page


@app.get("/api/patient-scores/{score_id}/preview", response_class=HTMLResponse)
def preview_patient_score(score_id: int) -> HTMLResponse:
    """Return a fully self-contained printable HTML page for a single score."""
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM patient_scores WHERE id = ?", (score_id,)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Score introuvable")
    html_page = _build_score_preview_html(dict(row))
    return HTMLResponse(content=html_page)


def _draw_score_section(
    c: Any,
    width: float,
    height: float,
    row: dict[str, Any],
    patient: dict[str, Any],
    settings: dict[str, str],
    body_y: float,
) -> float:
    """Draw one score's body content on the current canvas page.

    Assumes the clinic letterhead has already been drawn and *body_y* is the
    y coordinate where body content should start. Returns the new y
    coordinate after the section.
    """
    from backend import scores_catalog as _scores

    is_a4 = width > 500
    margin_x = 52 if is_a4 else 38

    defn = _scores.CATALOG.get(row.get("score_code") or "")
    display_name = (defn or {}).get("display_name") or row.get("score_code") or ""
    score_code = row.get("score_code") or ""
    citation = (defn or {}).get("citation") or ""

    # Parse inputs (malformed â†’ render raw).
    inputs_obj: dict[str, Any] | None = None
    inputs_raw_str: str | None = None
    raw = row.get("inputs_json")
    try:
        parsed = json.loads(raw) if raw else None
        if isinstance(parsed, dict):
            inputs_obj = parsed
        else:
            inputs_raw_str = raw if raw is not None else ""
    except (json.JSONDecodeError, TypeError):
        inputs_raw_str = raw if raw is not None else ""

    y = body_y
    line_height = 14
    text_max_width = width - 2 * margin_x

    # Title + code
    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica-Bold", 13)
    c.drawString(margin_x, y, str(display_name))
    title_w = c.stringWidth(str(display_name), "Helvetica-Bold", 13)
    c.setFont("Helvetica", 8.5)
    c.setFillColorRGB(0.39, 0.45, 0.55)
    c.drawString(margin_x + title_w + 6, y + 1, f"({score_code})")
    c.setFillColorRGB(0, 0, 0)
    y -= line_height + 2

    # Citation
    if citation:
        c.setFont("Helvetica-Oblique", 8.5)
        c.setFillColorRGB(0.28, 0.33, 0.41)
        c.drawString(margin_x, y, f"Source : {citation}")
        c.setFillColorRGB(0, 0, 0)
        y -= line_height

    y -= 4

    # Inputs section
    c.setFont("Helvetica-Bold", 9.5)
    c.drawString(margin_x, y, "DonnÃ©es saisies")
    y -= line_height

    c.setFont("Helvetica", 9)
    label_x = margin_x
    value_x = margin_x + (text_max_width * 0.55)
    label_max = (text_max_width * 0.55) - 8
    value_max = (text_max_width * 0.45) - 4

    if inputs_obj is not None:
        # Resolve render order from catalog when available
        if defn:
            input_pairs = [
                (input_def.get("label", input_def["key"]), inputs_obj.get(input_def["key"]))
                for input_def in defn["inputs"]
            ]
        else:
            input_pairs = [(str(k), v) for k, v in inputs_obj.items()]
        for label, value in input_pairs:
            label_str = str(label)
            value_str = _format_score_input_value(value)
            if simpleSplit is not None:
                label_lines = simpleSplit(label_str, "Helvetica", 9, label_max)
                value_lines = simpleSplit(value_str, "Helvetica", 9, value_max)
            else:
                label_lines = [label_str]
                value_lines = [value_str]
            row_lines = max(len(label_lines), len(value_lines), 1)
            for i in range(row_lines):
                if y < 110:
                    _draw_clinic_footer(c, width)
                    c.showPage()
                    y = _draw_clinic_letterhead(
                        c, width, height, settings, patient, [str(display_name)[:60]]
                    )
                    c.setFont("Helvetica", 9)
                if i < len(label_lines):
                    c.drawString(label_x, y, label_lines[i])
                if i < len(value_lines):
                    c.drawString(value_x, y, value_lines[i])
                y -= line_height
    elif inputs_raw_str is not None:
        c.setFont("Helvetica", 8.5)
        if simpleSplit is not None:
            for line in simpleSplit(inputs_raw_str, "Helvetica", 8.5, text_max_width):
                if y < 110:
                    _draw_clinic_footer(c, width)
                    c.showPage()
                    y = _draw_clinic_letterhead(
                        c, width, height, settings, patient, [str(display_name)[:60]]
                    )
                    c.setFont("Helvetica", 8.5)
                c.drawString(margin_x, y, line)
                y -= line_height
        else:
            c.drawString(margin_x, y, inputs_raw_str)
            y -= line_height

    y -= 6

    # Result block (colored rectangle).
    risk_level = (row.get("risk_level") or "low")
    if risk_level not in _SCORE_RISK_COLORS_RGB:
        risk_level = "low"
    bg, fg = _SCORE_RISK_COLORS_RGB[risk_level]
    block_h = 56
    if y - block_h < 110:
        _draw_clinic_footer(c, width)
        c.showPage()
        y = _draw_clinic_letterhead(
            c, width, height, settings, patient, [str(display_name)[:60]]
        )

    c.setFillColorRGB(*bg)
    c.roundRect(margin_x, y - block_h, text_max_width, block_h, 6, stroke=0, fill=1)
    c.setFillColorRGB(*fg)
    c.setFont("Helvetica-Bold", 18)
    result_label = str(row.get("result_label") or "")
    c.drawCentredString(width / 2, y - 22, result_label)
    c.setFont("Helvetica", 10)
    risk_label_str = str(row.get("risk_label") or "")
    c.drawCentredString(width / 2, y - 40, risk_label_str)
    c.setFillColorRGB(0, 0, 0)
    y -= block_h + 8

    # Optional notes
    notes_value = row.get("notes")
    if notes_value:
        c.setFont("Helvetica-Bold", 9.5)
        c.drawString(margin_x, y, "Notes :")
        y -= line_height
        c.setFont("Helvetica", 9)
        text = str(notes_value)
        lines = (
            simpleSplit(text, "Helvetica", 9, text_max_width)
            if simpleSplit is not None
            else [text]
        )
        for line in lines:
            if y < 110:
                _draw_clinic_footer(c, width)
                c.showPage()
                y = _draw_clinic_letterhead(
                    c, width, height, settings, patient, [str(display_name)[:60]]
                )
                c.setFont("Helvetica", 9)
            c.drawString(margin_x, y, line)
            y -= line_height
        y -= 4

    # Computed-at footnote inside the section.
    computed_at_fmt = _format_score_computed_at(row.get("computed_at"))
    if computed_at_fmt:
        c.setFont("Helvetica-Oblique", 8)
        c.setFillColorRGB(0.42, 0.45, 0.51)
        c.drawString(
            margin_x,
            y,
            f"CalculÃ© le {computed_at_fmt} â€” Document local. Validation par le cardiologue.",
        )
        c.setFillColorRGB(0, 0, 0)
        y -= line_height

    return y


def _build_a5_score_pdf(row: dict[str, Any], score_id: int) -> FileResponse:
    """Build the A5 PDF for a single saved score."""
    settings = get_all_settings()
    pdf_path = DATA / f"score_{score_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A5)
    width, height = A5

    with connect() as conn:
        patient_row = conn.execute(
            "SELECT * FROM patients WHERE id = ?", (row["patient_id"],)
        ).fetchone()
    patient = dict(patient_row) if patient_row else {}
    patient_for_header = {
        "nom": patient.get("nom") or "",
        "prenom": patient.get("prenom") or "",
        "age": patient.get("age") or "",
        "date_naissance": patient.get("date_naissance") or "",
        "telephone": patient.get("telephone") or "",
    }

    from backend import scores_catalog as _scores
    defn = _scores.CATALOG.get(row.get("score_code") or "")
    display_name = (defn or {}).get("display_name") or row.get("score_code") or "Score"
    title_lines = [str(display_name)[:60]]

    body_y = _draw_clinic_letterhead(c, width, height, settings, patient_for_header, title_lines)
    _draw_score_section(c, width, height, row, patient_for_header, settings, body_y)
    _draw_clinic_footer(c, width)
    c.save()

    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename=_pdf_filename(patient_for_header, "SCO"),
    )


@app.get("/api/patient-scores/{score_id}/pdf")
def patient_score_pdf(score_id: int) -> FileResponse:
    """Return a generated A5 PDF for a single saved score."""
    if canvas is None or A5 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM patient_scores WHERE id = ?", (score_id,)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Score introuvable")
    return _build_a5_score_pdf(dict(row), score_id)


def _build_a5_scores_export_pdf(
    patient: dict[str, Any], rows: list[dict[str, Any]], patient_id: int
) -> FileResponse:
    """Build the aggregated A5 PDF containing all of a patient's scores."""
    from backend import scores_catalog as _scores

    settings = get_all_settings()
    pdf_path = DATA / f"scores_export_{patient_id}.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A5)
    width, height = A5
    is_a4 = width > 500
    margin_x = 52 if is_a4 else 38

    patient_for_header = {
        "nom": patient.get("nom") or "",
        "prenom": patient.get("prenom") or "",
        "age": patient.get("age") or "",
        "date_naissance": patient.get("date_naissance") or "",
        "telephone": patient.get("telephone") or "",
    }

    # â”€â”€ Cover page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    cover_title = ["SynthÃ¨se des scores mÃ©dicaux"]
    body_y = _draw_clinic_letterhead(c, width, height, settings, patient_for_header, cover_title)

    y = body_y
    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin_x, y, "Patient")
    y -= 16
    c.setFont("Helvetica", 10)
    name_line = f"{(patient.get('nom') or '').upper()} {patient.get('prenom') or ''}".strip()
    if name_line:
        c.drawString(margin_x, y, name_line)
        y -= 14
    if patient.get("date_naissance"):
        c.drawString(margin_x, y, f"NÃ©(e) le : {str(patient['date_naissance'])[:10]}")
        y -= 14
    sex = patient.get("sexe") or ""
    age = patient.get("age") or ""
    if sex or age:
        c.drawString(margin_x, y, f"{sex}{(' â€” ' + str(age) + ' ans') if age else ''}")
        y -= 14

    y -= 6
    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin_x, y, "Export")
    y -= 16
    c.setFont("Helvetica", 10)
    now_fmt = datetime.now().strftime("%d/%m/%Y %H:%M")
    c.drawString(margin_x, y, f"Date d'export : {now_fmt}")
    y -= 14
    c.drawString(margin_x, y, f"Nombre de scores inclus : {len(rows)}")
    y -= 14

    # Optional summary list of included scores.
    y -= 6
    c.setFont("Helvetica-Bold", 10)
    c.drawString(margin_x, y, "Scores inclus :")
    y -= 14
    c.setFont("Helvetica", 9)
    for r in rows:
        if y < 110:
            _draw_clinic_footer(c, width)
            c.showPage()
            y = _draw_clinic_letterhead(c, width, height, settings, patient_for_header, cover_title)
            c.setFont("Helvetica", 9)
        defn = _scores.CATALOG.get(r.get("score_code") or "")
        display_name = (defn or {}).get("display_name") or r.get("score_code") or ""
        when = _format_score_computed_at(r.get("computed_at"))
        result_label = r.get("result_label") or ""
        line = f"â€¢ {display_name} â€” {result_label}"
        if when:
            line += f" â€” {when}"
        c.drawString(margin_x, y, line[:80])
        y -= 13

    _draw_clinic_footer(c, width)

    # â”€â”€ One section per score on its own page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    for r in rows:
        c.showPage()
        defn = _scores.CATALOG.get(r.get("score_code") or "")
        display_name = (defn or {}).get("display_name") or r.get("score_code") or "Score"
        title_lines = [str(display_name)[:60]]
        section_body_y = _draw_clinic_letterhead(
            c, width, height, settings, patient_for_header, title_lines
        )
        _draw_score_section(
            c, width, height, r, patient_for_header, settings, section_body_y
        )
        _draw_clinic_footer(c, width)

    c.save()
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename=_pdf_filename(patient_for_header, "SCO"),
    )


@app.get("/api/patients/{patient_id}/scores/export-pdf")
def patient_scores_export_pdf(patient_id: int) -> FileResponse:
    """Return a single A5 PDF with all of a patient's saved scores."""
    if canvas is None or A5 is None:
        raise HTTPException(status_code=503, detail="reportlab n'est pas installe")
    with connect() as conn:
        patient = conn.execute(
            "SELECT * FROM patients WHERE id = ?", (patient_id,)
        ).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        rows = conn.execute(
            "SELECT * FROM patient_scores WHERE patient_id = ? "
            "ORDER BY computed_at DESC, id DESC",
            (patient_id,),
        ).fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail="Aucun score Ã  exporter")
    return _build_a5_scores_export_pdf(
        dict(patient), [dict(r) for r in rows], patient_id
    )


def _build_scores_export_preview_html(
    patient: dict[str, Any], rows: list[dict[str, Any]]
) -> str:
    """Build the self-contained printable HTML page for an aggregated export.

    Mirrors the visual language of :func:`_build_score_preview_html` but
    glues a cover block plus one section per saved score into a compact
    A5 document. Scores are allowed to flow naturally across pages so the
    next score can reuse remaining space; only fragile sub-blocks such as
    result banners are kept together. This is the HTML variant consumed by
    the frontend's iframe-based ``printDocument`` flow; the PDF variant is
    built by :func:`_build_a5_scores_export_pdf`.
    """
    from backend import scores_catalog as _scores

    settings = get_all_settings()

    # Doctor / clinic header (same fields as the single-score preview).
    clinic_name = settings.get("CLINIC_NAME") or settings.get("CABINET_NAME") or ""
    doctor_name = (settings.get("DOCTOR_NAME") or "Dr. MÃ©decin").strip()
    speciality = settings.get("DOCTOR_SPECIALTY") or ""
    doctor_email = settings.get("DOCTOR_EMAIL") or ""
    doctor_phone = settings.get("DOCTOR_PHONE") or settings.get("CABINET_PHONE") or ""
    doctor_address = (
        settings.get("DOCTOR_ADDRESS") or settings.get("CABINET_ADDRESS") or ""
    )
    logo_b64 = settings.get("DOCTOR_LOGO_B64") or ""

    # Patient block.
    pat_nom = str(patient.get("nom") or "").upper()
    pat_prenom = str(patient.get("prenom") or "")
    pat_dob = str(patient.get("date_naissance") or "")[:10]
    pat_sex = str(patient.get("sexe") or "")
    pat_age = str(patient.get("age") or "")

    contact_line_parts: list[str] = []
    if doctor_phone:
        contact_line_parts.append(html.escape(doctor_phone))
    if doctor_email:
        contact_line_parts.append(html.escape(doctor_email))
    contact_line = " Â· ".join(contact_line_parts)

    logo_html = ""
    if logo_b64:
        logo_html = (
            f'<img class="logo" src="{html.escape(logo_b64)}" '
            'style="max-height:60px;max-width:80px;object-fit:contain" alt="logo"/>'
        )

    name_line = f"{pat_nom} {pat_prenom}".strip()
    patient_block_parts: list[str] = []
    if name_line:
        patient_block_parts.append(f"<strong>{html.escape(name_line)}</strong>")
    if pat_dob:
        patient_block_parts.append(f"nÃ©(e) le {html.escape(pat_dob)}")
    if pat_sex:
        patient_block_parts.append(html.escape(pat_sex))
    if pat_age:
        patient_block_parts.append(f"{html.escape(pat_age)} ans")
    patient_block_html = " â€” ".join(patient_block_parts)

    # Cover block: clinic header + patient block + export date + total count.
    export_date_fmt = datetime.now().strftime("%d/%m/%Y %H:%M")
    cover_html = f"""
  <div class="header">
    <div class="doctor">
      <div class="clinic">{html.escape(clinic_name)}</div>
      <div>Dr {html.escape(doctor_name)}{(' â€” ' + html.escape(speciality)) if speciality else ''}</div>
      {('<div>' + contact_line + '</div>') if contact_line else ''}
      {('<div>' + html.escape(doctor_address) + '</div>') if doctor_address else ''}
    </div>
    {logo_html}
  </div>

  <div class="patient-block">{patient_block_html}</div>

  <div class="export-cover">
    <div class="export-title">RÃ©capitulatif des scores</div>
    <div class="export-meta">Date d'export : {html.escape(export_date_fmt)}</div>
    <div class="export-meta">Nombre de scores inclus : {len(rows)}</div>
  </div>
"""

    # Per-score sections. Do not force a new page between scores: the browser
    # print engine can reuse remaining A5 space much better when the document
    # is a normal flow.
    sections_html: list[str] = []
    for idx, row in enumerate(rows):
        defn = _scores.CATALOG.get(row.get("score_code") or "")
        display_name = (defn or {}).get("display_name") or row.get("score_code") or ""
        score_code = row.get("score_code") or ""
        citation = (defn or {}).get("citation") or ""
        result_label = row.get("result_label") or ""
        risk_label = row.get("risk_label") or ""
        risk_level = row.get("risk_level") or "low"
        if risk_level not in _SCORE_RISK_COLORS_HTML:
            risk_level = "low"

        # Parse inputs (may be malformed â†’ fall back to <pre>).
        inputs_obj: dict[str, Any] | None = None
        inputs_raw_str: str | None = None
        raw = row.get("inputs_json")
        try:
            parsed = json.loads(raw) if raw else None
            if isinstance(parsed, dict):
                inputs_obj = parsed
            else:
                inputs_raw_str = raw if raw is not None else ""
        except (json.JSONDecodeError, TypeError):
            inputs_raw_str = raw if raw is not None else ""

        if inputs_obj is not None:
            input_rows: list[str] = []
            if defn:
                for input_def in defn["inputs"]:
                    key = input_def["key"]
                    label = input_def.get("label", key)
                    value = inputs_obj.get(key)
                    input_rows.append(
                        f'<tr><td>{html.escape(label)}</td>'
                        f'<td>{html.escape(_format_score_input_value(value))}</td></tr>'
                    )
            else:
                for key, value in inputs_obj.items():
                    input_rows.append(
                        f'<tr><td>{html.escape(str(key))}</td>'
                        f'<td>{html.escape(_format_score_input_value(value))}</td></tr>'
                    )
            inputs_html = (
                '<table class="inputs"><tbody>'
                + "".join(input_rows)
                + "</tbody></table>"
            )
        else:
            inputs_html = (
                '<pre style="background:#f8fafc;padding:6px;font-size:9pt;'
                'white-space:pre-wrap;word-break:break-all">'
                + html.escape(inputs_raw_str or "")
                + "</pre>"
            )

        notes_html_block = ""
        notes_value = row.get("notes")
        if notes_value:
            notes_html_block = (
                '<div class="notes"><strong>Notes :</strong> '
                + html.escape(str(notes_value))
                + "</div>"
            )

        computed_at_fmt = _format_score_computed_at(row.get("computed_at"))
        section_class = "score-section"

        sections_html.append(
            f"""
  <section class="{section_class}">
    <div class="score-title">{html.escape(display_name)} <span class="code">({html.escape(score_code)})</span></div>
    <div class="citation">Source : {html.escape(citation)}</div>
    {inputs_html}
    <div class="result-block risk-{html.escape(risk_level)}">
      <div class="value">{html.escape(result_label)}</div>
      <div class="risk">{html.escape(risk_label)}</div>
    </div>
    {notes_html_block}
    <div class="section-footer">CalculÃ© le {html.escape(computed_at_fmt)}</div>
  </section>
"""
        )

    title_text = name_line or "Patient"

    html_page = f"""<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Scores â€” {html.escape(title_text)}</title>
  <style>
    *{{box-sizing:border-box;margin:0;padding:0}}
    body{{font-family:Arial,sans-serif;font-size:9pt;line-height:1.22;color:#0f172a;background:#fff;padding:0 0 12mm}}
    @page{{size:A5;margin:9mm}}
    .header{{display:flex;align-items:center;border-bottom:1px solid #cbd5e1;padding-bottom:6px;gap:10px;break-inside:avoid;page-break-inside:avoid}}
    .doctor{{flex:1}}
    .doctor .clinic{{font-weight:700;font-size:10pt}}
    .patient-block{{margin:7px 0;padding:6px;background:#f8fafc;border-left:3px solid #2563eb;break-inside:avoid;page-break-inside:avoid}}
    .export-cover{{margin:7px 0 6px;padding:7px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;break-inside:avoid;page-break-inside:avoid}}
    .export-title{{font-size:11pt;font-weight:700;color:#1d4ed8;margin-bottom:2px}}
    .export-meta{{font-size:8.5pt;color:#475569}}
    .score-section{{padding-top:5px;margin-top:5px;border-top:1px solid #e2e8f0}}
    .score-section:first-of-type{{border-top:0;margin-top:0}}
    .score-title{{font-size:12pt;font-weight:700;margin:7px 0 2px;break-after:avoid;page-break-after:avoid}}
    .score-title .code{{font-size:8pt;color:#64748b;font-weight:400}}
    .citation{{font-style:italic;color:#475569;font-size:8pt;margin-bottom:4px;break-after:avoid;page-break-after:avoid}}
    table.inputs{{width:100%;border-collapse:collapse;margin:4px 0 6px;font-size:8.5pt}}
    table.inputs tr{{break-inside:avoid;page-break-inside:avoid}}
    table.inputs td{{padding:1.5px 6px;border-bottom:1px dashed #e2e8f0;vertical-align:top}}
    table.inputs td:first-child{{color:#475569;width:60%}}
    .result-block{{padding:7px;border-radius:6px;text-align:center;margin:8px 0;break-inside:avoid;page-break-inside:avoid}}
    .risk-low{{background:#d1fae5;color:#065f46}}
    .risk-moderate{{background:#fef3c7;color:#92400e}}
    .risk-high{{background:#fed7aa;color:#9a3412}}
    .risk-very_high{{background:#fecaca;color:#991b1b}}
    .result-block .value{{font-size:16pt;font-weight:800}}
    .result-block .risk{{font-size:9.5pt;margin-top:1px}}
    .notes{{margin-top:6px;padding:5px;border:1px dashed #cbd5e1;font-size:8.5pt;break-inside:avoid;page-break-inside:avoid}}
    .section-footer{{margin-top:6px;font-size:7.5pt;color:#94a3b8;text-align:right}}
    .no-print{{text-align:center;margin:14px 0}}
    .print-btn{{padding:8px 22px;background:#2563eb;color:#fff;border:0;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600}}
    @media print{{
      body{{padding-bottom:0}}
      .no-print{{display:none!important}}
    }}
  </style>
</head>
<body>
  {cover_html}
  {''.join(sections_html)}
  <div class="no-print"><button class="print-btn" onclick="window.print()">Imprimer / Enregistrer PDF</button></div>
</body>
</html>"""
    return html_page


@app.get(
    "/api/patients/{patient_id}/scores/export-preview",
    response_class=HTMLResponse,
)
def patient_scores_export_preview(patient_id: int) -> HTMLResponse:
    """Return the printable HTML for a patient's aggregated scores export.

    This is the HTML companion to ``/api/patients/{patient_id}/scores/export-pdf``
    used by the frontend's iframe-based print pipeline (``printDocument``).
    """
    with connect() as conn:
        patient = conn.execute(
            "SELECT * FROM patients WHERE id = ?", (patient_id,)
        ).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        rows = conn.execute(
            "SELECT * FROM patient_scores WHERE patient_id = ? "
            "ORDER BY computed_at DESC, id DESC",
            (patient_id,),
        ).fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail="Aucun score Ã  exporter")
    html_page = _build_scores_export_preview_html(
        dict(patient), [dict(r) for r in rows]
    )
    return HTMLResponse(content=html_page)


# =====================================================================
# FINANCE / REVENUE API
# =====================================================================


@app.get("/api/finance/summary")
def finance_summary(
    date_from: str = "",
    date_to: str = "",
    period: str = "",
) -> dict[str, Any]:
    """Get financial summary. period can be 'today', 'week', 'month', 'year' or empty for custom range."""
    where_clauses = []
    params: list[Any] = []

    if period == "today":
        where_clauses.append("date(v.date_visite) = date('now', 'localtime')")
    elif period == "week":
        where_clauses.append("date(v.date_visite) >= date('now', 'localtime', '-7 days')")
    elif period == "month":
        where_clauses.append("strftime('%Y-%m', v.date_visite) = strftime('%Y-%m', 'now', 'localtime')")
    elif period == "year":
        where_clauses.append("strftime('%Y', v.date_visite) = strftime('%Y', 'now', 'localtime')")
    else:
        if date_from:
            where_clauses.append("date(v.date_visite) >= ?")
            params.append(date_from)
        if date_to:
            where_clauses.append("date(v.date_visite) <= ?")
            params.append(date_to)

    where_sql = (" WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

    with connect() as conn:
        row = conn.execute(
            f"""SELECT
                COUNT(*) as total_visits,
                COALESCE(SUM(v.visit_fee), 0) as total_fees,
                COALESCE(SUM(v.fee_paid), 0) as total_paid,
                COALESCE(SUM(v.visit_fee) - SUM(v.fee_paid), 0) as total_unpaid
            FROM visits v{where_sql}""",
            params,
        ).fetchone()
        summary = dict(row) if row else {}

        # Per-visit-type breakdown
        by_type = rows_to_dicts(conn.execute(
            f"""SELECT
                COALESCE(v.visit_type, 'Non specifie') as visit_type,
                COUNT(*) as count,
                COALESCE(SUM(v.visit_fee), 0) as total_fees,
                COALESCE(SUM(v.fee_paid), 0) as total_paid
            FROM visits v{where_sql}
            GROUP BY v.visit_type
            ORDER BY total_fees DESC""",
            params,
        ).fetchall())

        # Daily breakdown for chart
        daily = rows_to_dicts(conn.execute(
            f"""SELECT
                date(v.date_visite) as day,
                COUNT(*) as visits,
                COALESCE(SUM(v.visit_fee), 0) as fees,
                COALESCE(SUM(v.fee_paid), 0) as paid
            FROM visits v{where_sql}
            GROUP BY date(v.date_visite)
            ORDER BY day DESC
            LIMIT 31""",
            params,
        ).fetchall())

        # Top patients by revenue
        top_patients = rows_to_dicts(conn.execute(
            f"""SELECT
                p.id, p.nom, p.prenom, p.code,
                COUNT(v.id) as visit_count,
                COALESCE(SUM(v.visit_fee), 0) as total_fees,
                COALESCE(SUM(v.fee_paid), 0) as total_paid,
                COALESCE(SUM(v.visit_fee) - SUM(v.fee_paid), 0) as balance
            FROM visits v
            JOIN patients p ON p.id = v.patient_id
            {where_sql}
            GROUP BY p.id
            ORDER BY total_fees DESC
            LIMIT 20""",
            params,
        ).fetchall())

        # Top patients by visit frequency
        top_patients_by_visits = rows_to_dicts(conn.execute(
            f"""SELECT
                p.id, p.nom, p.prenom, p.code,
                COUNT(v.id) as visit_count,
                COALESCE(SUM(v.visit_fee), 0) as total_fees,
                COALESCE(SUM(v.fee_paid), 0) as total_paid,
                COALESCE(SUM(v.visit_fee) - SUM(v.fee_paid), 0) as balance,
                MAX(v.date_visite) as last_visit
            FROM visits v
            JOIN patients p ON p.id = v.patient_id
            {where_sql}
            GROUP BY p.id
            ORDER BY visit_count DESC, total_fees DESC, last_visit DESC
            LIMIT 20""",
            params,
        ).fetchall())

    return {
        "summary": summary,
        "by_type": by_type,
        "daily": daily,
        "top_patients": top_patients,
        "top_patients_by_visits": top_patients_by_visits,
    }


@app.get("/api/finance/patient/{patient_id}")
def patient_finance(patient_id: int) -> dict[str, Any]:
    """Get all visit fees for a specific patient."""
    with connect() as conn:
        visits = rows_to_dicts(conn.execute(
            """SELECT id, date_visite, visit_type, motif, visit_fee, fee_paid, payment_status
            FROM visits WHERE patient_id=? ORDER BY date_visite DESC""",
            (patient_id,),
        ).fetchall())
        totals = conn.execute(
            """SELECT
                COALESCE(SUM(visit_fee), 0) as total_fees,
                COALESCE(SUM(fee_paid), 0) as total_paid,
                COALESCE(SUM(visit_fee) - SUM(fee_paid), 0) as balance,
                COUNT(*) as total_visits
            FROM visits WHERE patient_id=?""",
            (patient_id,),
        ).fetchone()
    return {"visits": visits, "totals": dict(totals) if totals else {}}


@app.put("/api/visits/{visit_id}/payment")
def update_visit_payment(visit_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """Update payment for a visit (fee_paid, mode_paiement, visit_fee, visit_type)."""
    visit_fee_override = payload.get("visit_fee")
    visit_type_override = payload.get("visit_type")
    with connect() as conn:
        visit = conn.execute(
            "SELECT visit_fee, visit_type, fee_paid, mode_paiement FROM visits WHERE id=?",
            (visit_id,),
        ).fetchone()
        if not visit:
            raise HTTPException(status_code=404, detail="Visite introuvable")
        actual_fee = float(visit_fee_override) if visit_fee_override is not None else float(visit["visit_fee"] or 0)
        fee_paid = float(payload["fee_paid"]) if "fee_paid" in payload else float(visit["fee_paid"] or 0)
        mode_paiement = payload["mode_paiement"] if "mode_paiement" in payload else (visit["mode_paiement"] or "")
        if visit_fee_override is not None:
            conn.execute("UPDATE visits SET visit_fee=? WHERE id=?", (actual_fee, visit_id))
        if visit_type_override is not None:
            conn.execute("UPDATE visits SET visit_type=? WHERE id=?", (visit_type_override, visit_id))
        status = "paid" if fee_paid >= actual_fee and actual_fee > 0 else ("partial" if fee_paid > 0 else "pending")
        conn.execute(
            "UPDATE visits SET fee_paid=?, payment_status=?, mode_paiement=? WHERE id=?",
            (fee_paid, status, mode_paiement, visit_id),
        )
        conn.commit()
    return {"ok": True, "payment_status": status, "fee_paid": fee_paid, "visit_fee": actual_fee}


# =====================================================================
# ENHANCED APPOINTMENTS (date-range filtering)
# =====================================================================


@app.get("/api/appointments/filtered")
def list_appointments_filtered(
    period: str = "today",
    date_from: str = "",
    date_to: str = "",
    limit: int = 500,
) -> dict[str, Any]:
    """List appointments with period filtering: today, week, month, custom."""
    limit = min(1000, max(1, int(limit or 500)))
    where_clauses = []
    params: list[Any] = []

    if period == "today":
        where_clauses.append("date(a.scheduled_at) = date('now', 'localtime')")
    elif period == "week":
        where_clauses.append("date(a.scheduled_at) >= date('now', 'localtime', '-7 days')")
        where_clauses.append("date(a.scheduled_at) <= date('now', 'localtime', '+7 days')")
    elif period == "month":
        where_clauses.append("strftime('%Y-%m', a.scheduled_at) = strftime('%Y-%m', 'now', 'localtime')")
    elif period == "custom":
        if date_from:
            where_clauses.append("date(a.scheduled_at) >= ?")
            params.append(date_from)
        if date_to:
            where_clauses.append("date(a.scheduled_at) <= ?")
            params.append(date_to)

    where_sql = (" WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"""SELECT a.*, p.nom, p.prenom, p.code, p.telephone
            FROM appointments a
            LEFT JOIN patients p ON p.id = a.patient_id
            {where_sql}
            ORDER BY a.status = 'urgent' DESC, a.scheduled_at ASC
            LIMIT ?""",
            [*params, limit],
        ).fetchall())
        counts = conn.execute(
            f"SELECT COUNT(*) as total, SUM(CASE WHEN a.status='urgent' THEN 1 ELSE 0 END) as urgent FROM appointments a{where_sql}",
            params,
        ).fetchone()
    return {"rows": rows, "total": counts["total"] if counts else 0, "urgent": counts["urgent"] if counts else 0}


@app.get("/api/visits/today")
def list_visits_today(date: str = "") -> dict[str, Any]:
    """
    Return all visits for a given date (default: today) joined with the patient record.
    Used by the 'Patients vus aujourd'hui' page.
    """
    target = date or ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            """
            SELECT
                v.id AS visit_id,
                v.date_visite,
                v.motif,
                v.diagnostics,
                v.traitements,
                v.visit_type,
                v.visit_fee,
                v.fee_paid,
                v.payment_status,
                v.mode_paiement,
                v.patient_id AS patient_id,
                p.id AS joined_patient_id,
                p.code,
                p.nom,
                p.prenom,
                p.telephone,
                p.age,
                p.sexe
            FROM visits v
            LEFT JOIN patients p ON p.id = v.patient_id
            WHERE date(v.date_visite) = CASE WHEN ? = '' THEN date('now','localtime') ELSE date(?) END
            ORDER BY v.date_visite ASC
            """,
            (target, target),
        ).fetchall())

        total_fees = sum(float(r.get("visit_fee") or 0) for r in rows)
        total_paid = sum(float(r.get("fee_paid") or 0) for r in rows)
        total_due = max(total_fees - total_paid, 0)

    return {
        "rows": rows,
        "count": len(rows),
        "total_fees": total_fees,
        "total_paid": total_paid,
        "total_due": total_due,
        "date": target or None,
    }


@app.get("/api/patients/{patient_id}/quick-summary")
def patient_quick_summary(patient_id: int) -> dict[str, Any]:
    """
    Compact summary used by the patient details modal in 'Liste des patients'.
    """
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient introuvable")
        last_visit = conn.execute(
            "SELECT * FROM visits WHERE patient_id = ? ORDER BY date_visite DESC LIMIT 1",
            (patient_id,),
        ).fetchone()
        last_prescription = conn.execute(
            "SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY created_at DESC LIMIT 1",
            (patient_id,),
        ).fetchone()
        documents_count = conn.execute(
            "SELECT COUNT(*) AS total FROM documents WHERE patient_id = ?",
            (patient_id,),
        ).fetchone()["total"]
        fees = conn.execute(
            """SELECT
                COALESCE(SUM(visit_fee), 0) AS total_fees,
                COALESCE(SUM(fee_paid), 0) AS total_paid,
                COUNT(*) AS visit_count
            FROM visits WHERE patient_id = ?""",
            (patient_id,),
        ).fetchone()
    total_fees = float(fees["total_fees"] or 0)
    total_paid = float(fees["total_paid"] or 0)
    return {
        "patient": dict(patient),
        "last_visit": dict(last_visit) if last_visit else None,
        "last_prescription": dict(last_prescription) if last_prescription else None,
        "documents_count": documents_count,
        "visit_count": int(fees["visit_count"] or 0),
        "total_fees": total_fees,
        "total_paid": total_paid,
        "total_due": max(total_fees - total_paid, 0),
    }


@app.get("/api/finance/today-summary")
def finance_today_summary() -> dict[str, Any]:
    """Compact finance stats for the 'Patients vus aujourd'hui' cards."""
    with connect() as conn:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS visits,
                COALESCE(SUM(visit_fee), 0) AS total_fees,
                COALESCE(SUM(fee_paid), 0) AS total_paid
            FROM visits
            WHERE date(date_visite) = date('now','localtime')
            """
        ).fetchone()
    total_fees = float(row["total_fees"] or 0)
    total_paid = float(row["total_paid"] or 0)
    return {
        "visits": int(row["visits"] or 0),
        "total_fees": total_fees,
        "total_paid": total_paid,
        "total_due": max(total_fees - total_paid, 0),
    }


# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
# DATA MIGRATION / IMPORT API
# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

from backend.migration.connectors import ConnectorFactory
from backend.migration.backup import create_backup, list_import_backups, restore_backup
from backend.migration.importer import ImportEngine, detect_duplicates, _apply_mapping

_IMPORT_SESSION: dict = {}  # in-memory session per job_id


@app.post("/api/import/upload")
async def import_upload(file: UploadFile = File(...)):
    """Step 2: Upload file (CSV / Excel / SQLite / JSON). Returns tables + sample columns."""
    try:
        content = await file.read()
        fname = file.filename or "upload"
        ext = Path(fname).suffix.lstrip(".").lower()
        source_map = {"csv": "csv", "xlsx": "excel", "xls": "excel",
                      "sqlite3": "sqlite", "sqlite": "sqlite", "db": "sqlite",
                      "json": "json"}
        source_type = source_map.get(ext, ext)
        result = ConnectorFactory.from_file(source_type, content, fname)
        # store in session
        session_id = secrets.token_hex(8)
        _IMPORT_SESSION[session_id] = {
            "source_type": source_type, "filename": fname,
            "tables": result["tables"], "columns": result["columns"],
            "rows": result["rows"], "total": result["total"],
        }
        return {
            "session_id": session_id,
            "source_type": source_type,
            "tables": result["tables"],
            "columns": result["columns"],
            "total": result["total"],
            "sample": {t: result["rows"][t][:5] for t in result["tables"]},
        }
    except Exception as e:
        raise HTTPException(400, f"Erreur lecture fichier: {e}")


@app.post("/api/import/connect-db")
async def import_connect_db(body: dict = Body(...)):
    """Step 2 (DB): Connect to external MySQL / PostgreSQL / SQL Server."""
    try:
        result = ConnectorFactory.from_db(
            body["source_type"], body["host"], int(body.get("port", 3306)),
            body["user"], body["password"], body["database"],
            body.get("tables"),
        )
        session_id = secrets.token_hex(8)
        _IMPORT_SESSION[session_id] = {
            "source_type": body["source_type"],
            "filename": body["database"],
            "tables": result["tables"],
            "columns": result["columns"],
            "rows": result["rows"],
            "total": result["total"],
        }
        return {
            "session_id": session_id,
            "tables": result["tables"],
            "columns": result["columns"],
            "total": result["total"],
            "sample": {t: result["rows"][t][:5] for t in result["tables"]},
        }
    except Exception as e:
        raise HTTPException(400, f"Connexion impossible: {e}")


@app.get("/api/import/session/{session_id}")
def import_session_info(session_id: str):
    s = _IMPORT_SESSION.get(session_id)
    if not s:
        raise HTTPException(404, "Session expirÃ©e. Re-uploadez le fichier.")
    return {"tables": s["tables"], "columns": s["columns"], "total": s["total"]}


@app.post("/api/import/preview")
async def import_preview(body: dict = Body(...)):
    """Step 4-5: Preview mapped data with duplicate detection (first 50 rows)."""
    session_id = body.get("session_id", "")
    s = _IMPORT_SESSION.get(session_id)
    if not s:
        raise HTTPException(404, "Session expirÃ©e.")
    table = body.get("table", s["tables"][0] if s["tables"] else "")
    rows = s["rows"].get(table, [])
    patient_mapping = body.get("patient_mapping", {})
    source_name = s.get("filename") or s.get("source_name") or "import"
    engine = ImportEngine(str(DB_PATH))
    preview = engine.preview_with_duplicates(
        rows, patient_mapping, limit=50,
        source_name=source_name, old_table=table,
    )
    return {
        "rows": preview["rows"],
        "stats": preview["stats"],
        "total_source": s["total"].get(table, len(rows)),
    }


@app.post("/api/import/execute")
async def import_execute(body: dict = Body(...)):
    """Step 7: Execute import (dry_run or real). Creates backup first."""
    session_id = body.get("session_id", "")
    s = _IMPORT_SESSION.get(session_id)
    if not s:
        raise HTTPException(404, "Session expirÃ©e.")

    patient_table = body.get("patient_table", s["tables"][0] if s["tables"] else "")
    visit_table = body.get("visit_table", "")
    appointment_table = body.get("appointment_table", "")
    medication_table = body.get("medication_table", "")
    payment_table = body.get("payment_table", "")
    patient_mapping: dict = body.get("patient_mapping", {})
    visit_mapping: dict = body.get("visit_mapping", {})
    appointment_mapping: dict = body.get("appointment_mapping", {})
    medication_mapping: dict = body.get("medication_mapping", {})
    payment_mapping: dict = body.get("payment_mapping", {})
    on_duplicate: str = body.get("on_duplicate", "skip")
    dry_run: bool = bool(body.get("dry_run", False))

    patient_rows = s["rows"].get(patient_table, [])
    visit_rows = s["rows"].get(visit_table, []) if visit_table else []
    appointment_rows = s["rows"].get(appointment_table, []) if appointment_table else None
    medication_rows = s["rows"].get(medication_table, []) if medication_table else None
    payment_rows = s["rows"].get(payment_table, []) if payment_table else None

    backup_path_str = ""
    if not dry_run:
        try:
            bp = create_backup(DB_PATH, BACKUPS, label="pre_import")
            backup_path_str = str(bp)
        except Exception as e:
            raise HTTPException(500, f"Sauvegarde Ã©chouÃ©e: {e}")

    with connect() as conn:
        cur = conn.execute(
            """INSERT INTO import_jobs
               (source_type, source_name, status, dry_run, on_duplicate,
                patients_total, backup_path, mapping_json, created_at)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (s["source_type"], s.get("filename"), "running", int(dry_run),
             on_duplicate, len(patient_rows), backup_path_str,
             json.dumps({"patient": patient_mapping, "visit": visit_mapping}),
             now_iso()),
        )
        job_id = cur.lastrowid
        conn.commit()

    source_name = s.get("filename") or s.get("source_name") or "import"
    source_type = s.get("source_type", "file")
    try:
        engine = ImportEngine(str(DB_PATH))
        result = engine.execute(
            job_id, patient_rows, patient_mapping,
            visit_rows, visit_mapping,
            on_duplicate=on_duplicate, dry_run=dry_run,
            source_name=source_name, source_type=source_type,
            patient_table=patient_table, visit_table=visit_table,
            appointment_rows=appointment_rows, appointment_mapping=appointment_mapping,
            appointment_table=appointment_table,
            medication_rows=medication_rows, medication_mapping=medication_mapping,
            payment_rows=payment_rows, payment_mapping=payment_mapping,
            payment_table=payment_table,
        )
        if not dry_run:
            with connect() as conn:
                conn.execute(
                    """UPDATE import_jobs SET status='done',
                       patients_imported=?, patients_skipped=?, patients_merged=?,
                       patients_updated=?, visits_imported=?, errors=?, finished_at=? WHERE id=?""",
                    (result["patients"]["imported"], result["patients"]["skipped"],
                     result["patients"].get("merged", 0), result["patients"].get("updated", 0),
                     result["visits"]["imported"],
                     json.dumps(result["patients"]["errors"] + result["visits"]["errors"]),
                     now_iso(), job_id),
                )
                conn.commit()
        return {"job_id": job_id, "backup_path": backup_path_str, **result}
    except Exception as e:
        with connect() as conn:
            conn.execute("UPDATE import_jobs SET status='error', errors=?, finished_at=? WHERE id=?",
                         (str(e)[:2000], now_iso(), job_id))
            conn.commit()
        raise HTTPException(500, f"Erreur import: {e}")


@app.get("/api/import/jobs")
def import_list_jobs():
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            "SELECT * FROM import_jobs ORDER BY created_at DESC LIMIT 50"
        ).fetchall())
    return {"rows": rows}


@app.get("/api/import/jobs/{job_id}")
def import_job_detail(job_id: int):
    with connect() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
        if not job:
            raise HTTPException(404, "Job introuvable")
        logs = rows_to_dicts(conn.execute(
            "SELECT * FROM import_logs WHERE job_id=? ORDER BY id DESC LIMIT 200",
            (job_id,)
        ).fetchall())
    return {"job": dict(job), "logs": logs}


@app.post("/api/import/rollback/{job_id}")
def import_rollback(job_id: int):
    with connect() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
        if not job:
            raise HTTPException(404, "Job introuvable")
        backup_path = job["backup_path"] or ""
    if not backup_path or not Path(backup_path).exists():
        raise HTTPException(400, "Aucune sauvegarde disponible pour ce job")
    try:
        restore_backup(Path(backup_path), DB_PATH)
        return {"ok": True, "message": f"Base restaurÃ©e depuis: {Path(backup_path).name}"}
    except Exception as e:
        raise HTTPException(500, f"Rollback Ã©chouÃ©: {e}")


@app.get("/api/import/backups")
def import_list_backups():
    return {"backups": list_import_backups(BACKUPS)}


@app.get("/api/import/report/{job_id}")
def import_report(job_id: int):
    with connect() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
        if not job:
            raise HTTPException(404, "Job introuvable")
        job_dict = dict(job)
        errors = json.loads(job_dict.get("errors") or "[]")
        mapping = json.loads(job_dict.get("mapping_json") or "{}")
        logs_count = conn.execute(
            "SELECT COUNT(*) as n FROM import_logs WHERE job_id=?", (job_id,)
        ).fetchone()["n"]
    return {
        "job": job_dict,
        "errors": errors[:50],
        "mapping": mapping,
        "logs_count": logs_count,
        "summary": {
            "source": job_dict.get("source_name"),
            "type": job_dict.get("source_type"),
            "patients_imported": job_dict.get("patients_imported", 0),
            "patients_skipped": job_dict.get("patients_skipped", 0),
            "patients_merged": job_dict.get("patients_merged", 0),
            "visits_imported": job_dict.get("visits_imported", 0),
            "total_errors": len(errors),
            "dry_run": bool(job_dict.get("dry_run")),
            "status": job_dict.get("status"),
            "started": job_dict.get("created_at"),
            "finished": job_dict.get("finished_at"),
        },
    }


# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
# SETUP WIZARD + SPECIALITY API
# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

@app.get("/api/setup/status")
def setup_status():
    """Returns whether first-launch setup is complete and current speciality."""
    with connect() as conn:
        done = get_setting("SETUP_COMPLETE")
        speciality = get_setting("DOCTOR_SPECIALITY_ID") or "cardiologie"
        hijama_enabled = hijama_management_enabled()
        # Auto-complete: if DB has patients already, consider setup done
        if not done:
            count = conn.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
            if count > 0:
                conn.execute("INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)", ("SETUP_COMPLETE", "1"))
                conn.execute("INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)", ("DOCTOR_SPECIALITY_ID", speciality))
                conn.commit()
                done = "1"
        return {"setup_complete": bool(done), "speciality": speciality, "hijama_enabled": hijama_enabled}


@app.post("/api/setup/complete")
def setup_complete(body: dict):
    """Save first-launch configuration and mark setup as done."""
    mapping = {
        "speciality":      "DOCTOR_SPECIALITY_ID",
        "doctor_name":     "DOCTOR_NAME",
        "doctor_order":    "DOCTOR_ORDER_NUMBER",
        "doctor_phone":    "DOCTOR_PHONE",
        "doctor_email":    "DOCTOR_EMAIL",
        "doctor_address":  "DOCTOR_ADDRESS",
        "clinic_name":     "CLINIC_NAME",
        "logo_b64":        "DOCTOR_LOGO_B64",
    }
    for field, key in mapping.items():
        val = body.get(field, "")
        if val:
            set_setting(key, val)
            if key == "DOCTOR_SPECIALITY_ID":
                set_setting("DOCTOR_SPECIALTY", speciality_display_label(val))
            if key == "CLINIC_NAME":
                set_setting("CABINET_NAME", val)
    set_setting("SETUP_COMPLETE", "1")
    if "hijama_management_enabled" in body:
        set_setting("HIJAMA_MANAGEMENT_ENABLED", "1" if body.get("hijama_management_enabled") else "0")
    data_mode = body.get("data_mode", "new")
    return {"ok": True, "speciality": body.get("speciality", "cardiologie"), "data_mode": data_mode}


@app.post("/api/setup/restore")
async def setup_restore(file: UploadFile = File(...)) -> dict[str, Any]:
    """Restore a SQLite backup file as the main database."""
    import shutil
    from pathlib import Path

    fname = Path(file.filename or "").name
    if not fname.lower().endswith(".sqlite3"):
        raise HTTPException(400, "Fichier invalide. Veuillez sÃ©lectionner une sauvegarde .sqlite3.")

    tmp_path = DATA / f"_restore_tmp_{secrets.token_hex(6)}.sqlite3"
    try:
        content = await file.read()
        tmp_path.write_bytes(content)
        # Validate SQLite format
        try:
            with sqlite3.connect(str(tmp_path)) as test_conn:
                test_conn.execute("SELECT name FROM sqlite_master WHERE type='table' LIMIT 1")
        except Exception:
            raise HTTPException(400, "Le fichier n'est pas une base SQLite valide.")

        # Backup current DB before overwrite
        if DB_PATH.is_file():
            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            pre_restore = BACKUPS / f"pre_restore_{ts}.sqlite3"
            BACKUPS.mkdir(parents=True, exist_ok=True)

            shutil.copy2(DB_PATH, pre_restore)

        # Replace DB
        shutil.copy2(tmp_path, DB_PATH)

        # Re-run migrations to bring schema up to date
        init_db()

        # Mark setup complete
        with connect() as conn:
            conn.execute("INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)", ("SETUP_COMPLETE", "1"))
            conn.commit()

        return {"ok": True, "message": "Base restaurÃ©e avec succÃ¨s.", "tables_checked": True}
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


@app.get("/api/speciality/config")
def get_speciality_config():
    """Returns the current doctor speciality ID and settings."""
    spec = get_setting("DOCTOR_SPECIALITY_ID") or "cardiologie"
    name = get_setting("DOCTOR_NAME") or ""
    clinic = get_setting("CLINIC_NAME") or ""
    return {"speciality": spec, "doctor_name": name, "clinic_name": clinic}


@app.get("/api/patients/{patient_id}/specialty-data")
def get_specialty_data(patient_id: int):
    """Get speciality-specific data for a patient."""
    with connect() as conn:
        row = conn.execute(
            "SELECT data_json FROM patient_specialty_data WHERE patient_id = ?",
            (patient_id,)
        ).fetchone()
        if row:
            try:
                import json as _json
                return {"data": _json.loads(row["data_json"] or "{}")}
            except Exception:
                pass
        return {"data": {}}


@app.put("/api/patients/{patient_id}/specialty-data")
def save_specialty_data(patient_id: int, body: dict):
    """Save speciality-specific data for a patient."""
    import json as _json
    speciality = body.get("speciality", "generaliste")
    data = body.get("data", {})
    with connect() as conn:
        conn.execute("""
            INSERT INTO patient_specialty_data(patient_id, speciality, data_json, updated_at)
            VALUES(?,?,?,CURRENT_TIMESTAMP)
            ON CONFLICT(patient_id, speciality) DO UPDATE SET
              data_json=excluded.data_json,
              updated_at=excluded.updated_at
        """, (patient_id, speciality, _json.dumps(data, ensure_ascii=False)))
        conn.commit()
    return {"ok": True}


# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
# PRODUCTION FIX BLOCK â€” Doctors / Diagnostic / Patient sub-endpoints
# Added per senior-engineer audit. All queries are safe (try/except on
# optional columns) and never delete/reset existing data.
# â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

def _ensure_doctors_table() -> None:
    with connect() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS doctors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            speciality TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            address TEXT DEFAULT '',
            order_number TEXT DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        count = conn.execute("SELECT COUNT(*) AS c FROM doctors").fetchone()["c"]
        if count == 0:
            settings = {r["key"]: r["value"] for r in conn.execute(
                "SELECT key, value FROM app_settings"
            ).fetchall()}
            name = (settings.get("DOCTOR_NAME") or "").strip()
            if name:
                conn.execute("""INSERT INTO doctors
                   (name, speciality, phone, email, address, order_number, is_active, is_default)
                   VALUES (?,?,?,?,?,?,1,1)""",
                   (name,
                    settings.get("DOCTOR_SPECIALTY", ""),
                    settings.get("DOCTOR_PHONE", ""),
                    settings.get("DOCTOR_EMAIL", ""),
                    settings.get("DOCTOR_ADDRESS", ""),
                    settings.get("DOCTOR_ORDER_NUMBER", "")))

try:
    _ensure_doctors_table()
except Exception:
    pass  # Will retry inside endpoints; safe on fresh/empty DB


@app.get("/api/diagnostic/full-data")
def diagnostic_full_data() -> dict[str, Any]:
    """Production diagnostic: lists all tables, row counts, sample IDs, orphan FKs."""
    expected = [
        "patients", "visits", "documents", "prescriptions", "prescription_items",
        "appointments", "hijama_appointments", "hijri_calendar_cache", "medicines_db", "doctors", "visit_types", "bilans",
        "prescription_templates", "document_templates", "users", "app_settings",
        "old_record_links", "import_jobs",
    ]
    with connect() as conn:
        existing = {r["name"] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        ).fetchall()}
        tables_info: dict[str, Any] = {}
        for tbl in sorted(existing):
            try:
                count = conn.execute(f"SELECT COUNT(*) AS c FROM {tbl}").fetchone()["c"]
                sample: list[Any] = []
                try:
                    cols = [c["name"] for c in conn.execute(f"PRAGMA table_info({tbl})").fetchall()]
                    if "id" in cols and count:
                        sample = [r["id"] for r in conn.execute(
                            f"SELECT id FROM {tbl} ORDER BY id DESC LIMIT 5"
                        ).fetchall()]
                except Exception:
                    pass
                tables_info[tbl] = {"row_count": count, "sample_ids": sample}
            except Exception as e:
                tables_info[tbl] = {"row_count": -1, "error": str(e)}
        orphans: dict[str, int] = {}
        for name, sql in [
            ("visits_no_patient",        "SELECT COUNT(*) AS c FROM visits v LEFT JOIN patients p ON p.id=v.patient_id WHERE p.id IS NULL"),
            ("prescriptions_no_patient", "SELECT COUNT(*) AS c FROM prescriptions x LEFT JOIN patients p ON p.id=x.patient_id WHERE p.id IS NULL"),
            ("appointments_no_patient",  "SELECT COUNT(*) AS c FROM appointments a LEFT JOIN patients p ON p.id=a.patient_id WHERE p.id IS NULL"),
            ("documents_no_patient",     "SELECT COUNT(*) AS c FROM documents d LEFT JOIN patients p ON p.id=d.patient_id WHERE p.id IS NULL"),
            ("rx_items_no_rx",           "SELECT COUNT(*) AS c FROM prescription_items pi LEFT JOIN prescriptions pr ON pr.id=pi.prescription_id WHERE pr.id IS NULL"),
        ]:
            try:
                orphans[name] = conn.execute(sql).fetchone()["c"]
            except Exception:
                orphans[name] = -1
        missing = [t for t in expected if t not in existing]
    return {
        "active_db_path": str(DB_PATH),
        "tables": sorted(existing),
        "row_counts": tables_info,
        "missing_tables": missing,
        "orphans": orphans,
        "checked_at": now_iso(),
    }


@app.get("/api/doctors")
def list_doctors(active_only: int = 0) -> dict[str, Any]:
    where = "WHERE is_active=1" if active_only else ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"SELECT * FROM doctors {where} ORDER BY is_default DESC, name"
        ).fetchall())
    return {"rows": rows}


@app.post("/api/doctors", status_code=201)
def create_doctor(payload: dict) -> dict[str, Any]:
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Le nom du mÃ©decin est requis")
    is_default = int(bool(payload.get("is_default", 0)))
    with connect() as conn:
        cur = conn.execute("""INSERT INTO doctors
            (name, speciality, phone, email, address, order_number, is_active, is_default)
            VALUES (?,?,?,?,?,?,?,?)""",
            (name,
             payload.get("speciality", ""), payload.get("phone", ""),
             payload.get("email", ""),      payload.get("address", ""),
             payload.get("order_number", ""),
             int(bool(payload.get("is_active", 1))),
             is_default))
        if is_default:
            conn.execute("UPDATE doctors SET is_default=0 WHERE id != ?", (cur.lastrowid,))
    return {"id": cur.lastrowid}


@app.put("/api/doctors/{doctor_id}")
def update_doctor(doctor_id: int, payload: dict) -> dict[str, Any]:
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Le nom du mÃ©decin est requis")
    is_default = int(bool(payload.get("is_default", 0)))
    with connect() as conn:
        cur = conn.execute("""UPDATE doctors SET name=?, speciality=?, phone=?, email=?,
            address=?, order_number=?, is_active=?, is_default=?, updated_at=CURRENT_TIMESTAMP
            WHERE id=?""",
            (name,
             payload.get("speciality", ""), payload.get("phone", ""),
             payload.get("email", ""),      payload.get("address", ""),
             payload.get("order_number", ""),
             int(bool(payload.get("is_active", 1))),
             is_default, doctor_id))
        if cur.rowcount == 0:
            raise HTTPException(404, "MÃ©decin introuvable")
        if is_default:
            conn.execute("UPDATE doctors SET is_default=0 WHERE id != ?", (doctor_id,))
    return {"ok": True}


@app.delete("/api/doctors/{doctor_id}")
def deactivate_doctor(doctor_id: int) -> dict[str, Any]:
    """Soft-delete: deactivates instead of removing to preserve historical FKs."""
    with connect() as conn:
        cur = conn.execute(
            "UPDATE doctors SET is_active=0, is_default=0, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (doctor_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, "MÃ©decin introuvable")
    return {"ok": True}


@app.get("/api/type-actes")
def list_type_actes(active_only: int = 1) -> dict[str, Any]:
    where = "WHERE active=1" if active_only else ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"SELECT id, name, price, active FROM visit_types {where} ORDER BY name"
        ).fetchall())
    return {"rows": rows}


@app.get("/api/templates")
def list_all_templates_combined() -> dict[str, Any]:
    """Returns prescription templates and document templates in one payload."""
    with connect() as conn:
        prescriptions: list[Any] = []
        documents: list[Any] = []
        try:
            prescriptions = rows_to_dicts(conn.execute(
                "SELECT id, name, category, items_json, created_at FROM prescription_templates ORDER BY category, name"
            ).fetchall())
            for p in prescriptions:
                try:
                    p["items"] = json.loads(p.get("items_json") or "[]")
                except Exception:
                    p["items"] = []
        except Exception:
            pass
        try:
            documents = rows_to_dicts(conn.execute(
                "SELECT * FROM document_templates ORDER BY name"
            ).fetchall())
        except Exception:
            pass
    return {"prescriptions": prescriptions, "documents": documents}


@app.get("/api/patients/{patient_id}/full")
def patient_full(patient_id: int) -> dict[str, Any]:
    """Complete patient dossier: identity + antecedents + visits + ordonnances +
    documents + appointments + bilans + last visit + cardio summary + stats."""
    with connect() as conn:
        patient = conn.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
        if not patient:
            raise HTTPException(404, "Patient introuvable")
        visits = rows_to_dicts(conn.execute(
            "SELECT * FROM visits WHERE patient_id=? ORDER BY date_visite DESC", (patient_id,)
        ).fetchall())
        documents = rows_to_dicts(conn.execute(
            "SELECT * FROM documents WHERE patient_id=? ORDER BY uploaded_at DESC", (patient_id,)
        ).fetchall())
        prescriptions = rows_to_dicts(conn.execute(
            "SELECT * FROM prescriptions WHERE patient_id=? ORDER BY created_at DESC", (patient_id,)
        ).fetchall())
        appointments = rows_to_dicts(conn.execute(
            "SELECT * FROM appointments WHERE patient_id=? ORDER BY scheduled_at DESC", (patient_id,)
        ).fetchall())
        bilans: list[Any] = []
        try:
            bilans = rows_to_dicts(conn.execute(
                "SELECT * FROM bilans WHERE patient_id=? ORDER BY created_at DESC", (patient_id,)
            ).fetchall())
        except Exception:
            pass
        cardio = cardio_summary_for_patient(conn, patient_id)
    last_visit = visits[0] if visits else None
    return {
        "patient": dict(patient),
        "visits": visits,
        "documents": documents,
        "prescriptions": prescriptions,
        "appointments": appointments,
        "bilans": bilans,
        "cardio": cardio,
        "last_visit": last_visit,
        "stats": {
            "visits_count": len(visits),
            "prescriptions_count": len(prescriptions),
            "documents_count": len(documents),
            "appointments_count": len(appointments),
            "bilans_count": len(bilans),
        },
    }


@app.get("/api/patients/{patient_id}/antecedents")
def get_patient_antecedents(patient_id: int) -> dict[str, Any]:
    with connect() as conn:
        row = conn.execute("""SELECT id, allergies, maladies, antecedents,
            antecedents_chirurgicaux, antecedents_familiaux, antecedents_gyneco,
            autres_antecedents, tabagisme, alcool, sport, notes_importantes
            FROM patients WHERE id=?""", (patient_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Patient introuvable")
    return dict(row)


@app.put("/api/patients/{patient_id}/antecedents")
def update_patient_antecedents(patient_id: int, payload: dict) -> dict[str, Any]:
    fields = ["allergies", "maladies", "antecedents", "antecedents_chirurgicaux",
              "antecedents_familiaux", "antecedents_gyneco", "autres_antecedents",
              "tabagisme", "alcool", "sport", "notes_importantes"]
    sets = ", ".join(f"{f}=?" for f in fields)
    values = [payload.get(f, "") or "" for f in fields] + [patient_id]
    with connect() as conn:
        cur = conn.execute(
            f"UPDATE patients SET {sets}, updated_at=CURRENT_TIMESTAMP WHERE id=?", values)
        if cur.rowcount == 0:
            raise HTTPException(404, "Patient introuvable")
    return {"ok": True}


@app.get("/api/patients/{patient_id}/payments")
def get_patient_payments(patient_id: int) -> dict[str, Any]:
    """All visits with payment info for rÃ¨glement view."""
    with connect() as conn:
        if not conn.execute("SELECT id FROM patients WHERE id=?", (patient_id,)).fetchone():
            raise HTTPException(404, "Patient introuvable")
        raw_rows = rows_to_dicts(conn.execute(
            """
            SELECT
                v.id,
                v.date_visite,
                v.motif,
                v.visit_type,
                COALESCE(v.visit_fee, 0) AS visit_fee,
                COALESCE(v.fee_paid, 0) AS fee_paid,
                COALESCE(NULLIF(v.payment_status, ''), 'pending') AS payment_status,
                COALESCE(NULLIF(v.mode_paiement, ''), '') AS mode_paiement,
                vt.id AS tarif_id,
                vt.name AS tarif_name,
                vt.price AS tarif_db
            FROM visits v
            LEFT JOIN visit_types vt
              ON lower(trim(COALESCE(vt.name, ''))) = lower(trim(COALESCE(v.visit_type, '')))
            WHERE v.patient_id = ?
            ORDER BY v.date_visite DESC, v.id DESC
            """,
            (patient_id,),
        ).fetchall())
    rows: list[dict[str, Any]] = []
    for row in raw_rows:
        montant = float(row.get("visit_fee") or 0)
        paid = float(row.get("fee_paid") or 0)
        rows.append({
            **row,
            "type_consultation": row.get("visit_type") or "Consultation",
            "type_acte": row.get("visit_type") or "Consultation",
            "acte": row.get("motif") or row.get("visit_type") or "Consultation",
            "montant": round(montant, 2),
            "paye": round(paid, 2),
            "reste": round(max(montant - paid, 0), 2),
            "tarif_db": round(float(row.get("tarif_db") or 0), 2) if row.get("tarif_db") is not None else None,
            "statut": row.get("payment_status") or "pending",
        })
    current_visit = rows[0] if rows else None
    total_fee = sum(r["montant"] for r in rows)
    total_paid = sum(r["paye"] for r in rows)
    return {
        "current_visit": current_visit,
        "rows": rows,
        "total_fee": round(total_fee, 2),
        "total_paid": round(total_paid, 2),
        "total_unpaid": round(max(total_fee - total_paid, 0), 2),
    }


@app.get("/api/patients/{patient_id}/historique")
def get_patient_historique(patient_id: int) -> dict[str, Any]:
    """Unified timeline: visits + prescriptions + documents + appointments."""
    with connect() as conn:
        if not conn.execute("SELECT id FROM patients WHERE id=?", (patient_id,)).fetchone():
            raise HTTPException(404, "Patient introuvable")
        events: list[dict[str, Any]] = []
        for v in conn.execute(
            """SELECT id, date_visite, motif, diagnostics,
                      visit_fee, fee_paid, payment_status, mode_paiement
               FROM visits WHERE patient_id=?""",
            (patient_id,)).fetchall():
            events.append({"type": "visit", "id": v["id"], "date": v["date_visite"],
                           "title": v["motif"] or "Consultation",
                           "summary": (v["diagnostics"] or "")[:200],
                           "visit_fee": v["visit_fee"],
                           "fee_paid": v["fee_paid"],
                           "payment_status": v["payment_status"],
                           "mode_paiement": v["mode_paiement"]})
        for r in conn.execute(
            "SELECT id, created_at, lines FROM prescriptions WHERE patient_id=?",
            (patient_id,)).fetchall():
            events.append({"type": "prescription", "id": r["id"], "date": r["created_at"],
                           "title": "Ordonnance",
                           "summary": (r["lines"] or "")[:140]})
        try:
            for d in conn.execute(
                "SELECT id, uploaded_at, type_document, original_name FROM documents WHERE patient_id=?",
                (patient_id,)).fetchall():
                events.append({"type": "document", "id": d["id"], "date": d["uploaded_at"],
                               "title": d["type_document"] or "Document",
                               "summary": d["original_name"] or ""})
        except Exception:
            pass
        try:
            for a in conn.execute(
                "SELECT id, scheduled_at, motif, status FROM appointments WHERE patient_id=?",
                (patient_id,)).fetchall():
                events.append({"type": "appointment", "id": a["id"], "date": a["scheduled_at"],
                               "title": "Rendez-vous",
                               "summary": " Â· ".join(filter(None, [a["motif"], a["status"]]))})
        except Exception:
            pass
    events.sort(key=lambda e: (e.get("date") or ""), reverse=True)
    return {"events": events, "total": len(events)}


@app.post("/api/admin/fix-name-swap")
def fix_name_swap(dry_run: int = 0) -> dict[str, Any]:
    """Swap nom/prenom for patients where they appear reversed.

    Heuristic: legacy import had columns swapped for some records. Detect rows
    where `nom` is mostly lowercase/Titlecase AND `prenom` is mostly UPPERCASE,
    then swap them. Returns the count of fixed patients.
    """
    fixed: list[dict[str, Any]] = []
    with connect() as conn:
        rows = conn.execute("SELECT id, nom, prenom FROM patients WHERE nom IS NOT NULL AND prenom IS NOT NULL").fetchall()
        for r in rows:
            nom = (r["nom"] or "").strip()
            prenom = (r["prenom"] or "").strip()
            if not nom or not prenom:
                continue
            # Heuristic: prenom appears to be the family name (all-uppercase, â‰¥3 chars)
            # and nom appears to be the first name (not all-uppercase, has lowercase).
            prenom_is_upper = prenom == prenom.upper() and len(prenom) >= 3 and any(c.isalpha() for c in prenom)
            nom_has_lower = any(c.islower() for c in nom)
            if prenom_is_upper and nom_has_lower:
                new_nom = prenom.upper()
                new_prenom = nom[:1].upper() + nom[1:].lower() if nom else nom
                fixed.append({"id": r["id"], "old_nom": nom, "old_prenom": prenom, "new_nom": new_nom, "new_prenom": new_prenom})
                if not dry_run:
                    conn.execute("UPDATE patients SET nom=?, prenom=? WHERE id=?", (new_nom, new_prenom, r["id"]))
        if not dry_run:
            conn.commit()
    return {"dry_run": bool(dry_run), "total_fixed": len(fixed), "sample": fixed[:20]}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” DIAGNOSTICS CATALOG
# =====================================================================

@app.get("/api/diagnostics-catalog")
def list_diagnostics_catalog(active_only: int = 0) -> dict[str, Any]:
    where = "WHERE active=1" if active_only else ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"SELECT id, code, name, category, active, created_at FROM diagnostics_catalog {where} ORDER BY category, name"
        ).fetchall())
    return {"rows": rows}

@app.post("/api/diagnostics-catalog", status_code=201)
def create_diagnostic(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Nom requis")
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO diagnostics_catalog (code, name, category) VALUES (?, ?, ?)",
            (payload.get("code", ""), name, payload.get("category", "Autre")),
        )
    return {"id": cur.lastrowid, "ok": True}

@app.put("/api/diagnostics-catalog/{item_id}")
def update_diagnostic(item_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE diagnostics_catalog SET code=?, name=?, category=?, active=? WHERE id=?",
            (payload.get("code", ""), payload.get("name", ""), payload.get("category", "Autre"),
             int(payload.get("active", 1)), item_id),
        )
    return {"ok": True}

@app.delete("/api/diagnostics-catalog/{item_id}")
def delete_diagnostic(item_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM diagnostics_catalog WHERE id=?", (item_id,))
    return {"ok": True}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” TARIFS
# =====================================================================

@app.get("/api/tarifs")
def list_tarifs(active_only: int = 0) -> dict[str, Any]:
    where = "WHERE active=1" if active_only else ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"SELECT id, label, amount, category, active, created_at FROM tarifs {where} ORDER BY category, label"
        ).fetchall())
    return {"rows": rows}

@app.post("/api/tarifs", status_code=201)
def create_tarif(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    label = (payload.get("label") or "").strip()
    if not label:
        raise HTTPException(400, "LibellÃ© requis")
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO tarifs (label, amount, category) VALUES (?, ?, ?)",
            (label, float(payload.get("amount", 0)), payload.get("category", "Consultation")),
        )
    return {"id": cur.lastrowid, "ok": True}

@app.put("/api/tarifs/{item_id}")
def update_tarif(item_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE tarifs SET label=?, amount=?, category=?, active=? WHERE id=?",
            (payload.get("label", ""), float(payload.get("amount", 0)),
             payload.get("category", "Consultation"), int(payload.get("active", 1)), item_id),
        )
    return {"ok": True}

@app.delete("/api/tarifs/{item_id}")
def delete_tarif(item_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM tarifs WHERE id=?", (item_id,))
    return {"ok": True}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” ACTES CATALOG
# =====================================================================

@app.get("/api/actes-catalog")
def list_actes_catalog(active_only: int = 0) -> dict[str, Any]:
    where = "WHERE active=1" if active_only else ""
    with connect() as conn:
        rows = rows_to_dicts(conn.execute(
            f"SELECT id, code, name, price, category, active, created_at FROM actes_catalog {where} ORDER BY category, name"
        ).fetchall())
    return {"rows": rows}

@app.post("/api/actes-catalog", status_code=201)
def create_acte(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Nom requis")
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO actes_catalog (code, name, price, category) VALUES (?, ?, ?, ?)",
            (payload.get("code", ""), name, float(payload.get("price", 0)), payload.get("category", "Autre")),
        )
    return {"id": cur.lastrowid, "ok": True}

@app.put("/api/actes-catalog/{item_id}")
def update_acte(item_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE actes_catalog SET code=?, name=?, price=?, category=?, active=? WHERE id=?",
            (payload.get("code", ""), payload.get("name", ""), float(payload.get("price", 0)),
             payload.get("category", "Autre"), int(payload.get("active", 1)), item_id),
        )
    return {"ok": True}

@app.delete("/api/actes-catalog/{item_id}")
def delete_acte(item_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM actes_catalog WHERE id=?", (item_id,))
    return {"ok": True}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” BILAN CATALOG (update + delete â€” list/create already exist)
# =====================================================================

@app.put("/api/bilan-catalog/{item_id}")
def update_bilan_catalog_item(item_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "UPDATE bilan_catalog SET name=?, category=?, active=? WHERE id=?",
            (payload.get("name", ""), payload.get("category", "Autre"),
             int(payload.get("active", 1)), item_id),
        )
    return {"ok": True}

@app.delete("/api/bilan-catalog/{item_id}")
def delete_bilan_catalog_item(item_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM bilan_catalog WHERE id=?", (item_id,))
    return {"ok": True}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” VISIT TYPES (delete â€” list/create/update already exist)
# =====================================================================

@app.delete("/api/visit-types/{vt_id}")
def delete_visit_type(vt_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM visit_types WHERE id=?", (vt_id,))
    return {"ok": True}


# =====================================================================
# RÃ‰FÃ‰RENTIELS â€” MEDICINES (update + delete for medicines_db)
# =====================================================================

@app.put("/api/medicines/{med_id}")
def update_medicine(med_id: int, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            """UPDATE medicines_db SET brand_name=?, cis_code=?, cip_code=?, dci=?, active_substance=?,
               dosage_strength=?, form=?, route=?, marketing_status=?, laboratory=?, indications=?, contraindications=?,
               interactions=?, pregnancy_warnings=?, breastfeeding_warnings=?, renal_precautions=?,
               hepatic_precautions=?, rcp_link=?, specialty=?, default_posology=?, default_quantity=?,
               source=COALESCE(NULLIF(?, ''), source), last_updated=CURRENT_TIMESTAMP WHERE id=?""",
            (payload.get("brand_name", ""), payload.get("cis_code", ""), payload.get("cip_code", ""),
             payload.get("dci", ""), payload.get("active_substance", ""),
             payload.get("dosage_strength", ""), payload.get("form", ""),
             payload.get("route", ""), payload.get("marketing_status", ""), payload.get("laboratory", ""),
             payload.get("indications", ""), payload.get("contraindications", ""),
             payload.get("interactions", ""), payload.get("pregnancy_warnings", ""),
             payload.get("breastfeeding_warnings", ""), payload.get("renal_precautions", ""),
             payload.get("hepatic_precautions", ""), payload.get("rcp_link", ""),
             payload.get("specialty", ""), payload.get("default_posology", ""),
             payload.get("default_quantity", ""), payload.get("source", ""), med_id),
        )
        rebuild_medicines_fts(conn)
    return {"ok": True}

@app.delete("/api/medicines/{med_id}")
def delete_medicine(med_id: int) -> dict[str, Any]:
    with connect() as conn:
        conn.execute("DELETE FROM medicines_db WHERE id=?", (med_id,))
        rebuild_medicines_fts(conn)
    return {"ok": True}


@app.on_event("shutdown")
def on_shutdown() -> None:
    tunnel_manager.stop()
