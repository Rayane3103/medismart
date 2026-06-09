# Implementation Plan: Sélection guidée d'import SQL legacy (`sql-import-selective-wizard`)

## Overview

Convert the feature design into a series of prompts for a code-generation LLM that will implement each step with incremental progress. Make sure that each prompt builds on the previous prompts, and ends with wiring things together. There should be no hanging or orphaned code that isn't integrated into a previous step. Focus ONLY on tasks that involve writing, modifying, or testing code.

The implementation follows a strict bottom-up order: pure helpers (dates, encoding, categories) → parser → schema migration → row mappers → scan / conflict / backup services → worker → routes → frontend wizard → deprecation shims → final integration smoke test. Property-based tests sit close to the modules they validate so regressions surface early.

Stack:
- Backend: Python 3.11+, FastAPI, SQLite (`sqlite3` stdlib), Hypothesis for PBT, pytest.
- Frontend: React (JSX), no TypeScript (matches existing `src/` style).

All new backend code lives under `backend/legacy_sql_import/`. All new frontend code lives under `src/legacy_sql_import/`. All new tests live under `backend/tests/legacy_sql_import/` and co-located `*.test.jsx` for React.

## Tasks

- [x] 1. Set up package skeletons and shared utilities
  - [x] 1.1 Create `backend/legacy_sql_import/` package skeleton
    - Create `backend/legacy_sql_import/__init__.py` exporting the public surface stubs (`run_cli_legacy_import`, `run_default_plan_import` placeholders)
    - Create empty module files: `parser.py`, `categories.py`, `scan_service.py`, `conflict_detector.py`, `backup_service.py`, `worker.py`, `registry.py`, `routes.py`, `auth.py`, `dates.py`, `encoding.py`, `strings.py`
    - Create `backend/legacy_sql_import/row_mappers/__init__.py` exporting an empty `MAPPERS_BY_CATEGORY` registry dict
    - Create `backend/tests/legacy_sql_import/__init__.py` and `backend/tests/legacy_sql_import/conftest.py` with a `tmp_db` fixture (SQLite in-memory + `schema.sql` loader)
    - _Requirements: design "Module layout" section_

  - [x] 1.2 Implement `dates.parse_legacy_date` (pure helper)
    - Write `parse_legacy_date(value: str | None) -> tuple[str | None, str | None]` returning `(parsed_iso_or_none, error_reason_or_none)`
    - Handle: `None` and empty string → `(None, None)`; MySQL zero-date `0000-00-00` and `0000-00-00 00:00:00` → `(None, None)`; ISO `YYYY-MM-DD` and `YYYY-MM-DD HH:MM:SS` → unchanged; French `DD/MM/YYYY` with bounds (DD ∈ 01..31, MM ∈ 01..12, YYYY ∈ 1900..2100) → ISO; otherwise → `(None, "unparseable")`
    - _Requirements: 13.4, 13.5, 13.6, 13.7_

  - [x] 1.3 Implement `encoding.decode_with_fallback` (pure helper)
    - Write `decode_with_fallback(raw: bytes, declared: str = "utf-8") -> tuple[str, int]` returning `(decoded_str, replacement_count)`
    - Try declared encoding, then `latin-1`, then `cp1252`; on remaining failures replace bytes with U+FFFD and increment counter
    - Counter MUST equal the exact number of U+FFFD replacements introduced (not pre-existing ones in the source)
    - _Requirements: 2.11, 13.8_

  - [x] 1.4 Implement `categories.EntityCategoryMapper` and `ENTITY_CATEGORIES` table
    - Define `CategoryInfo` dataclass: `(name: str, status: str, target_tables: list[str])`
    - Populate `ENTITY_CATEGORIES` dict per design "EntityCategoryMapper" section (patient, antecedent, consultation, rdvtable, appointments, motif, medicine, ordonnance, ordonnancemedicine, courrier, examenpatientstore, configuration, users, ophtalmologie, vaccination, diabete_pediatrique)
    - Implement `classify(source_table: str) -> CategoryInfo` returning the dict entry or `CategoryInfo("Autre", "Non supporté", [])`
    - _Requirements: 2.7, 2.8_

  - [x] 1.5 Implement `strings.py` French message catalog (backend side)
    - Export `FR_MESSAGES: dict[str, str]` with phase messages and error templates per design "French progress messages" section
    - Include: `backing_up`, `running`, `rolling_back`, `done`, `error`, `rolled_back`, `rollback_failed`, `lock_acquisition_timeout`, `audit_failure`, `log_write_failed`, `error_threshold_global`, plus 401/403 bodies
    - _Requirements: 13.1_

  - [ ]* 1.6 Write unit tests for date parser, encoding fallback, and category mapper
    - `test_dates.py`: leap year `29/02/2024`, invalid `31/04/2025`, zero-date variants, ISO datetime, malformed strings
    - `test_encoding.py`: pure UTF-8, Latin-1 fallback (`café` in 0xE9), mixed bytes triggering U+FFFD, declared encoding override
    - `test_categories.py`: known keys, unknown key falls back to `Autre`/`Non supporté`, status values are exactly the three documented strings
    - _Requirements: 13.4-13.7, 2.11, 13.8, 2.7, 2.8_

