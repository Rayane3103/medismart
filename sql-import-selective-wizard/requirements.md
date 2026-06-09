# Requirements Document

## Introduction

The MediSmart cardiology desktop application currently provides two legacy MySQL dump importers:

1. `backend/import_legacy_mysql_dump.py` — only imports `patient` and `consultation`, ignores everything else.
2. `_run_gestion_medicale_full_import` in `backend/main.py` — imports several entity types in one shot, but is opaque, all‑or‑nothing, swallows errors silently, and offers no user choice.

Doctors using the app to migrate data from their previous "GestionMedicale" software complain that "only patients and a few things" are imported, while the dump actually contains many more useful entities (rendez-vous, ordonnances, courriers, examens, antécédents, médicaments, motifs/visit types, configuration cabinet, etc.) and many irrelevant entities (ophtalmologie, diabète pédiatrique, vaccins) that should be skipped or archived.

This feature replaces the current opaque importer with a guided, **selective import wizard** that:

- Scans the source SQL dump first and reports every entity category found with row counts and detected fields.
- Lets the doctor choose, per category, what to import and what to skip.
- Detects conflicts and lets the doctor resolve them case by case.
- Performs a safe, atomic import with automatic backup and full rollback on failure.
- Reports progress, errors, and a final summary in clear French language.

## Glossary

- **MediSmart**: The cardiology desktop application (Python FastAPI backend + React frontend, SQLite database).
- **Legacy_Dump**: A MySQL `.sql` dump file produced by the legacy "GestionMedicale" software, containing `INSERT INTO ` statements for ~92 tables.
- **Source_Table**: A table inside the Legacy_Dump (e.g. `patient`, `consultation`, `ordonnance`, `courrier`).
- **Target_Table**: A table inside the MediSmart SQLite database (e.g. `patients`, `visits`, `prescriptions`).
- **Entity_Category**: A logical grouping of source tables that map to one or more target tables. The supported categories are: Patients, Antécédents, Consultations, Constantes_Vitales, Anthropométrie, Rendez_Vous, Médicaments, Ordonnances, Courriers, Examens, Motifs_Visite, Configuration_Cabinet, Utilisateurs.
- **Scan_Report**: The result of analysing the Legacy_Dump without writing anything to the database — lists detected source tables, row counts, and the inferred Entity_Category for each.
- **Import_Plan**: The user-confirmed selection of Entity_Categories to import together with conflict-resolution decisions per conflict.
- **Conflict**: A situation where a legacy row would collide with an existing MediSmart row (same `legacy_patient_id`, same patient + visit date, duplicate `code`, etc.).
- **Pre_Import_Backup**: A timestamped copy of the SQLite database created in `data/backups/` before the import begins.
- **Import_Job**: A row in the `import_jobs` table tracking one execution of the wizard (status, counters, errors JSON, backup path).
- **Wizard**: The frontend modal dialog that drives the user through Scan → Selection → Conflict_Review → Confirmation → Progress → Summary.
- **Round_Trip_Property**: Parsing the legacy dump into structured rows then serialising those rows back to a MySQL-compatible `INSERT` block then re-parsing must yield the same structured rows (parser correctness).

## Requirements

### Requirement 1: Upload and persist the legacy SQL dump

**User Story:** As a doctor migrating from GestionMedicale, I want to upload my `.sql` dump file through the application, so that the import process can analyse it without me having to copy it manually.

#### Acceptance Criteria

1. WHEN the doctor opens the import wizard, THE Wizard SHALL display a file picker that filters selectable files to those whose extension matches `.sql` case-insensitively.
2. IF the doctor selects a file whose extension does not match `.sql` case-insensitively, THEN THE Wizard SHALL display the message "Seuls les fichiers .sql sont acceptés", SHALL remain on the upload step, AND SHALL allow re-selection without restarting the wizard.
3. IF the doctor selects a `.sql` file whose size exceeds 524,288,000 bytes (500 MB), THEN THE Wizard SHALL display "Fichier trop volumineux (max 500 MB)", SHALL remain on the upload step, AND SHALL NOT proceed to the scan step.
4. IF the doctor selects a `.sql` file whose size is 0 bytes, THEN THE Wizard SHALL display a message indicating the file is empty, SHALL remain on the upload step, AND SHALL NOT proceed to the scan step.
5. WHEN the doctor selects a `.sql` file whose size is between 1 byte and 524,288,000 bytes inclusive, THE Wizard SHALL upload it to `POST /api/import/legacy-sql/scan` with a `<session_id>` unique to this wizard session AND SHALL persist it at `data/imports/<session_id>.sql` until the wizard session ends; for the maximum file size, the upload SHALL complete within 120 seconds on a local-disk environment.
6. WHEN the wizard session ends (success, cancel, or error), THE MediSmart SHALL delete the temporary `.sql` file at `data/imports/<session_id>.sql` within 60 seconds AND SHALL log a deletion-confirmation entry that a tester can observe.
7. IF the deletion in criterion 6 fails, THEN THE MediSmart SHALL retry the deletion up to 3 times at 60-second intervals, AND IF all retries fail, THEN THE MediSmart SHALL surface a persistent error indicating cleanup failure with the affected file path.
8. IF the upload fails (network error, disk full, permission error), THEN THE Wizard SHALL display an error message indicating the failure category, SHALL retain the doctor's file reference, AND SHALL expose a retry control that re-targets the same `POST /api/import/legacy-sql/scan` endpoint without restarting the wizard.

