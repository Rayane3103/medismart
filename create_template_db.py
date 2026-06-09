#!/usr/bin/env python3
"""
Create an enhanced template database for distribution.
This database includes all seed data (medications, templates, reference data)
but clears user and patient-related tables for fresh installations.
"""

import os
import sys
import shutil
import tempfile
from pathlib import Path

# Add project root to path
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

# Use a temporary directory for template creation to avoid conflicts
TEMP_DATA_DIR = ROOT / "data_temp"
TEMPLATE_DB_PATH = TEMP_DATA_DIR / "cardiologie.sqlite3"
FINAL_TEMPLATE_PATH = ROOT / "data" / "cardiologie_template.sqlite3"

os.environ.setdefault("CARDIO_APP_ROOT", str(ROOT))
os.environ.setdefault("CARDIO_BACKEND_DIR", str(ROOT / "backend"))
os.environ.setdefault("CARDIO_DATA_DIR", str(TEMP_DATA_DIR))

from backend.main import (
    init_db,
    DATA,
    BACKEND,
    DB_PATH,
    connect,
)

def clear_patient_and_user_data(conn):
    """Clear only user and patient-related data, keep reference data."""
    print("[INFO] Clearing user and patient data...")
    
    # Tables to clear (patient and user related)
    tables_to_clear = [
        'users',                    # User accounts
        'patients',                 # Patient records
        'visits',                   # Patient visits
        'documents',                # Patient documents
        'ai_document_analyses',     # AI analyses for documents
        'cardio_profiles',          # Cardio patient profiles
        'vital_signs',              # Patient vital signs
        'lab_results',              # Patient lab results
        'ecg_records',              # Patient ECG records
        'imaging_reports',          # Patient imaging reports
        'cardio_diagnoses',         # Patient diagnoses
        'followups',                # Patient follow-ups
        'prescriptions',            # Patient prescriptions
        'appointments',             # Patient appointments
        'favorite_medicines',       # User's favorite medicines
        'ai_conversations',         # AI conversations (patient-related)
        'ai_usage_logs',            # AI usage logs
        'extracted_lab_values',     # Extracted lab values
        'audit_log',                # Audit logs
        'ai_credit_logs',           # AI credit logs
    ]
    
    for table in tables_to_clear:
        try:
            conn.execute(f"DELETE FROM {table}")
            print(f"  - Cleared {table}")
        except Exception as e:
            print(f"  - Skipped {table} (may not exist): {e}")
    
    # Reset auto-increment sequences
    for table in ['users', 'patients', 'visits', 'documents', 'appointments']:
        try:
            conn.execute(f"DELETE FROM sqlite_sequence WHERE name='{table}'")
        except Exception:
            pass
    
    print("[OK] User and patient data cleared")

def create_template_database():
    """Create a fresh template database with seed data but no user/patient data."""
    
    print("=" * 60)
    print("Creating Enhanced Template Database")
    print("=" * 60)
    
    # Clean up temp directory if it exists
    if TEMP_DATA_DIR.exists():
        print(f"[INFO] Cleaning up temporary directory...")
        shutil.rmtree(TEMP_DATA_DIR)
    
    # Create temporary directory for template creation
    TEMP_DATA_DIR.mkdir(parents=True, exist_ok=True)
    print(f"[INFO] Using temporary directory: {TEMP_DATA_DIR}")
    
    # Create fresh database with full seed data, then clear user/patient data
    print(f"\n[INFO] Creating database with seed data at {TEMPLATE_DB_PATH}")
    
    # First, let me fix the medications seed bug temporarily
    import sqlite3
    original_seed = None
    
    # Temporarily patch the problematic seed function
    def patched_seed_or_refresh_medications(conn):
        """Patched version that fixes the missing name column in INSERT."""
        import json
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
                # Fixed: Added med["name"] to VALUES
                conn.execute(
                    """
                    INSERT INTO medications
                    (name, dci, class_name, indication, dosage, default_dose, contraindications, interactions, warnings)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (med["name"], *values),
                )
    
    # Patch the function temporarily
    import backend.main as main_module
    original_seed = main_module.seed_or_refresh_medications
    main_module.seed_or_refresh_medications = patched_seed_or_refresh_medications
    
    try:
        init_db()
    finally:
        # Restore original function
        main_module.seed_or_refresh_medications = original_seed
    
    # Clear user and patient data
    with connect() as conn:
        clear_patient_and_user_data(conn)
    
    # Verify no users exist
    with connect() as conn:
        user_count = conn.execute("SELECT COUNT(*) AS total FROM users").fetchone()["total"]
        patient_count = conn.execute("SELECT COUNT(*) AS total FROM patients").fetchone()["total"]
        
    print(f"\n[INFO] Database statistics:")
    print(f"  - Users: {user_count} (should be 0)")
    print(f"  - Patients: {patient_count} (should be 0)")
    
    # Get file size
    file_size = TEMPLATE_DB_PATH.stat().st_size
    print(f"  - File size: {file_size:,} bytes ({file_size / 1024:.1f} KB)")
    
    if user_count == 0 and patient_count == 0:
        # Copy to final location
        print(f"\n[INFO] Copying template to final location: {FINAL_TEMPLATE_PATH}")
        shutil.copy2(TEMPLATE_DB_PATH, FINAL_TEMPLATE_PATH)
        
        # Clean up temp directory (with error handling)
        try:
            shutil.rmtree(TEMP_DATA_DIR)
        except PermissionError:
            print(f"[WARN] Could not remove temporary directory (file in use)")
            print(f"[WARN] You can manually delete: {TEMP_DATA_DIR}")
        
        print(f"\n[OK] Enhanced template database created successfully!")
        print(f"[OK] Includes: medications, templates, reference data")
        print(f"[OK] Excludes: users, patients, patient data")
        print(f"[OK] Ready for distribution - fresh installations will show registration screen")
        print(f"\nLocation: {FINAL_TEMPLATE_PATH}")
        return True
    else:
        print(f"\n[ERROR] Template database has unexpected data!")
        print(f"[ERROR] Users: {user_count}, Patients: {patient_count}")
        # Clean up temp directory (with error handling)
        try:
            shutil.rmtree(TEMP_DATA_DIR)
        except PermissionError:
            print(f"[WARN] Could not remove temporary directory (file in use)")
        return False

if __name__ == "__main__":
    try:
        success = create_template_database()
        sys.exit(0 if success else 1)
    except Exception as e:
        print(f"\n[ERROR] Failed to create template database: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)