- [x] 2. Implement the streaming MySQL dump parser
  - [x] 2.1 Implement `LegacyMysqlParser` core (streaming `iter_create_tables` + `iter_insert_rows`)
    - Class accepts `dump_path: Path` and `max_size_bytes: int = 2_147_483_648`; raises on out-of-range size (Req 2.1)
    - `iter_create_tables()` yields `CreateTableInfo(table_name, columns)` parsed from `CREATE TABLE \`<name>\` (...)` blocks
    - `iter_insert_rows(table)` streams the file line-by-line, accumulates one `INSERT INTO ... VALUES (...);` block at a time, parses each tuple via `unescape_token`, yields `ParsedRow(index, source_table, values)`
    - Decode bytes via `decode_with_fallback` from task 1.3, exposing cumulative `encoding_replacements` counter
    - Detect column-count mismatch vs `CREATE TABLE` and append to a `mismatched_rows` list while still yielding the row (Req 2.5)
    - Detect tables with no `CREATE TABLE` and append to `missing_schema` (Req 2.6)
    - Provide `from_string(s: str)` classmethod for in-memory test usage
    - _Requirements: 2.1, 2.2, 2.5, 2.6, 2.11_

  - [x] 2.2 Implement `LegacyMysqlParser.unescape_token` (escape decoder)
    - Decode `NULL` (unquoted) → Python `None`; `'NULL'` (quoted) → string `"NULL"` (Req 2.4)
    - Inside single-quoted literals, decode escapes: `\\` → `\`, `\'` → `'`, `\"` → `"`, `\n` → U+000A, `\r` → U+000D, `\t` → U+0009, `\0` → U+0000, `\Z` → U+001A, `\b` → U+0008
    - Decode the doubled-quote escape `''` (inside a single-quoted literal) → single quote
    - Pass-through integer and decimal literals as their numeric Python type (`int`, `Decimal`)
    - _Requirements: 2.3, 2.4_

  - [x] 2.3 Implement `LegacyMysqlParser.serialize_insert_block` (round-trip companion)
    - Static method building `INSERT INTO \`<table>\` (\`c0\`,\`c1\`,...) VALUES (...);` from `(table, columns, rows)`
    - For each value, emit: `NULL` (unquoted) for `None`; `'NULL'` for the string `"NULL"`; integer/decimal literals unquoted; otherwise single-quoted with the inverse escape table from task 2.2
    - Output MUST re-parse via `iter_insert_rows` to the same Python value AND type at every cell (round-trip)
    - _Requirements: 2.10_

  - [ ]* 2.4 Write property test for parser round-trip preservation
    - **Property 1: Parser MySQL round-trip preservation**
    - **Validates: Requirements 2.2, 2.3, 2.4, 2.10**
    - File: `backend/tests/legacy_sql_import/test_parser_pbt.py`
    - Use the exact Hypothesis strategies from design "PBT 1" section (mysql_escape_chars, plain_chars, quoted_string, unquoted_null, quoted_null, integer_lit, decimal_lit)
    - Tag with comment: `# Feature: sql-import-selective-wizard, Property 1: Parser MySQL round-trip preservation`
    - `@settings(max_examples=200, deadline=None)`

  - [ ]* 2.5 Write property test for encoding fallback safety
    - **Property 2: Encoding fallback handles arbitrary bytes safely**
    - **Validates: Requirements 2.11, 13.8**
    - File: `backend/tests/legacy_sql_import/test_encoding_pbt.py`
    - Strategy: `st.binary(min_size=0, max_size=4096)` and `st.sampled_from(["utf-8", "latin-1", "cp1252", "ascii"])`; assert returned `decoded_str` is `str`, counter ≥ 0, U+FFFD only at unrecoverable byte positions

  - [ ]* 2.6 Write property test for category classifier totality
    - **Property 3: Source-table classification is total**
    - **Validates: Requirements 2.7, 2.8**
    - File: `backend/tests/legacy_sql_import/test_categories_pbt.py`
    - Strategy: arbitrary `st.text()`; assert returned status ∈ {`Supporté`, `Partiellement supporté`, `Non supporté`} and known keys round-trip

  - [ ]* 2.7 Write unit tests for parser edge cases
    - File: `backend/tests/legacy_sql_import/test_parser_unit.py`
    - Cases: empty INSERT block, single-row INSERT, multi-row INSERT, `''` doubled-quote inside string, `\Z` and `\b` and `\0`, mismatched column count, missing CREATE TABLE, file-size out of bounds raises
    - _Requirements: 2.1-2.6_

- [x] 3. Apply database schema migration for new columns and indexes
  - [x] 3.1 Implement `ensure_legacy_sql_schema` migration helper
    - Create `backend/legacy_sql_import/migrations.py` exposing `ensure_legacy_sql_schema(conn: sqlite3.Connection) -> None`
    - Execute every `ALTER TABLE` and `CREATE INDEX` from the design "Migration SQL Snippet" section, each wrapped in `try/except sqlite3.OperationalError` so the migration is idempotent (mirrors the pattern in `backend/main.py:_ensure_schema`)
    - Add columns to `import_jobs`: `started_at`, `selected_categories`, `conflict_resolutions`, `per_category_counters`, `rollback_trigger`, `session_id`, `dump_filename`
    - Add columns to `import_logs`: `row_index`, `source_table`
    - Add columns: `appointments.legacy_rdv_id`, `appointments.legacy_app_id`, `prescriptions.legacy_ordonnance_id`, `generated_documents.legacy_courrier_id`, `generated_documents.legacy_source`
    - Create indexes: `idx_import_jobs_session`, `idx_import_logs_job_action`, `idx_import_logs_job_row`, partial unique indexes on each new `legacy_*_id` column
    - _Requirements: 6.6, 6.7, 7.3, 9.1, 12.3, 13.7_

  - [ ]* 3.2 Write unit test that schema migration is idempotent
    - File: `backend/tests/legacy_sql_import/test_migrations.py`
    - Open in-memory DB, load `schema.sql`, run `ensure_legacy_sql_schema` twice, assert no exception and final column set is correct via `PRAGMA table_info`
    - _Requirements: design "Schema changes are idempotent"_