### Requirement 2: Parse and scan the legacy dump

**User Story:** As a doctor, I want the application to detect what data is inside my dump before importing, so that I know exactly what will be imported.

#### Acceptance Criteria

1. IF the uploaded Legacy_Dump file size is less than 1 byte or greater than 2,147,483,648 bytes (2048 MB), THEN THE Legacy_SQL_Parser SHALL reject the file, SHALL NOT produce a Scan_Report, AND THE Wizard SHALL display an error message indicating the file is out of the supported size range.
2. WHEN a Legacy_Dump file within the supported size range is uploaded, THE Legacy_SQL_Parser SHALL extract every `INSERT INTO `<table>` VALUES (...)` statement and return one row list per Source_Table, completing within 60 seconds per 100 MB of input on a local-disk environment.
3. THE Legacy_SQL_Parser SHALL produce, for every input row, output values such that `\\` decodes to backslash, `\'` to single quote, `\"` to double quote, `\n` to newline (U+000A), `\r` to carriage return (U+000D), `\t` to tab (U+0009), `\0` to NUL (U+0000), `\Z` to U+001A, `\b` to U+0008, and the doubled-quote escape `''` inside a single-quoted literal decodes to a single quote.
4. THE Legacy_SQL_Parser SHALL produce, for every input row, output values such that an unquoted `NULL` token yields Python `None` AND a quoted `'NULL'` token yields the Python string `"NULL"`.
5. WHEN a Source_Table contains rows whose column count differs from the column count of the table's `CREATE TABLE` definition in the same dump, THE Legacy_SQL_Parser SHALL include the row in its output AND SHALL append an entry to `Scan_Report.mismatched_rows` containing the source table name, the row's index within that table (zero-based), the expected column count, and the actual column count.
6. IF a Source_Table has no `CREATE TABLE` definition in the dump, THEN THE Legacy_SQL_Parser SHALL include its rows in the output, SHALL set the table's expected column count to the column count of the first parsed row of that table, AND SHALL append a `Scan_Report.missing_schema` entry containing the source table name.
7. THE Legacy_SQL_Parser SHALL classify each Source_Table into exactly one Entity_Category from the Glossary, OR into the `Autre` category if no mapping exists.
8. THE Wizard SHALL display the Scan_Report grouped by Entity_Category, showing for each: French label, source table name(s), row count as a non-negative integer, target table name(s), and a status badge whose value is exactly one of `Supporté`, `Partiellement supporté`, or `Non supporté`.
9. WHEN the parser finishes, THE Wizard SHALL display the total number of rows found across all categories as a non-negative integer AND the total dump file size in MB rounded to two decimal places.
10. FOR ALL valid `INSERT INTO ... VALUES` blocks of size up to 1 MB, THE Legacy_SQL_Parser SHALL satisfy the round-trip property: parsing the block, then serialising the parsed rows back to a MySQL-compatible `INSERT` block, then re-parsing the serialised block, SHALL produce a row sequence with the same row count, the same column count per row, and the same value and Python type at every cell as the original parse.
11. IF a portion of the Legacy_Dump cannot be decoded as UTF‑8 and cannot be decoded as Latin‑1, THEN THE Legacy_SQL_Parser SHALL replace the undecodable bytes with the Unicode replacement character U+FFFD, SHALL continue parsing, AND SHALL set `Scan_Report.encoding_replacements` to the count of replacements performed.

### Requirement 3: Display the per-category selection UI

**User Story:** As a doctor, I want to choose which categories of data to import, so that I do not pollute my database with irrelevant legacy data (e.g. ophtalmologie, vaccins pédiatriques).

#### Acceptance Criteria

