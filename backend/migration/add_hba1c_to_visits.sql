-- Migration: Add hba1c field to visits table
-- Date: 2026-06-01
-- Description: Store HbA1c as a quick visit constant, alongside glycemie.

ALTER TABLE visits ADD COLUMN hba1c TEXT;