- [ ] 4. Implement scan service and conflict detector (read-only paths)
  - [ ] 4.1 Implement `ScanService.scan` and `ScanReport` dataclasses
    - Create `ScanReport`, `CategorySection`, `MismatchEntry` dataclasses per design
    - Validate file size in `[1, 2_147_483_648]` (Req 2.1) before opening parser
    - Two-pass scan: first pass collects `CREATE TABLE`s; second pass counts rows per table while re-using the parser
    - Group rows by `Entity_Category` via `EntityCategoryMapper.classify`; aggregate `total_rows`, compute `file_size_mb = round(size_bytes / 1_048_576, 2)`
    - Generate `session_id` via `secrets.token_hex(16)` (32 hex chars)
    - _Requirements: 2.1, 2.2, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11_

  - [ ] 4.2 Implement `ConflictDetector.detect`
    - Open the DB read-only via `sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)` and execute `PRAGMA query_only=1`
    - For each selected category implement the predicates from Req 4.2-4.6 (Patients: `legacy_patient_id` / `code` / triple `(nom, prenom, date_naissance)` / `telephone`; Visits: `legacy_consultation_id` / `(patient_id, date_visite)`; Appointments: `legacy_rdv_id` / `legacy_app_id` / `(patient_id, scheduled_at)`; Prescriptions: `legacy_ordonnance_id`; Documents: `legacy_courrier_id`)
    - Return `ConflictReport(total_by_category, sample)` capping `sample` at 500 conflicts (Req 4.9)
    - Must complete within 30 s for ≤ 100 000 rows
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.9_

  - [ ]* 4.3 Write property test for scan report aggregate consistency
    - **Property 4: Scan report aggregates are consistent**
    - **Validates: Requirements 2.9**
    - File: `backend/tests/legacy_sql_import/test_scan_aggregates_pbt.py`
    - Strategy: synthesise small dump strings with varying row counts per category; assert `total_rows == sum(category.row_count)` and `file_size_mb == round(size/1_048_576, 2)`

  - [ ]* 4.4 Write property test for conflict detector read-only and rule-correctness
    - **Property 5: Conflict detection is read-only and rule-correct**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6**
    - File: `backend/tests/legacy_sql_import/test_conflict_detector_pbt.py`
    - For each generated DB state + candidate row pair: snapshot SHA-256 of the DB file before/after, assert byte-identical; assert biconditional between predicate truth and conflict flag

  - [ ]* 4.5 Write unit tests for scan service and conflict detector
    - File: `backend/tests/legacy_sql_import/test_scan_service.py` and `test_conflict_detector.py`
    - Scan: empty dump, dump with mismatched rows, dump with missing CREATE TABLE, dump triggering encoding replacements
    - Conflict: each predicate flagged in isolation, no-conflict path returns empty list, 500-row sample cap respected
    - _Requirements: 2.5, 2.6, 2.11, 4.1-4.6_