1. WHEN the Scan_Report is ready, THE Wizard SHALL render every detected Entity_Category as a checkbox row within 500 ms; each row SHALL contain the category name, the row count from the Scan_Report, and the status badge.
2. THE Wizard SHALL pre-check every category whose status is exactly `Supporté`, SHALL leave unchecked every category whose status is exactly `Non supporté`, AND SHALL leave unchecked every category whose status is exactly `Partiellement supporté`.
3. WHERE a category status is `Non supporté`, THE Wizard SHALL render the checkbox in disabled state, SHALL ignore click and keyboard activation on that checkbox, AND SHALL display the tooltip "Aucune table cible n'existe pour cette catégorie" on hover and on keyboard focus.
4. WHEN the doctor activates the "Tout cocher" button, THE Wizard SHALL check every category whose status is `Supporté` or `Partiellement supporté` AND SHALL leave every category whose status is `Non supporté` unchecked.
5. WHEN the doctor activates the "Tout décocher" button, THE Wizard SHALL uncheck every category whose status is `Supporté` or `Partiellement supporté` AND SHALL leave every category whose status is `Non supporté` unchecked.
6. WHEN the doctor toggles a category checkbox, THE Wizard SHALL update the persisted selection state immediately for that category.
7. THE Wizard SHALL persist the selection state in component state for the duration of the wizard session, until the doctor proceeds to the next step, cancels the wizard, or closes the wizard.
8. WHILE no category whose status is `Supporté` or `Partiellement supporté` is checked, THE Wizard SHALL render the "Continuer" button in disabled state AND SHALL display the helper text "Sélectionnez au moins une catégorie supportée" adjacent to the "Continuer" button.
9. IF the Scan_Report contains no Entity_Category rows, THEN THE Wizard SHALL render an empty-state message indicating no detected data, SHALL render the "Continuer" button in disabled state, AND SHALL hide the "Tout cocher" and "Tout décocher" buttons.

### Requirement 4: Detect and present conflicts before any write

**User Story:** As a doctor, I want to know which legacy rows conflict with existing MediSmart data before any change is made, so that I can decide what to do.

#### Acceptance Criteria

1. WHEN the doctor confirms the category selection, THE Conflict_Detector SHALL run a read-only pass over the selected categories using a database connection in read-only mode, executing only SELECT statements with no INSERT, UPDATE, or DELETE statements, AND SHALL return a per-category Conflict list within 30 seconds for inputs of up to 100,000 source rows.
2. THE Conflict_Detector SHALL identify a Patient conflict when an existing MediSmart `patients` row has the same non-null `legacy_patient_id`, OR the same non-null `code`, OR the same `(lower(trim(nom)), lower(trim(prenom)), date_naissance)` triple where all three fields are non-null and `date_naissance` is non-null, OR the same `telephone` after stripping leading and trailing whitespace where the resulting value has length ≥ 1.
3. THE Conflict_Detector SHALL identify a Visit conflict when an existing MediSmart `visits` row has the same non-null `legacy_consultation_id`, OR the same `(patient_id, date_visite)` pair where both fields are non-null.
4. THE Conflict_Detector SHALL identify an Appointment conflict when an existing MediSmart `appointments` row has the same non-null `legacy_rdv_id`, OR the same non-null `legacy_app_id`, OR the same `(patient_id, scheduled_at)` pair where both fields are non-null.
5. THE Conflict_Detector SHALL identify a Prescription conflict when an existing MediSmart `prescriptions` row has the same non-null `legacy_ordonnance_id`.
6. THE Conflict_Detector SHALL identify a Document conflict when an existing MediSmart `generated_documents` row has the same non-null `legacy_courrier_id`.
7. IF the read-only conflict-detection pass fails for any reason, THEN THE Wizard SHALL display an error message indicating conflict detection failed, SHALL remain on the selection step, AND SHALL allow the doctor to retry without re-uploading the dump.
8. WHEN no conflicts are found in the selected categories, THE Wizard SHALL skip the conflict-review step and proceed directly to the confirmation step.
9. WHEN at least one conflict is found, THE Wizard SHALL display a paginated table of the first 500 conflicts with 50 rows per page and columns: Catégorie, Identifiant legacy, Champs en collision, Action.
10. WHILE the conflict-review table is not yet displayed, THE Wizard SHALL NOT expose any per-conflict action control.
11. WHEN the conflict table is displayed, THE Wizard SHALL render, for every visible row, a dropdown offering exactly the four actions: `Ignorer (garder l'existant)`, `Fusionner (compléter les champs vides)`, `Écraser (remplacer)`, `Importer en doublon`.
12. WHEN the doctor activates the "Tout appliquer" control for a category, THE Wizard SHALL set the chosen action on every conflict in that category, including conflicts not currently visible due to pagination or to the 500-row display cap.
13. WHEN the total number of conflicts in a category exceeds 500, THE Wizard SHALL display "500 conflits affichés sur N. Choisissez une action par catégorie pour les autres." where N is the total conflict count for that category, AND SHALL apply the per-category default action to every conflict not displayed.
14. WHEN the doctor enters the conflict-review step, THE Wizard SHALL initialise the per-category default action for every category to `Ignorer (garder l'existant)`.

