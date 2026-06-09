-- Migration: Add tour_de_taille field to visits table
-- Date: 2026-05-30
-- Description: Add waist circumference field between poids and taille

-- Check if column exists before adding (SQLite compatibility)
-- For SQLite, we need to recreate the table if column doesn't exist

BEGIN TRANSACTION;

-- Create new visits table with tour_de_taille
CREATE TABLE IF NOT EXISTS visits_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL,
  date_visite TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  motif TEXT,
  histoire TEXT,
  examens TEXT,
  diagnostics TEXT,
  traitements TEXT,
  tension TEXT,
  frequence_cardiaque TEXT,
  glycemie TEXT,
  poids TEXT,
  tour_de_taille TEXT,
  taille TEXT,
  visit_fee REAL NOT NULL DEFAULT 0,
  fee_paid REAL NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  visit_type TEXT,
  legacy_consultation_id INTEGER UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);

-- Copy data from old table to new table
INSERT INTO visits_new (
  id, patient_id, date_visite, motif, histoire, examens, diagnostics, traitements,
  tension, frequence_cardiaque, glycemie, poids, taille,
  visit_fee, fee_paid, payment_status, visit_type, legacy_consultation_id, created_at
)
SELECT 
  id, patient_id, date_visite, motif, histoire, examens, diagnostics, traitements,
  tension, frequence_cardiaque, glycemie, poids, taille,
  visit_fee, fee_paid, payment_status, visit_type, legacy_consultation_id, created_at
FROM visits;

-- Drop old table
DROP TABLE visits;

-- Rename new table to visits
ALTER TABLE visits_new RENAME TO visits;

-- Recreate indexes if needed
CREATE INDEX IF NOT EXISTS idx_visits_patient ON visits(patient_id, date_visite DESC);
CREATE INDEX IF NOT EXISTS idx_visits_legacy ON visits(legacy_consultation_id) WHERE legacy_consultation_id IS NOT NULL;

COMMIT;