- [ ] 5. Implement row mappers (one per Entity_Category)
  - [x] 5.1 Implement `row_mappers/base.py` protocol and `MappedWrite` sum type
    - Define `RowMapper` Protocol with `source_tables`, `target_tables`, `legacy_id_column`, `lookup_existing`, `checksum`, `map_row`
    - Define `MappedInsert`, `MappedUpdate`, `MappedSkip`, `MappedError` dataclasses; type alias `MappedWrite`
    - Provide `compute_checksum(values)` re-using `backend/migration/importer.compute_checksum`
    - Implement the idempotence lookup chain helper `lookup_via_links(conn, source_name, old_table, old_id) -> int | None` reading `old_record_links`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.7_

  - [ ] 5.2 Implement `PatientMapper` and `AntecedentMapper`
    - `PatientMapper`: maps `patient` → `patients` row with `legacy_patient_id`; conflict path emits `MappedUpdate` per resolution (`fill_empty` for `Fusionner`, `overwrite` for `Écraser`)
    - `AntecedentMapper`: appends source antecedent text into dedicated `patients.antecedents*` fields with newline separator when target is non-empty, without writing into `patients.notes_importantes` (Req 10.2)
    - _Requirements: 10.1, 10.2_

  - [ ] 5.3 Implement `ConsultationMapper` (visits + vital_signs + anthropometric_records)
    - Map `consultation` → `visits` with `legacy_consultation_id`
    - Emit `extra_inserts` for `vital_signs` if any of {systolic_bp, diastolic_bp, hr, temp, resp_rate, spo2} is non-null (Req 10.4)
    - Emit `extra_inserts` for `anthropometric_records` if any of {weight, height, bmi} is non-null (Req 10.5)
    - _Requirements: 10.3, 10.4, 10.5_

  - [ ] 5.4 Implement `RdvMapper` and `AppointmentMapper`
    - `RdvMapper` (source `rdvtable`) → `appointments` with `legacy_rdv_id` populated, `legacy_app_id` null (Req 10.6)
    - `AppointmentMapper` (source `appointments`) → `appointments` with `legacy_app_id` populated, `legacy_rdv_id` null (Req 10.7)
    - _Requirements: 10.6, 10.7_

  - [ ] 5.5 Implement `MotifMapper`, `MedicineMapper`, `ConfigurationMapper`
    - `MotifMapper`: `motif` → `visit_types` (Req 10.8)
    - `MedicineMapper`: match `(lower(brand_name), lower(dosage_strength))`; if found, emit `MappedUpdate(mode='fill_empty')`; if not, emit `MappedInsert` with `source='gestion_medicale'` (Req 10.9, 10.10)
    - `ConfigurationMapper`: whitelist exactly `{DOCTOR_NAME, DOCTOR_ADDRESS, DOCTOR_PHONE, DOCTOR_EMAIL, DOCTOR_SPECIALTY, DOCTOR_ORDER_NUMBER, CABINET_ADDRESS, CABINET_PHONE}`; skip null/empty values (Req 10.15, 10.16)
    - _Requirements: 10.8, 10.9, 10.10, 10.15, 10.16_

  - [ ] 5.6 Implement `OrdonnanceMapper`, `CourrierMapper`, `ExamenMapper`
    - `OrdonnanceMapper`: `ordonnance` → `prescriptions` with `legacy_ordonnance_id`; emits one `prescription_items` extra-insert per linked `ordonnancemedicine` row (Req 10.11)
    - `CourrierMapper`: `courrier` → `generated_documents` with `legacy_courrier_id` and `legacy_source='gestion_medicale'` (Req 10.12)
    - `ExamenMapper`: `examenpatientstore` → `bilans` linked via `(patient_id, date)` to `visits` if exact match exists, otherwise `visit_id=NULL`; one `bilan_items` per source examination line (Req 10.13, 10.14)
    - _Requirements: 10.11, 10.12, 10.13, 10.14_

  - [ ] 5.7 Implement missing-parent linkage logic in mapper base
    - In `lookup_existing`, if the legacy patient parent cannot be resolved AND Patients was unchecked, search `patients.legacy_patient_id` for the referenced ID
    - If found: link to existing `patients.id` and emit `import_logs` action `linked_to_existing_parent` (Req 10.17)
    - If not found: return `MappedSkip(reason="missing_parent")` and emit `import_logs` action `skipped_missing_parent` (Req 10.18)
    - _Requirements: 10.17, 10.18_

  - [ ] 5.8 Wire mapper registry in `row_mappers/__init__.py`
    - Populate `MAPPERS_BY_CATEGORY: dict[str, list[RowMapper]]` mapping each `Entity_Category` to its ordered list of mappers (multiple source tables can feed one category, e.g. Rendez_Vous gets both `RdvMapper` and `AppointmentMapper`)
    - Export `get_mappers_for_category(name: str) -> list[RowMapper]`
    - _Requirements: design "RowMappers" section_

  - [ ]* 5.9 Write property test for mapper invariants (Properties 11, 12, 13, 14, 15)
    - **Property 11: Row mappers preserve legacy IDs and produce one target row**
    - **Property 12: Conditional sub-row creation is biconditional**
    - **Property 13: Antecedent append preserves both old and new content**
    - **Property 14: Configuration mapping is whitelist-restricted**
    - **Property 15: Missing-parent linkage is biconditional**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.9, 10.11, 10.13, 10.14, 10.15, 10.16, 10.17, 10.18**
    - File: `backend/tests/legacy_sql_import/test_row_mappers_pbt.py`
    - Strategies generate synthetic source rows; assert one principal `MappedInsert` per call, biconditional sub-row presence, antecedent append behaviour, whitelist enforcement, missing-parent biconditional

  - [ ]* 5.10 Write property test for diacritic and numeric preservation
    - **Property 17: Diacritics and numeric values are preserved**
    - **Validates: Requirements 13.2, 13.3**
    - File: `backend/tests/legacy_sql_import/test_diacritics_pbt.py`
    - Strategy: text containing the documented diacritic set + numeric strings with comma decimal; assert SHA-256 of UTF-8 of persisted value equals SHA-256 of source after permitted transforms only

  - [ ]* 5.11 Write property test for date parser totality
    - **Property 16: Date parser is total and grammar-correct**
    - **Validates: Requirements 13.4, 13.5, 13.6, 13.7**
    - File: `backend/tests/legacy_sql_import/test_dates_pbt.py`
    - Strategy: arbitrary `st.text()` plus targeted strategies for each documented format; assert the four-branch result schema holds

  - [ ]* 5.12 Write unit tests for individual mappers
    - File: `backend/tests/legacy_sql_import/test_row_mappers.py`
    - One test per mapper covering: principal insert path, conflict update path (`fill_empty` vs `overwrite`), idempotent skip path, edge cases (missing dates, all-null vital signs, empty config values)
    - _Requirements: 10.1-10.18_