### Requirement 5: Create a pre-import backup before any write

**User Story:** As a doctor, I want a safety net so that a failed import never leaves my database in a bad state.

#### Acceptance Criteria

1. WHEN the doctor confirms the Import_Plan, THE Backup_Service SHALL produce a consistent point-in-time snapshot of the active SQLite database (including any pending WAL and SHM contents) at `data/backups/pre_import_<YYYYMMDD_HHMMSS>.sqlite3` BEFORE any write to the active database, completing within 60 seconds for databases up to 2 GB and acquiring any required database lock with a timeout of 10 seconds.
2. WHEN the snapshot file is produced, THE Backup_Service SHALL verify it by opening it as a SQLite database AND confirming its file size is greater than 0 bytes; only after this verification passes does the backup count as successful.
3. WHEN the backup succeeds, THE MediSmart SHALL store the absolute backup path in the `import_jobs.backup_path` column of the Import_Job row.
4. IF the backup fails (disk full, permission denied, lock-acquisition timeout, or verification failure per criterion 2), THEN THE MediSmart SHALL abort the import, SHALL mark the Import_Job as `error` with the underlying failure reason persisted in the Import_Job row, AND SHALL display "Sauvegarde impossible — import annulé" together with the underlying error.
5. WHEN the Import_Job enters status `error` during the backup phase, THE Wizard SHALL display the corresponding French error message AND SHALL re-enable the "Réessayer" and "Annuler" buttons within 2 seconds.
6. IF any step in the backup-and-error-handling sequence (create snapshot → verify → on failure: rollback any partial change → set status `error` → render error message) fails, THEN THE MediSmart SHALL revert all preceding steps in that sequence so that the active SQLite database file content, the contents of `data/backups/`, and the Import_Job row are unchanged from the moment the doctor activated "Confirmer l'import".
7. THE Backup_Service SHALL retain at least the 20 most recent files matching `pre_import_*.sqlite3` under `data/backups/` AND SHALL NOT delete files that do not match this glob (e.g. `pre_migration_*.sqlite3` files are not eligible for deletion by this retention policy).

### Requirement 6: Import the selected categories with progress reporting

**User Story:** As a doctor, I want to see real-time progress during the import, so that I know the application is not frozen and I can cancel a long-running import.

#### Acceptance Criteria

1. WHEN the import begins, THE Import_Worker SHALL run in a background thread AND SHALL emit a progress update at intervals not exceeding 2000 ms.
2. THE Wizard SHALL poll `GET /api/import/legacy-sql/status/<session_id>` at an interval between 500 ms and 1500 ms inclusive.
3. THE Wizard SHALL display, per selected category, the following fields with the specified types: name (string), current row (non-negative integer), total rows (non-negative integer), percentage (decimal in the range 0.0–100.0 with one decimal place), inserted-row count (non-negative integer), updated-row count (non-negative integer), skipped-row count (non-negative integer), error count (non-negative integer).
4. IF the doctor activates "Annuler l'import", THEN THE Import_Worker SHALL stop processing the next batch within 5000 ms, SHALL set the Import_Job status to `cancelled`, AND SHALL trigger the rollback procedure described in Requirement 7.
5. THE Import_Worker SHALL commit each Entity_Category in its own SQLite transaction, AND a category whose transaction has committed SHALL remain durable across subsequent category processing.
6. WHEN every selected category has been processed, THE Import_Worker SHALL update the Import_Job row to status `done`, SHALL set `finished_at` to the completion timestamp, AND SHALL store the per-category counters in the `import_logs` table.
7. IF a row insert raises any exception, THEN THE Import_Worker SHALL log exactly one row to `import_logs` with `entity` set to the target entity name, `action` set to `'error'`, and `details` containing the row index within its source table, the source table name, and the exception message truncated to 500 characters; processing SHALL continue with the next row.
8. IF the Import_Worker terminates unexpectedly (process exit, unhandled exception, OS-signal termination) before reaching status `done`, THEN THE MediSmart SHALL set the Import_Job status to `failed` AND SHALL invoke the rollback procedure described in Requirement 7.

### Requirement 7: Roll back on failure or user cancellation

**User Story:** As a doctor, I want the system to restore my previous database automatically if the import crashes, so that I never end up with half-imported data.

#### Acceptance Criteria

1. IF the Import_Worker raises an unhandled exception, THEN THE MediSmart SHALL close all open SQLite connections to the active database file within 5 seconds, SHALL replace the active database file with the Pre_Import_Backup, SHALL re-open the application's database connection, AND SHALL verify the restored database is usable by executing a `PRAGMA integrity_check` that returns `ok`.
2. WHEN the doctor activates the "Annuler l'import" button, THE MediSmart SHALL acknowledge the cancellation in the Wizard within 2 seconds AND SHALL perform the same rollback procedure as in Acceptance Criterion 7.1.
3. WHEN the rollback completes successfully, THE MediSmart SHALL update the Import_Job row to status `rolled_back` AND SHALL store the rollback trigger (one of `unhandled_exception`, `user_cancellation`, `error_threshold_exceeded`, `worker_terminated`) and underlying reason text (truncated to 2000 characters) in `import_jobs.errors`.
4. IF the Pre_Import_Backup file is missing, unreadable, or fails the `PRAGMA integrity_check` of criterion 1, THEN THE MediSmart SHALL leave the partially imported database intact, SHALL mark the Import_Job as `rollback_failed`, AND SHALL display an error message indicating restoration failure together with the absolute path of the Pre_Import_Backup.
5. WHEN a successful rollback is complete, THE Wizard SHALL display a message indicating the import was cancelled and the database was restored AND SHALL close within 2 seconds after the doctor activates "Fermer".
6. WHILE a rollback is in progress, THE Wizard SHALL render the "Annuler l'import" and the wizard close controls in disabled state AND SHALL ignore additional cancellation activations until the rollback reaches a terminal status (`rolled_back` or `rollback_failed`).

### Requirement 8: Display a clear final summary

**User Story:** As a doctor, I want a clear summary at the end of the import, so that I can verify what was migrated and act on errors.

#### Acceptance Criteria

1. WHEN the import finishes with status `done`, THE Wizard SHALL display a per-category summary table with exactly one row per selected Entity_Category and columns: Catégorie, Lus, Insérés, Mis à jour, Ignorés (doublon), Erreurs. The four counter columns SHALL be non-negative integers.
2. WHEN the import finishes with status `done`, THE Wizard SHALL display the total duration of the import in seconds with one decimal place, computed as Import_Job `finished_at` minus Import_Job `started_at`.
3. WHEN at least one row error occurred during the import, THE Wizard SHALL display a "Voir les erreurs" button that opens a paginated viewer reading from `import_logs` filtered by `job_id` and `action='error'`, paginated 50 rows per page, ordered by row index ascending.
4. IF zero row errors occurred during the import, THEN THE Wizard SHALL hide the "Voir les erreurs" button.
5. WHEN the doctor activates the "Télécharger le rapport" button, THE Wizard SHALL trigger a JSON file download containing the full Import_Job row, the per-category counters, and up to 5000 error rows; the download SHALL begin within 5 seconds.
6. IF the report download fails for any reason, THEN THE Wizard SHALL display an error message indicating the download failure category AND SHALL allow the doctor to retry the download without leaving the summary screen.
7. WHEN the import completes with status `done`, THE MediSmart SHALL rebuild the `patients_fts` and `medicines_fts` virtual tables so that newly imported records are returned by subsequent searches against those tables.
8. WHEN the doctor closes the summary screen, THE Wizard SHALL navigate the application to the patients list AND SHALL refresh that list to reflect newly imported rows without requiring a manual reload.

### Requirement 9: Idempotent re-import using legacy ID linkage

**User Story:** As a doctor, I want to re-run the wizard on the same dump (or an updated dump) without duplicating data.

#### Acceptance Criteria