- [ ] 6. Checkpoint - Ensure parser, schema, and mapper layers are green
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Implement backup service and import registry (concurrency)
  - [ ] 7.1 Extend `backend/migration/backup.py` with `connection_backup`
    - Add new function `connection_backup(src_path: Path, dest_path: Path, lock_timeout_s: float = 10.0) -> None`
    - Use `sqlite3.Connection.backup(target, pages=1024, sleep=0.250)` against the source connection (opened with `BEGIN IMMEDIATE` to acquire a read snapshot)
    - Honour the lock acquisition timeout; raise `LockAcquisitionTimeoutError` if exceeded
    - Do NOT modify existing `create_backup`, `restore_backup`, `list_import_backups` signatures
    - _Requirements: 5.1_

  - [ ] 7.2 Implement `BackupService` (create, verify, restore, prune)
    - `create(db_path)`: ensures `data/backups/` exists, builds `pre_import_<YYYYMMDD_HHMMSS>.sqlite3` filename, calls `connection_backup`, verifies, returns absolute path
    - `verify(backup_path)`: opens, asserts size > 0, runs `PRAGMA integrity_check` and asserts result == `ok`
    - `restore(backup_path, db_path)`: closes connections, copies file, re-opens, runs `PRAGMA integrity_check`
    - `prune()`: lists files matching `pre_import_*.sqlite3` only, keeps the 20 most recent by mtime, deletes the rest; MUST NOT touch `pre_migration_*.sqlite3`
    - _Requirements: 5.1, 5.2, 5.7, 7.1_

  - [ ] 7.3 Implement `registry.py` (in-memory + OS-level lock)
    - Module-global `ACTIVE_IMPORTS: dict[str, ImportSession]` protected by `threading.RLock`
    - OS-level lock via `data/imports/.import.lock` with `O_EXCL | O_CREAT`; on Windows use `msvcrt.locking(LK_NBLCK)`, on POSIX use `fcntl.flock(LOCK_EX | LOCK_NB)`
    - Public API: `acquire(session_id) -> ImportSession`, `release(session_id) -> None`, `is_active(session_id) -> bool`
    - On contention, raise `ImportAlreadyRunningError` mapped to HTTP 409 in routes
    - _Requirements: design "Concurrency Model"_

  - [ ]* 7.4 Write property test for backup safety and retention
    - **Property 7: Backup-and-rollback safety is all-or-nothing**
    - **Property 8: Backup retention preserves migration backups**
    - **Validates: Requirements 5.1, 5.4, 5.6, 5.7, 7.4**
    - File: `backend/tests/legacy_sql_import/test_backup_safety_pbt.py`
    - Strategy: inject failures at each step (snapshot create / verify / restore); assert SHA-256 of active DB and the set of backup filenames are unchanged after failure; for retention: count of `pre_import_*.sqlite3` ≤ 20 and `pre_migration_*.sqlite3` set unchanged

  - [ ]* 7.5 Write unit tests for backup service
    - File: `backend/tests/legacy_sql_import/test_backup_service.py`
    - Cases: valid backup verify, 0-byte file fails verify, corrupted SQLite fails `integrity_check`, retention deletes oldest only

- [ ] 8. Implement auth dependency and routes (HTTP layer)
  - [ ] 8.1 Implement `auth.py` (require_doctor_or_admin + audit helpers)
    - `require_doctor_or_admin` FastAPI dependency that reads the existing session/JWT via `backend/auth_service.py`
    - Returns 401 within 500 ms if no valid credentials; returns 403 with body `{"detail": "Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer"}` if role ∉ {doctor, admin}
    - `audit_start(conn, job_id, user_id, dump_filename, selected_categories)`: inserts exactly one `audit_log` row with `action='legacy_sql_import_started'`; uses `BEGIN IMMEDIATE`
    - `audit_finish(conn, job_id, user_id, status, per_category)`: inserts exactly one row with `action='legacy_sql_import_finished'`; retries up to 3× at 200 ms intervals on failure
    - On audit-write failure: set `import_jobs.status='error'`, raise HTTP 500 with French detail
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

  - [ ] 8.2 Implement `routes.py` (FastAPI router for `/api/import/legacy-sql/*`)
    - Create `router = APIRouter(prefix="/api/import/legacy-sql", dependencies=[Depends(require_doctor_or_admin)])`
    - `POST /scan`: multipart upload, validates `Content-Length` ∈ [1, 524_288_000] (Req 1.3-1.5), streams to `data/imports/<session_id>.sql` via `_safe_session_path` (path-traversal guard, hex-only `session_id`), runs `ScanService.scan`, returns `{session_id, scan_report}`
    - `POST /detect-conflicts`: body `{session_id, selected_categories[]}`, runs `ConflictDetector.detect`, returns `ConflictReport`
    - `POST /start`: body `{session_id, selected_categories[], conflict_resolutions[], category_default_actions{}}`; calls `BackupService.create`, registers session in `registry`, spawns `ImportWorker` thread, returns `{job_id, status: "started"}`; returns 409 if registry busy
    - `GET /status/{session_id}`: returns thread-safe snapshot of `ProgressState`
    - `POST /cancel/{session_id}`: sets `cancel_event`, returns `{acknowledged: true}` within 2 s (Req 7.2)
    - `GET /report/{job_id}`: returns the full `import_jobs` row, per-category counters, totals, `duration_s`
    - `GET /errors/{job_id}?page=1&size=50`: paginated `import_logs` filtered by `job_id` and `action='error'`, ordered by `row_index ASC`
    - All bodies/messages in French (Req 13.1)
    - _Requirements: 1.3, 1.4, 1.5, 1.8, 4.1, 6.2, 7.2, 8.3, 8.5, 12.1, 12.2_

  - [ ] 8.3 Mount the new router in `backend/main.py`
    - Add `from backend.legacy_sql_import.routes import router as legacy_sql_import_router`
    - Add `app.include_router(legacy_sql_import_router)` next to the other `include_router` calls
    - Call `ensure_legacy_sql_schema(conn)` from `_ensure_schema` (or wherever existing schema migrations run on startup)
    - _Requirements: design "REST API" section_

  - [ ]* 8.4 Write property test for authorization gating across endpoints
    - **Property 18: Authorization gates every endpoint uniformly**
    - **Validates: Requirements 12.1, 12.2**
    - File: `backend/tests/legacy_sql_import/test_auth_pbt.py`
    - Strategy: enumerate every endpoint × {no-auth, expired, role=patient, role=doctor, role=admin}; assert documented status code, no `import_jobs` insert and no `audit_log` insert in 401/403 cases