1. WHEN a legacy patient row's primary key matches an existing `patients.legacy_patient_id` value, THE Import_Worker SHALL NOT insert a new `patients` row for that legacy patient AND SHALL apply the conflict resolution chosen in Requirement 4 to the matched row.
2. WHEN a legacy consultation row matches an existing entry in `old_record_links` with `old_table='consultation'` and the same `old_id`, THE Import_Worker SHALL NOT insert a new `visits` row for that legacy consultation AND SHALL apply the conflict resolution chosen in Requirement 4 to the linked `visits` row identified by `old_record_links.medismart_id`.
3. WHEN a legacy ordonnance row matches an existing entry in `old_record_links` with `old_table='ordonnance'` and the same `old_id`, THE Import_Worker SHALL NOT insert a new `prescriptions` row for that legacy ordonnance AND SHALL apply the conflict resolution chosen in Requirement 4 to the linked `prescriptions` row identified by `old_record_links.medismart_id`.
4. WHEN a legacy courrier row matches an existing entry in `old_record_links` with `old_table='courrier'` and the same `old_id`, THE Import_Worker SHALL NOT insert a new `generated_documents` row for that legacy courrier AND SHALL apply the conflict resolution chosen in Requirement 4 to the linked `generated_documents` row identified by `old_record_links.medismart_id`.
5. WHEN a row is successfully imported (inserted or updated as a result of conflict resolution), THE Import_Worker SHALL upsert exactly one row in `old_record_links` with the columns `(source_name, source_type, old_table, old_id, medismart_table, medismart_id, checksum)`; the uniqueness key for the upsert SHALL be `(source_name, old_table, old_id)`.
6. WHEN the same Legacy_Dump is imported a second time without changes to the underlying source rows AND with the same Import_Plan, THE per-category "Insérés" counter in the final summary (Requirement 8) SHALL be 0 for `patients`, `visits`, `prescriptions`, `generated_documents`, and `old_record_links` regardless of whether matches were established via `legacy_*_id` columns or via `old_record_links` rows; this property SHALL hold for any row whose source-row checksum is unchanged from the previous import.
7. WHEN a legacy row's `legacy_*_id` column on its target table is null and an `old_record_links` row exists with the same `(source_name, old_table, old_id)`, THE Import_Worker SHALL treat the row as already imported, SHALL NOT insert a duplicate target row, AND SHALL apply the conflict resolution chosen in Requirement 4 to the target row identified by `old_record_links.medismart_id`.
8. IF the upsert into `old_record_links` fails for a successfully imported row, THEN THE Import_Worker SHALL roll back the just-imported target row in the same transaction, SHALL NOT increment the per-category "Insérés" counter for that row, AND SHALL log an entry to `import_logs` with `action='error'` describing the linkage-write failure.

### Requirement 10: Map every supported source table to its target table

**User Story:** As a doctor, I want every relevant entity type from my dump to land in the correct MediSmart table.

#### Acceptance Criteria

1. WHEN processing the source dump, THE Import_Worker SHALL map each source `patient` row to exactly one target `patients` row with `legacy_patient_id` populated from the source primary key.
2. WHEN processing the source dump, THE Import_Worker SHALL map each source `antecedent` row into the dedicated antecedent columns of the linked `patients` row (`antecedents`, `antecedents_chirurgicaux`, `antecedents_familiaux`, `antecedents_gyneco`, `autres_antecedents`) by appending the source text to the existing column value, using a newline separator when the target column is non-empty. It SHALL NOT write source antecedent values into `notes_importantes`.
3. WHEN processing the source dump, THE Import_Worker SHALL map each source `consultation` row to exactly one target `visits` row with `legacy_consultation_id` populated.
4. WHEN a source `consultation` row has at least one non-null vital-sign value among systolic blood pressure, diastolic blood pressure, heart rate, temperature, respiratory rate, or oxygen saturation, THE Import_Worker SHALL insert exactly one corresponding row in `vital_signs` linked to the mapped `visits.id`.
5. WHEN a source `consultation` row has at least one non-null value among weight, height, or BMI, THE Import_Worker SHALL insert exactly one corresponding row in `anthropometric_records` linked to the mapped `visits.id`.
6. WHEN processing the source dump, THE Import_Worker SHALL map each source `rdvtable` row to exactly one target `appointments` row with `legacy_rdv_id` populated and `legacy_app_id` left null.
7. WHEN processing the source dump, THE Import_Worker SHALL map each source `appointments` row to exactly one target `appointments` row with `legacy_app_id` populated and `legacy_rdv_id` left null.
8. WHEN processing the source dump, THE Import_Worker SHALL map each source `motif` row to exactly one target `visit_types` row.
9. WHEN a source `medicine` row matches an existing `medicines_db` row on `(lower(brand_name), lower(dosage_strength))`, THE Import_Worker SHALL update only the columns of the existing row whose current value is null or empty, leaving all other columns unchanged.
10. WHEN a source `medicine` row has no existing `medicines_db` match on `(lower(brand_name), lower(dosage_strength))`, THE Import_Worker SHALL insert exactly one new `medicines_db` row with `source='gestion_medicale'`.
11. WHEN processing the source dump, THE Import_Worker SHALL map each source `ordonnance` row to exactly one target `prescriptions` row with `legacy_ordonnance_id` populated, AND SHALL insert exactly one `prescription_items` row per linked source `ordonnancemedicine` row.
12. WHEN processing the source dump, THE Import_Worker SHALL map each source `courrier` row to exactly one target `generated_documents` row with `legacy_courrier_id` populated and `legacy_source` set to `'gestion_medicale'`.
13. WHEN a source `examenpatientstore` row's `(patient_id, date)` exactly matches the `(patient_id, date)` of a mapped `visits` row, THE Import_Worker SHALL insert the resulting `bilans` row with `visit_id` set to that matching `visits.id` AND SHALL insert one `bilan_items` row per source examination line.
14. IF a source `examenpatientstore` row has no exactly matching `visits` row on `(patient_id, date)`, THEN THE Import_Worker SHALL insert the `bilans` row with `visit_id` left null AND SHALL insert one `bilan_items` row per source examination line.
15. WHEN processing the source dump, THE Import_Worker SHALL map each source `configuration` row whose key is one of `DOCTOR_NAME`, `DOCTOR_ADDRESS`, `DOCTOR_PHONE`, `DOCTOR_EMAIL`, `DOCTOR_SPECIALTY`, `DOCTOR_ORDER_NUMBER`, `CABINET_ADDRESS`, `CABINET_PHONE` to exactly one `app_settings` row with the same key, AND SHALL ignore source `configuration` rows whose key is not in this list.
16. IF a source `configuration` row's value is null or an empty string for a listed key, THEN THE Import_Worker SHALL skip that row AND SHALL leave any existing `app_settings` row for that key unchanged.
17. WHERE a source row references a legacy patient that cannot be linked to a MediSmart patient AND the Patients category was unchecked AND the referenced `legacy_patient_id` already exists in `patients` from a previous import, THE Import_Worker SHALL link the dependent row to that existing `patients.id` AND SHALL log an entry with `action='linked_to_existing_parent'` containing the source table name, source row primary key, and `legacy_patient_id`.
18. IF a source row references a legacy patient that cannot be linked to a MediSmart patient AND no existing `patients` row matches the referenced `legacy_patient_id`, THEN THE Import_Worker SHALL skip the dependent row, SHALL leave all target tables unchanged for that row, AND SHALL log an entry with `action='skipped_missing_parent'` containing the source table name, source row primary key, and `legacy_patient_id`.