- [ ] 9. Implement the import worker (write path)
  - [ ] 9.1 Implement `ProgressState` and `CategoryProgress` thread-safe state
    - Dataclasses per design; all mutations protected by an internal `threading.Lock`
    - Provide `snapshot() -> dict` returning a JSON-serialisable copy for `GET /status`
    - Compute `pct = round(current_row / total_rows * 100, 1)` clamped to [0.0, 100.0]
    - _Requirements: 6.1, 6.2, 6.3_

  - [ ] 9.2 Implement `ImportWorker.run` (happy path: backup → category loop → FTS rebuild → done)
    - Constructor accepts `(job_id, session_id, plan, dump_path, db_path, user_id, cancel_event, progress_state)`
    - Step 1: `audit_start` (Req 12.3)
    - Step 2: `BackupService.create` → store path in `import_jobs.backup_path` (Req 5.3)
    - Step 3: Per-category loop in user-confirmed order (Req 6.5): `BEGIN`; iterate `parser.iter_insert_rows(source_table)` in batches of `BATCH_SIZE=500`; dispatch each row to its mapper; execute the resulting `MappedInsert/MappedUpdate/MappedSkip`; `_upsert_link` into `old_record_links`; `COMMIT` per category
    - Step 4: Rebuild `patients_fts` and `medicines_fts` via `INSERT INTO <fts>(<fts>) VALUES('rebuild')` (Req 8.7)
    - Step 5: `audit_finish`, set status `done`, set `finished_at` (Req 6.6, 12.4)
    - _Requirements: 6.1, 6.5, 6.6, 8.7, 9.5, 9.6, 12.3, 12.4_

  - [ ] 9.3 Implement error handling and counter thresholds in worker
    - Wrap each row dispatch in `try/except`; on exception: write exactly one `import_logs` row (action `error`) within 100 ms (Req 11.1, 11.2)
    - Increment `progress_state.per_category[c].errors` and `progress_state.global_errors`
    - At per-category threshold 1001: stop processing rows for `c` within 1 s, mark category `threshold_exceeded=True`, continue next category (Req 11.4)
    - At global threshold 5001: invoke rollback within 1 s, status `rolled_back`, surface "Trop d'erreurs détectées — import annulé" (Req 11.5)
    - On `import_logs` write failure: retry 3× at 200 ms intervals; if all fail invoke rollback with `failed`/`log_write_failed` (Req 11.7)
    - _Requirements: 6.7, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

  - [ ] 9.4 Implement worker cancellation and rollback (`_rollback`)
    - `cancel_event` checked between every batch and between every category (≤ 5000 ms, Req 6.4)
    - `_rollback(trigger, reason)`: close connections, `BackupService.restore`, run `PRAGMA integrity_check`; if OK set status `rolled_back` (Req 7.3); if not OK set `rollback_failed` (Req 7.4)
    - Persist `rollback_trigger` ∈ {`unhandled_exception`, `user_cancellation`, `error_threshold_exceeded`, `worker_terminated`} and reason (truncated to 2000 chars) into `import_jobs.errors`
    - On unhandled exception in `run`: catch in outer `try/except`, status `failed`, invoke `_rollback("unhandled_exception", str(exc))` (Req 6.8, 7.1)
    - _Requirements: 6.4, 6.8, 7.1, 7.2, 7.3, 7.4_

  - [ ]* 9.5 Write property test for idempotent re-import
    - **Property 9: Idempotent re-import inserts zero rows**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7**
    - File: `backend/tests/legacy_sql_import/test_idempotence_pbt.py`
    - Use the exact stateful strategy from design "PBT 2" section: `synthetic_dump` composite generates a dump with random counts of patients/consultations/ordonnances/courriers; run worker twice; assert second run's per-category `inserted == 0` and `old_record_links_inserted == 0`
    - Tag with comment: `# Feature: sql-import-selective-wizard, Property 9: Idempotent re-import inserts zero rows`
    - `@settings(max_examples=100, deadline=None)`

  - [ ]* 9.6 Write property test for one-error-log-per-exception invariant
    - **Property 10: Every caught exception emits exactly one error log row**
    - **Validates: Requirements 6.7, 11.1, 11.2, 11.3**
    - File: `backend/tests/legacy_sql_import/test_error_logging_pbt.py`
    - Strategy: inject N exceptions (mix of `IntegrityError` and other) at random row positions; assert `count(import_logs WHERE job_id=J AND action='error') == N` and processing continued past every one

  - [ ]* 9.7 Write property test for audit-log bracketing
    - **Property 19: Audit log brackets every import exactly once**
    - **Validates: Requirements 12.3, 12.4**
    - File: `backend/tests/legacy_sql_import/test_audit_pbt.py`
    - Strategy: arbitrary terminal status; assert exactly one `legacy_sql_import_started` row and exactly one `legacy_sql_import_finished` row per job, with `started.created_at < min(import_logs.created_at WHERE job_id=J)`

  - [ ]* 9.8 Write unit test for cancel responsiveness and rollback
    - File: `backend/tests/legacy_sql_import/test_worker_cancel.py`
    - Cases: cancel mid-category triggers rollback within 5 s; rollback succeeds → status `rolled_back`; rollback fails → status `rollback_failed`; backup-creation failure → status `error` with no app-table writes
    - _Requirements: 6.4, 7.1-7.4_