### Requirement 11: Preserve and surface row-level errors

**User Story:** As a doctor, I want to know exactly which rows failed and why, so that I can fix the source data and re-run.

#### Acceptance Criteria

1. IF a row insert raises a SQLite `IntegrityError`, THEN THE Import_Worker SHALL increment the per-category error counter by 1, SHALL append exactly one row to `import_logs` within 100 ms whose `details` field contains the constraint name, the exception class name, the legacy row identifier, the Entity_Category name, and a UTC ISO-8601 timestamp, AND SHALL continue processing with the next row in the same category.
2. IF a row insert raises any exception other than SQLite `IntegrityError`, THEN THE Import_Worker SHALL apply exactly the same handling as Acceptance Criterion 11.1, with the exception class name field reflecting the actual exception type.
3. THE Import_Worker SHALL produce exactly one `import_logs` row for every caught exception encountered during row processing; an exception SHALL never be discarded without producing such a row.
4. WHEN the per-category error counter reaches 1001, THE Import_Worker SHALL stop processing additional rows for that category within 1 second, SHALL mark that category as `error_threshold_exceeded` in the summary, AND SHALL begin processing the next category in the user-confirmed selection order.
5. WHEN the global error counter (sum of all per-category error counters) reaches 5001, THE Import_Worker SHALL invoke the rollback procedure of Requirement 7 within 1 second AND SHALL display "Trop d'erreurs détectées — import annulé".
6. IF the rollback triggered by Acceptance Criterion 11.5 fails, THEN THE Import_Worker SHALL halt all further row processing immediately, SHALL set the Import_Job status to `rollback_failed`, SHALL append exactly one row to `import_logs` describing the rollback failure, AND SHALL display "Restauration impossible après dépassement du seuil d'erreurs — contactez le support".
7. IF a write to `import_logs` fails, THEN THE Import_Worker SHALL retry the write up to 3 times with a delay of 200 ms between attempts; if all retries fail, THE Import_Worker SHALL invoke the rollback procedure of Requirement 7, SHALL set the Import_Job status to `failed`, AND SHALL surface a message indicating that error logging was unavailable.

### Requirement 12: Authorisation and audit

**User Story:** As a clinic owner, I want only authorised users to trigger an import, and I want every import to be auditable.

#### Acceptance Criteria

1. WHILE the request to a `/api/import/legacy-sql/*` endpoint carries no valid authentication credentials or an expired session, THE MediSmart SHALL return HTTP 401 within 500 ms, SHALL NOT create any `import_jobs` row, AND SHALL NOT write any `audit_log` row.
2. WHILE the authenticated user's role is neither `doctor` nor `admin`, THE MediSmart SHALL return HTTP 403 from every `/api/import/legacy-sql/*` endpoint within 500 ms, SHALL include the body message "Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer", SHALL NOT create any `import_jobs` row, AND SHALL NOT write any `audit_log` row.
3. WHEN an import begins (Import_Job transitions from absent to status `started`), THE MediSmart SHALL insert exactly one `audit_log` row before performing any data write, with `action='legacy_sql_import_started'`, `entity='import_jobs'`, `entity_id=<job_id>`, `user_id` set to the authenticated user's id, a UTC ISO-8601 timestamp, AND `detail` containing the dump filename truncated to 255 characters and the list of selected Entity_Category names.
4. WHEN an import finishes with one of the terminal statuses `done`, `error`, `rolled_back`, or `rollback_failed`, THE MediSmart SHALL insert exactly one `audit_log` row with `action='legacy_sql_import_finished'`, `entity='import_jobs'`, `entity_id=<job_id>`, `user_id` set to the authenticated user's id, a UTC ISO-8601 timestamp, AND `detail` containing the final status and per-category counters split into imported, skipped, and failed counts per selected Entity_Category.
5. IF the audit-row insert in criterion 3 or criterion 4 fails, THEN THE MediSmart SHALL set the Import_Job status to `error`, SHALL NOT proceed with any further data write for that job, AND SHALL return an HTTP error response indicating audit write failure.

### Requirement 13: Internationalisation and clinical safety

**User Story:** As a French-speaking cardiologist, I want every wizard message in French, and I want medical-domain terms preserved exactly as in the source.

#### Acceptance Criteria

1. THE Wizard SHALL display every label, button, message, and tooltip in French (locale `fr-FR`) AND SHALL contain no English-language text in any user-facing surface (visible labels, button text, messages, tooltips, accessible names).
2. THE Import_Worker SHALL preserve all diacritics from the set { é, è, ê, à, â, ä, ç, ô, ö, î, ï, û, ü, œ, æ, É, È, Ê, À, Â, Ä, Ç, Ô, Ö, Î, Ï, Û, Ü, Œ, Æ } in every text column it writes, such that for every imported text value the SHA-256 hash of the UTF-8 encoding of the persisted value equals the SHA-256 hash of the UTF-8 encoding of the source value after the transformations explicitly permitted by criteria 4–7.
3. THE Import_Worker SHALL preserve numeric medical values (tension, fréquence cardiaque, glycémie, poids, taille, IMC) without altering precision, leading zeros, or units; the only permitted transformation SHALL be replacing a single comma decimal separator with a single dot decimal separator (no other character substitutions in numeric strings).
4. WHEN a date in a source row is in MySQL zero-date format (`0000-00-00` or `0000-00-00 00:00:00`), THE Import_Worker SHALL store NULL in the corresponding target column.
5. WHEN a date in a source row is in French format `DD/MM/YYYY` where DD is in the range 01–31, MM is in the range 01–12, and YYYY is in the range 1900–2100, THE Import_Worker SHALL convert it to ISO format `YYYY-MM-DD` before insertion.
6. WHEN a date in a source row is already in ISO format `YYYY-MM-DD` or ISO datetime format `YYYY-MM-DD HH:MM:SS`, THE Import_Worker SHALL store the value unchanged in the corresponding target column.
7. IF a date string cannot be parsed as ISO `YYYY-MM-DD`, ISO datetime `YYYY-MM-DD HH:MM:SS`, French `DD/MM/YYYY` (within the bounds of criterion 5), or MySQL zero-date (per criterion 4), THEN THE Import_Worker SHALL store NULL in the corresponding target column AND SHALL append exactly one row to `import_logs` with `action='unparseable_date'` and `details` containing the source table, the column name, the legacy row identifier, and the offending raw value truncated to 100 characters.
8. IF a source text value cannot be decoded using its declared character encoding, THEN THE Import_Worker SHALL attempt decoding with `latin-1` and then `cp1252` in that order; IF none of these decodings succeed, THEN THE Import_Worker SHALL store NULL in the corresponding target column AND SHALL append exactly one row to `import_logs` with `action='undecodable_text'` and `details` containing the source table, the column name, the legacy row identifier, and the byte length of the offending raw value.