- [ ] 10. Checkpoint - Ensure backend end-to-end paths are green
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 11. Implement the React wizard frontend
  - [ ] 11.1 Create `src/legacy_sql_import/` skeleton and string catalog
    - Create directory layout: `state/`, `steps/`, `hooks/`, `api.js`, `strings.fr.js`, `LegacySqlImportWizardModal.jsx`
    - `strings.fr.js`: every label, button, error message, tooltip, helper text in French — single source of truth
    - `api.js`: thin `fetch` wrappers for each `/api/import/legacy-sql/*` endpoint
    - _Requirements: 13.1_

  - [ ] 11.2 Implement reducer state machine (`state/reducer.js` and `state/actions.js`)
    - Initial state and transitions per design (UPLOAD_OK → scan, SCAN_OK → selection, SELECT_OK → conflict, CONFLICT_DONE → confirm with skip-on-empty per Req 4.8, START_OK → progress, IMPORT_DONE → summary, CANCEL_OK → summary, RESET → upload)
    - Backward navigation allowed only before `START_OK`
    - Selection toggle helper: idempotent on disabled (`Non supporté`) categories
    - _Requirements: 3.6, 3.7, 4.8_

  - [ ] 11.3 Implement `useFileValidator` and `useImportPolling` hooks
    - `useFileValidator`: enforces `.sql` extension (case-insensitive), size ∈ [1, 524_288_000] bytes, surfaces French error strings (Req 1.1-1.4)
    - `useImportPolling`: polling delay starts 500 ms, multiplies by 1.5 capped at 1500 ms (Req 6.2); stops on terminal phases; resilient to fetch errors
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 6.2_

  - [ ] 11.4 Implement `UploadStep`, `ScanReportStep`, `CategorySelectionStep`
    - `UploadStep`: file picker filtered to `.sql`, displays validation errors, retry control on upload failure (Req 1.8)
    - `ScanReportStep`: groups categories per `Entity_Category`, shows source/target table names, row counts, status badge (`Supporté`/`Partiellement supporté`/`Non supporté`), total rows + `file_size_mb` (Req 2.8, 2.9)
    - `CategorySelectionStep`: pre-checks `Supporté`, leaves `Partiellement supporté` and `Non supporté` unchecked; disables `Non supporté` checkboxes with the documented tooltip; "Tout cocher"/"Tout décocher" controls; "Continuer" disabled when no supported category selected with helper text (Req 3.1-3.9)
    - _Requirements: 1.8, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [ ] 11.5 Implement `ConflictReviewStep`, `ConfirmationStep`, `ProgressStep`, `SummaryStep`
    - `ConflictReviewStep`: paginated table (50 per page, max 500 rows), four-action dropdown per row (Ignorer / Fusionner / Écraser / Importer en doublon), per-category "Tout appliquer" applies to all conflicts in that category including hidden/excluded, displays "500 conflits affichés sur N..." when truncated; default per-category action `Ignorer (garder l'existant)` (Req 4.9-4.14)
    - `ConfirmationStep`: shows the final plan summary; "Confirmer l'import" triggers `POST /start`
    - `ProgressStep`: shows per-category counters (name, current/total, pct one decimal, inserted, updated, skipped, errors), "Annuler l'import" button, disables cancel during rollback (Req 6.3, 7.6)
    - `SummaryStep`: per-category final summary table (Lus/Insérés/Mis à jour/Ignorés/Erreurs), total duration in seconds (one decimal), "Voir les erreurs" button only when errors > 0, "Télécharger le rapport" button (JSON download), navigates to patients list with refresh on close (Req 8.1-8.6, 8.8)
    - _Requirements: 4.9, 4.10, 4.11, 4.12, 4.13, 4.14, 6.3, 7.5, 7.6, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8_

  - [ ] 11.6 Wire `LegacySqlImportWizardModal` and mount in settings UI
    - Compose all steps under a single modal driven by `state/reducer.js`
    - Modify `src/App.jsx` to add a button "Importer un dump SQL GestionMedicale" inside the existing `import-legacy` page (next to `<ImportWizardPanel />`) that opens `<LegacySqlImportWizardModal />`
    - Keep the existing `<ImportWizardPanel />` for CSV/SQLite/JSON imports (do not delete)
    - _Requirements: design "Frontend Components" section_

  - [ ]* 11.7 Write property test for selection reducer involutiveness
    - **Property 6: Selection reducer is involutive on toggle**
    - **Validates: Requirements 3.2, 3.4, 3.5, 3.6, 3.8**
    - File: `src/legacy_sql_import/state/__tests__/reducer.pbt.test.js`
    - Use `fast-check` (or equivalent JS PBT lib): generate arbitrary scan reports + category sequences; assert `toggle(toggle(S,c),c) == S`, "Tout cocher" then "Tout décocher" yields empty selection, no `Non supporté` ever in the set

  - [ ]* 11.8 Write unit tests for steps and hooks
    - Files: `src/legacy_sql_import/steps/__tests__/*.test.jsx`, `src/legacy_sql_import/hooks/__tests__/*.test.js`
    - Cover: extension filter rejection, size error messages, French strings present in every visible surface, disabled-state rendering, polling interval bounds, reducer transitions
    - _Requirements: 1.1-1.4, 3.1-3.9, 6.2, 13.1_

- [ ] 12. Deprecate the legacy importers (shims and warnings)
  - [ ] 12.1 Reduce `backend/import_legacy_mysql_dump.py` to a thin shim
    - Delete the inline `parse_values`, `iter_insert_statements`, `import_patients`, `import_consultations` implementations
    - Replace `main()` with the shim from design "backend/import_legacy_mysql_dump.py — reduced to a shim" section that calls `backend.legacy_sql_import.run_cli_legacy_import(DUMP_PATH, categories=["Patients", "Consultations"])`
    - Preserve the public `main()` signature and exit-code semantics so any external script keeps working
    - Implement `run_cli_legacy_import(dump_path, categories)` in `backend/legacy_sql_import/__init__.py` as a programmatic driver (no FastAPI request) that runs the same `ScanService` → `BackupService` → `ImportWorker` pipeline
    - _Requirements: design "Migration / Backwards Compatibility" section_

  - [ ] 12.2 Replace `_run_gestion_medicale_full_import` with a deprecated alias
    - In `backend/main.py`, rewrite `_run_gestion_medicale_full_import` to emit `warnings.warn(..., DeprecationWarning)` and delegate to `backend.legacy_sql_import.run_default_plan_import(DUMP_PATH)`
    - Implement `run_default_plan_import(dump_path)` in `backend/legacy_sql_import/__init__.py` that builds an `Import_Plan` selecting every `Supporté` category with default conflict action `Ignorer` and runs the worker
    - Preserve the existing return shape (`dict[str, Any]`) so the calling `_worker` in the threaded route in `main.py` keeps compiling
    - _Requirements: design "_run_gestion_medicale_full_import — deprecated alias" section_

  - [ ]* 12.3 Write unit test for shim and deprecated alias
    - File: `backend/tests/legacy_sql_import/test_deprecation_shims.py`
    - Cases: importing `backend.import_legacy_mysql_dump` does not error; calling its `main()` with a temp dump invokes the new pipeline; calling `_run_gestion_medicale_full_import` emits exactly one `DeprecationWarning` and returns the new pipeline's dict shape
    - _Requirements: design "Migration / Backwards Compatibility" section_

- [ ] 13. Final integration smoke test
  - [ ] 13.1 Build `tiny_dump.sql` synthetic fixture
    - Create `backend/tests/legacy_sql_import/fixtures/tiny_dump.sql` per design "Integration Test — Tiny Synthetic Dump" content (~50 rows: 10 patients with diacritics, 15 consultations mixing vital signs / anthropométrie, 5 rdvtable + 3 appointments, 3 motif, 8 medicine — 3 overlapping with seed, 4 ordonnance + 12 ordonnancemedicine, 2 courrier, 6 examenpatientstore, 1 configuration with 8 whitelisted keys, 5 ophtalmologie rows that must be skipped)
    - Include MySQL `CREATE TABLE` statements for every source table so the parser can validate column counts
    - _Requirements: design "Integration Test" section_

  - [ ] 13.2 Write the integration test (`test_integration_full_pipeline.py`)
    - File: `backend/tests/legacy_sql_import/test_integration_full_pipeline.py`
    - Step 1: build a fresh in-memory SQLite DB, load `backend/schema.sql`, run `ensure_legacy_sql_schema`
    - Step 2: drive the pipeline programmatically: `ScanService.scan(tiny_dump)` → `ConflictDetector.detect(...)` → `BackupService.create(...)` → `ImportWorker.run()`
    - Step 3: assert per-target-table row counts match the expected mapping (Req 10.1-10.18); diacritics preserved (SHA-256 of UTF-8); `bilans.visit_id` linkage biconditional per Req 10.13/10.14; `app_settings` has exactly the 8 whitelisted keys
    - Step 4: re-run the same import; assert every per-category `inserted == 0` (Property 9 cross-check); no new `old_record_links` rows
    - Step 5: mutate two source rows in-memory and re-run; assert exactly two updates and zero inserts
    - Step 6: optional real-dump smoke: if `GestionMedicaleDBbackup_02-05-2026.sql` (~57 MB) exists at the project root, run scan + import end-to-end against a temp DB and assert the import reaches status `done` within a generous timeout (skip via `pytest.mark.skipif` if the file is absent so CI stays green)
    - _Requirements: 9.6, 10.1-10.18, 13.2_

- [ ] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP, but every Property test MUST be implemented before the feature ships to ensure correctness coverage.
- Each task references specific requirements for traceability.
- Checkpoints (tasks 6, 10, 14) ensure incremental validation at logical boundaries (parser+schema+mappers, backend end-to-end, full integration).
- Property tests validate universal correctness properties; unit tests validate specific examples and edge cases — both are required per design "Testing Strategy".
- The deprecation shim tasks (12.1, 12.2) are deliberately late so the new pipeline is fully exercised before the old code paths are removed.
- The frontend mounts inside the existing `import-legacy` page in `src/App.jsx` next to `<ImportWizardPanel />`; the existing CSV/SQLite/JSON wizard is untouched.
- The integration smoke test (13.2) is the single end-to-end gate that ties together every backend module against the real `tiny_dump.sql` fixture and (optionally) the real ~57 MB dump.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "1.5", "3.1"] },
    { "id": 2, "tasks": ["1.6", "2.1", "3.2"] },
    { "id": 3, "tasks": ["2.2", "2.3"] },
    { "id": 4, "tasks": ["2.4", "2.5", "2.6", "2.7", "4.1", "5.1", "7.1", "7.3"] },
    { "id": 5, "tasks": ["4.2", "5.2", "5.3", "5.4", "5.5", "5.6", "7.2"] },
    { "id": 6, "tasks": ["4.3", "4.4", "4.5", "5.7", "7.4", "7.5"] },
    { "id": 7, "tasks": ["5.8", "8.1"] },
    { "id": 8, "tasks": ["5.9", "5.10", "5.11", "5.12", "8.2", "9.1"] },
    { "id": 9, "tasks": ["8.4", "9.2"] },
    { "id": 10, "tasks": ["9.3", "9.4"] },
    { "id": 11, "tasks": ["9.5", "9.6", "9.7", "9.8", "8.3"] },
    { "id": 12, "tasks": ["11.1"] },
    { "id": 13, "tasks": ["11.2", "11.3"] },
    { "id": 14, "tasks": ["11.4", "11.5"] },
    { "id": 15, "tasks": ["11.6", "11.7", "11.8"] },
    { "id": 16, "tasks": ["12.1", "12.2"] },
    { "id": 17, "tasks": ["12.3", "13.1"] },
    { "id": 18, "tasks": ["13.2"] }
  ]
}
```
