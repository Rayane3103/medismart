# Design Document — Sélection guidée d'import SQL legacy (`sql-import-selective-wizard`)

## Overview

Cette feature remplace les deux importeurs MySQL legacy actuels — `backend/import_legacy_mysql_dump.py` (qui n'importe que `patient` + `consultation`) et `_run_gestion_medicale_full_import` dans `backend/main.py` (opaque, tout-ou-rien, avale les erreurs) — par un assistant 7 étapes qui permet au médecin de :

1. Téléverser un dump `.sql` (max 500 MB, validé côté serveur).
2. Voir le contenu exact détecté (tables source, lignes, badge de support).
3. Cocher / décocher chaque catégorie d'entité (`Patients`, `Consultations`, `Rendez_Vous`, `Ordonnances`, `Courriers`, `Examens`, `Médicaments`, `Motifs_Visite`, `Configuration_Cabinet`, `Antécédents`, `Anthropométrie`, `Constantes_Vitales`, `Utilisateurs`, `Autre`).
4. Examiner les conflits détectés en lecture seule et choisir une action par conflit ou par catégorie.
5. Confirmer le plan, après quoi le système crée une sauvegarde automatique vérifiée puis lance l'import en arrière-plan.
6. Suivre la progression en temps réel et pouvoir annuler.
7. Lire un rapport final lisible avec compteurs par catégorie et accès aux erreurs.

Le design réutilise le plus possible l'infrastructure existante :

- `backend/migration/connectors.py` — pas modifié (il sert pour CSV/SQLite/JSON).
- `backend/migration/backup.py` — étendu (ajout d'une variante `Connection.backup()` + `PRAGMA integrity_check`).
- `backend/migration/importer.py` — gardé tel quel pour les autres importeurs ; les helpers (`_find_link`, `_upsert_link`, `compute_checksum`, `now_iso`) sont réutilisés.
- `backend/import_legacy_mysql_dump.py` — réduit à un mince shim qui appelle le nouveau parser et conserve sa signature `main()` pour les scripts existants.
- `_run_gestion_medicale_full_import` dans `backend/main.py` — gardé comme alias déprécié (warning + redirection vers la nouvelle UI).

Tout le code spécifique au dump GestionMedicale est regroupé dans un nouveau package : `backend/legacy_sql_import/`.

### Goals

- Donner au médecin un contrôle granulaire (catégorie par catégorie, conflit par conflit).
- Garantir l'idempotence : ré-importer le même dump deux fois ne crée jamais de doublon.
- Garantir la sécurité : sauvegarde automatique vérifiée avant tout `INSERT/UPDATE`, rollback automatique en cas d'erreur ou d'annulation.
- Être robuste : streaming pour les dumps de 500 MB, gestion explicite des erreurs MySQL d'encodage, gestion des dates `0000-00-00`.
- Être français-only côté UI (Req 13.1).

### Non-Goals

- Importer depuis MySQL en direct (déjà couvert par `read_mysql` dans `connectors.py`).
- Convertir des dumps non-MySQL (PostgreSQL `pg_dump`, SQL Server `bcp`, etc.).
- Migrer un schéma : seules les `INSERT INTO` sont parsées ; les `CREATE TABLE` du dump servent uniquement à compter les colonnes attendues.

---

## Architecture

### Architecture Overview (Mermaid)

```mermaid
flowchart TB
    subgraph Frontend ["Frontend — React (src/)"]
      Modal[LegacySqlImportWizardModal] --> Reducer((wizardReducer))
      Reducer --> S0[UploadStep]
      Reducer --> S1[ScanReportStep]
      Reducer --> S2[CategorySelectionStep]
      Reducer --> S3[ConflictReviewStep]
      Reducer --> S4[ConfirmationStep]
      Reducer --> S5[ProgressStep]
      Reducer --> S6[SummaryStep]
      Hook[useImportPolling 500-1500ms] -.-> S5
    end

    subgraph API ["FastAPI — backend/main.py routes"]
      RScan[POST /api/import/legacy-sql/scan]
      RConflict[POST /api/import/legacy-sql/detect-conflicts]
      RStart[POST /api/import/legacy-sql/start]
      RStatus[GET  /api/import/legacy-sql/status/&lt;sid&gt;]
      RCancel[POST /api/import/legacy-sql/cancel/&lt;sid&gt;]
      RReport[GET  /api/import/legacy-sql/report/&lt;jid&gt;]
      RErrors[GET  /api/import/legacy-sql/errors/&lt;jid&gt;]
    end

    subgraph Backend ["backend/legacy_sql_import/"]
      Parser[LegacyMysqlParser]
      Mapper[EntityCategoryMapper]
      Scan[ScanService]
      Conf[ConflictDetector]
      Backup[BackupService]
      Worker[ImportWorker]
      Mappers[RowMappers]
      Registry[ImportRegistry locks]
    end

    subgraph Migration ["backend/migration/"]
      MBackup[backup.py]
      MImp[importer.py helpers]
    end

    subgraph DB ["data/cardio_cabinet.db"]
      T1[(import_jobs)]
      T2[(import_logs)]
      T3[(old_record_links)]
      T4[(audit_log)]
      T5[(patients/visits/...)]
    end

    Modal -->|fetch| RScan
    Modal -->|fetch| RConflict
    Modal -->|fetch| RStart
    Hook -->|fetch| RStatus
    Modal -->|fetch| RCancel
    Modal -->|fetch| RReport
    Modal -->|fetch| RErrors

    RScan --> Scan
    RConflict --> Conf
    RStart --> Backup
    RStart --> Worker
    Scan --> Parser
    Scan --> Mapper
    Worker --> Parser
    Worker --> Mappers
    Backup --> MBackup
    Mappers --> MImp
    Worker --> Registry

    Worker --> T1
    Worker --> T2
    Worker --> T3
    Backup --> T1
    Worker --> T4
    Worker --> T5
    Conf --> T5
```

### Wizard State Sequence (Mermaid)

```mermaid
sequenceDiagram
    actor Doctor
    participant W as Wizard (React)
    participant API as FastAPI
    participant P as LegacyMysqlParser
    participant CD as ConflictDetector
    participant B as BackupService
    participant IW as ImportWorker
    participant DB as SQLite

    Doctor->>W: Téléverse dump.sql
    W->>API: POST /scan (multipart, session_id)
    API->>P: stream parse
    P-->>API: Scan_Report
    API-->>W: 200 + report
    W->>Doctor: Étape 2 (rapport scan)
    Doctor->>W: Coche les catégories
    W->>API: POST /detect-conflicts {selected, session_id}
    API->>CD: read-only pass (PRAGMA query_only=1)
    CD-->>API: Conflict[]
    API-->>W: 200 + conflicts
    Doctor->>W: Choisit actions, confirme
    W->>API: POST /start {plan, session_id}
    API->>B: create snapshot (Connection.backup)
    B-->>API: backup_path verified
    API->>IW: spawn thread (job_id, plan, cancel_event)
    API-->>W: 202 + job_id
    loop polling 500-1500 ms
        W->>API: GET /status/{session_id}
        API-->>W: {phase, per-category counters}
    end
    Doctor-->>W: (option) Annuler
    W->>API: POST /cancel/{session_id}
    API->>IW: cancel_event.set()
    IW->>DB: rollback to backup
    IW->>DB: PRAGMA integrity_check
    IW-->>API: status=rolled_back
    W->>API: GET /report/{job_id}
    API-->>W: 200 + summary
    W->>Doctor: Étape 7 (résumé)
```

### 7 Wizard Steps

| # | Nom interne | Composant React | Endpoint déclenché | Sortie |
|---|---|---|---|---|
| 0 | `Upload` | `<UploadStep>` | `POST /scan` (multipart) | `session_id`, `Scan_Report` |
| 1 | `Scan` | `<ScanReportStep>` | (lit le rapport en mémoire) | navigation |
| 2 | `Selection` | `<CategorySelectionStep>` | (état local) | `selected_categories[]` |
| 3 | `Conflict_Review` | `<ConflictReviewStep>` | `POST /detect-conflicts` | `conflict_resolutions{}` |
| 4 | `Confirmation` | `<ConfirmationStep>` | `POST /start` | `job_id` |
| 5 | `Progress` | `<ProgressStep>` | poll `GET /status/<sid>`, `POST /cancel/<sid>` | live counters |
| 6 | `Summary` | `<SummaryStep>` | `GET /report/<jid>`, `GET /errors/<jid>` | rapport final |

Si `Conflict[]` est vide après l'étape 3, le wizard saute directement à l'étape 4 (Req 4.8).

### Concurrency Model

Un seul import à la fois sur la machine. Deux verrous combinés :

1. **In-memory registry** (process-local) : `backend/legacy_sql_import/registry.py` détient `ACTIVE_IMPORTS: dict[str, ImportSession]` protégé par un `threading.RLock`. Une 2e tentative renvoie HTTP 409 « Un import est déjà en cours ».
2. **OS-level lock file** : `data/imports/.import.lock` ouvert avec `O_EXCL | O_CREAT` (Windows : `msvcrt.locking(LK_NBLCK)`, POSIX : `fcntl.flock(LOCK_EX | LOCK_NB)`). Garantit qu'un autre process backend (ex. dev + bundle Tauri lancés simultanément) ne pose pas de double import.

Le worker tourne dans un `threading.Thread` daemon. Le cancel passe par `threading.Event` consulté **entre chaque batch** (taille de batch = 500 lignes par catégorie) et **entre chaque catégorie** (Req 6.4 : ≤ 5000 ms).

---

## Components and Interfaces

Toutes les nouveautés vivent sous `backend/legacy_sql_import/`. Module layout :

```
backend/
├── legacy_sql_import/
│   ├── __init__.py              # exporte les classes publiques
│   ├── parser.py                # LegacyMysqlParser
│   ├── categories.py            # EntityCategoryMapper + tables source -> Entity_Category
│   ├── scan_service.py          # ScanService
│   ├── conflict_detector.py     # ConflictDetector
│   ├── backup_service.py        # BackupService (étend migration/backup.py)
│   ├── worker.py                # ImportWorker (thread + cancel + rollback)
│   ├── registry.py              # in-memory + OS lock
│   ├── routes.py                # FastAPI router /api/import/legacy-sql/*
│   ├── auth.py                  # require_doctor_or_admin dependency + audit helpers
│   ├── dates.py                 # parse_legacy_date (Req 13.4-13.7)
│   ├── encoding.py              # decode_with_fallback (Req 2.11, 13.8)
│   └── row_mappers/
│       ├── __init__.py          # registry: dict[Entity_Category, RowMapper]
│       ├── base.py              # RowMapper protocol
│       ├── patient.py           # PatientMapper
│       ├── antecedent.py        # AntecedentMapper (append into dedicated antecedent fields)
│       ├── consultation.py      # ConsultationMapper -> visits + vital_signs + anthropometric_records
│       ├── rdv.py               # RdvMapper / AppointmentMapper (rdvtable + appointments)
│       ├── medicine.py          # MedicineMapper -> medicines_db
│       ├── ordonnance.py        # OrdonnanceMapper -> prescriptions + prescription_items
│       ├── courrier.py          # CourrierMapper -> generated_documents
│       ├── examen.py            # ExamenMapper -> bilans + bilan_items
│       ├── motif.py             # MotifMapper -> visit_types
│       └── configuration.py     # ConfigurationMapper -> app_settings (whitelist)
└── tests/
    └── legacy_sql_import/
        ├── conftest.py
        ├── test_parser_unit.py
        ├── test_parser_pbt.py            # PBT 1 - round-trip (hypothesis)
        ├── test_idempotence_pbt.py       # PBT 2 - re-import = 0 inserts (hypothesis stateful)
        ├── test_dates.py
        ├── test_encoding.py
        ├── test_row_mappers.py
        ├── test_conflict_detector.py
        ├── test_backup_service.py
        ├── test_worker_cancel.py
        └── fixtures/
            └── tiny_dump.sql              # ~50 rows, every Entity_Category
```

### Backend Components

#### `LegacyMysqlParser` (`backend/legacy_sql_import/parser.py`)

Parser **streaming** (lit le fichier ligne par ligne, ne charge jamais le dump entier en RAM) qui produit pour chaque table source un itérateur de tuples `(row_index, columns, values)`.

```python
class LegacyMysqlParser:
    MYSQL_ESCAPES: dict[str, str]  # {"0": "\0", "n": "\n", "r": "\r", "t": "\t",
                                   #  "b": "\b", "Z": "\x1a", "\\": "\\", "'": "'", '"': '"'}

    def __init__(self, dump_path: Path, max_size_bytes: int = 2_147_483_648):
        ...

    def iter_create_tables(self) -> Iterator[CreateTableInfo]:
        """Première passe: récupère les noms de tables et leurs colonnes."""

    def iter_insert_rows(self, table_name: str) -> Iterator[ParsedRow]:
        """Deuxième passe streaming: yield ParsedRow(index, values: list[Any])."""

    @staticmethod
    def serialize_insert_block(table: str, columns: list[str],
                               rows: list[list[Any]]) -> str:
        """Inverse de iter_insert_rows — utilisé par PBT 1 et par les tests."""

    @staticmethod
    def unescape_token(raw: str, quoted: bool) -> str | None:
        """Décode une valeur MySQL: NULL non-quoté -> None,
        '\\' -> backslash, '\\'' -> ', '\"' -> ", '\\n', '\\r', '\\t', '\\0', '\\Z', '\\b',
        et le double-quote MySQL '' -> ' à l'intérieur d'une chaîne quoted."""
```

`ParsedRow` :

```python
@dataclass(frozen=True)
class ParsedRow:
    index: int           # 0-based dans la table source
    source_table: str
    values: list[Any]    # None pour NULL non-quoté, "NULL" pour 'NULL' quoted
```

Extensions par rapport à `import_legacy_mysql_dump.parse_values` :
- support du double-quote `''` MySQL,
- support de `\Z`, `\b`, `\0` (Req 2.3),
- yield d'un objet `MismatchEntry` quand le row count diffère du `CREATE TABLE` (Req 2.5),
- décodage avec fallback Latin-1 puis CP-1252 puis remplacement U+FFFD (Req 2.11),
- comptage des `encoding_replacements` (Req 2.11).

Le parser est volontairement **séparé** de l'I/O de la base — il ne touche jamais à SQLite, ce qui le rend testable comme une fonction pure.

#### `EntityCategoryMapper` (`backend/legacy_sql_import/categories.py`)

Mapping statique source-table → `Entity_Category` + status :

```python
ENTITY_CATEGORIES: dict[str, CategoryInfo] = {
    "patient":               CategoryInfo("Patients",              "Supporté",                ["patients"]),
    "antecedent":            CategoryInfo("Antécédents",           "Supporté",                ["patients"]),
    "consultation":          CategoryInfo("Consultations",         "Supporté",                ["visits", "vital_signs", "anthropometric_records"]),
    "rdvtable":              CategoryInfo("Rendez_Vous",           "Supporté",                ["appointments"]),
    "appointments":          CategoryInfo("Rendez_Vous",           "Supporté",                ["appointments"]),
    "motif":                 CategoryInfo("Motifs_Visite",         "Supporté",                ["visit_types"]),
    "medicine":              CategoryInfo("Médicaments",           "Supporté",                ["medicines_db"]),
    "ordonnance":            CategoryInfo("Ordonnances",           "Supporté",                ["prescriptions"]),
    "ordonnancemedicine":    CategoryInfo("Ordonnances",           "Supporté",                ["prescription_items"]),
    "courrier":              CategoryInfo("Courriers",             "Supporté",                ["generated_documents"]),
    "examenpatientstore":    CategoryInfo("Examens",               "Supporté",                ["bilans", "bilan_items"]),
    "configuration":         CategoryInfo("Configuration_Cabinet", "Partiellement supporté", ["app_settings"]),
    "users":                 CategoryInfo("Utilisateurs",          "Partiellement supporté", ["users"]),
    # tables connues mais sans cible -> "Non supporté"
    "ophtalmologie":         CategoryInfo("Ophtalmologie",         "Non supporté",            []),
    "vaccination":           CategoryInfo("Vaccination",           "Non supporté",            []),
    "diabete_pediatrique":   CategoryInfo("Diabète_Pédiatrique",   "Non supporté",            []),
}

def classify(source_table: str) -> CategoryInfo:
    """Retourne ENTITY_CATEGORIES.get(source_table, CategoryInfo('Autre','Non supporté',[]))."""
```

#### `ScanService` (`backend/legacy_sql_import/scan_service.py`)

```python
class ScanService:
    def scan(self, dump_path: Path) -> ScanReport:
        """1) Vérifie taille (1 byte .. 2 GB).
        2) Première passe: collecte CREATE TABLE.
        3) Deuxième passe: compte les lignes par table, détecte mismatched_rows.
        4) Classifie chaque table via EntityCategoryMapper.classify.
        5) Retourne ScanReport agrégé par Entity_Category."""

@dataclass
class ScanReport:
    total_rows: int
    file_size_mb: float                       # 2 décimales
    encoding_replacements: int
    categories: list[CategorySection]         # une par Entity_Category
    mismatched_rows: list[MismatchEntry]
    missing_schema: list[str]                 # tables sans CREATE TABLE
    session_id: str

@dataclass
class CategorySection:
    name: str                                 # "Patients", "Consultations"...
    status: str                               # "Supporté" | "Partiellement supporté" | "Non supporté"
    source_tables: list[str]
    target_tables: list[str]
    row_count: int                            # entier ≥ 0
```

#### `ConflictDetector` (`backend/legacy_sql_import/conflict_detector.py`)

```python
class ConflictDetector:
    def __init__(self, db_path: Path, parser: LegacyMysqlParser): ...

    def detect(self, selected: list[str], session_id: str) -> ConflictReport:
        """Ouvre la DB en mode read-only:
            sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
            puis exécute conn.execute('PRAGMA query_only=1').
        Pour chaque catégorie, applique les règles de Req 4.2-4.6."""

@dataclass
class Conflict:
    category: str
    legacy_id: str            # PK source
    colliding_fields: dict    # {"legacy_patient_id": 42, "code": "P-001"}
    medismart_id: int         # id existant en DB
    target_table: str

@dataclass
class ConflictReport:
    total_by_category: dict[str, int]
    sample: list[Conflict]    # les 500 premiers (Req 4.9)
```

#### `BackupService` (`backend/legacy_sql_import/backup_service.py`)

Étend `backend/migration/backup.py` (qui fait juste un `shutil.copy2`) avec une variante conforme à Req 5 qui utilise l'API binding `Connection.backup()` (sûre même quand WAL est actif et qu'il y a des transactions ouvertes) :

```python
class BackupService:
    BACKUP_DIR = Path("data/backups")
    PREFIX     = "pre_import_"            # distinct de pre_migration_*

    def create(self, db_path: Path, lock_timeout_s: float = 10.0) -> Path:
        """1) Connexion source (read).
        2) Crée backups dir.
        3) Ouvre dest = data/backups/pre_import_<ts>.sqlite3
        4) src.backup(dest, pages=1024, sleep=0.250) avec timeout 10 s.
        5) verify(dest) -> ouvre, vérifie taille > 0, integrity_check 'ok'.
        6) Retourne dest path absolu."""

    def verify(self, backup_path: Path) -> None:
        """Ouvre, vérifie size > 0 ET PRAGMA integrity_check == 'ok'."""

    def restore(self, backup_path: Path, db_path: Path) -> None:
        """Procédure de Req 7.1: ferme connexions, copie, ré-ouvre, integrity_check."""

    def prune(self) -> None:
        """Garde les 20 plus récents pre_import_*.sqlite3 (Req 5.7).
        N'efface JAMAIS pre_migration_*.sqlite3 (glob distinct)."""
```

Les imports du module `migration/backup.py` (`create_backup`, `restore_backup`, `list_import_backups`) ne sont pas modifiés ; on n'y ajoute qu'une nouvelle fonction `connection_backup(src_path, dest_path, lock_timeout_s)` que `BackupService.create` appelle.

#### `ImportWorker` (`backend/legacy_sql_import/worker.py`)

```python
class ImportWorker:
    BATCH_SIZE = 500
    PER_CATEGORY_ERROR_LIMIT = 1001          # Req 11.4
    GLOBAL_ERROR_LIMIT       = 5001          # Req 11.5

    def __init__(self, job_id: int, session_id: str, plan: ImportPlan,
                 dump_path: Path, db_path: Path, user_id: int,
                 cancel_event: threading.Event,
                 progress_state: ProgressState): ...

    def run(self) -> None:
        """1) audit_log 'legacy_sql_import_started' (Req 12.3).
        2) BackupService.create  -> import_jobs.backup_path (Req 5.3).
        3) Pour chaque catégorie en ordre de selection (Req 6.5):
             - cancel_event.is_set() ? -> rollback path.
             - BEGIN TRANSACTION
             - parser.iter_insert_rows(source_table)
             - mapper.map_row(row) sous batch BATCH_SIZE
             - sur exception: import_logs(action='error') (Req 11.1-3),
               increment per_category_errors;
               if per_category_errors == 1001: stop catégorie, marque
               'error_threshold_exceeded' (Req 11.4)
               if global_errors >= 5001: cancel + rollback (Req 11.5)
             - COMMIT
        4) FTS rebuild (Req 8.7): INSERT INTO patients_fts(patients_fts) VALUES('rebuild')
           idem medicines_fts.
        5) status='done', finished_at, audit_log 'legacy_sql_import_finished'."""

    def _rollback(self, trigger: str, reason: str) -> None:
        """1) Ferme connexions (close all).
        2) BackupService.restore.
        3) PRAGMA integrity_check.
        4) status='rolled_back' OU 'rollback_failed' (Req 7.4).
        5) import_jobs.errors = json.dumps({trigger, reason[:2000]})."""
```

Les `RowMappers` produisent un `MappedWrite` (un objet décrit ci-dessous) qui contient les `INSERT/UPDATE` à exécuter. Le worker les exécute lui-même pour pouvoir tracer chaque erreur et incrémenter les compteurs.

`ProgressState` est un objet thread-safe (`threading.Lock`) lu par l'endpoint `GET /status` :

```python
@dataclass
class ProgressState:
    phase: str                       # "backing_up" | "running" | "rolling_back" | "done"
    started_at: str                  # ISO
    per_category: dict[str, CategoryProgress]
    global_errors: int
    cancelled: bool

@dataclass
class CategoryProgress:
    name: str
    total_rows: int
    current_row: int
    inserted: int
    updated: int
    skipped: int
    errors: int
    pct: float                       # 0.0..100.0 (1 décimale, Req 6.3)
    threshold_exceeded: bool         # Req 11.4
```

#### `RowMappers` (`backend/legacy_sql_import/row_mappers/`)

Une classe par `Entity_Category` implémentant le protocole :

```python
class RowMapper(Protocol):
    source_tables: list[str]
    target_tables: list[str]
    legacy_id_column: str | None     # ex. "legacy_patient_id"

    def lookup_existing(self, conn: sqlite3.Connection,
                        row: ParsedRow) -> int | None:
        """Chaîne de recherche pour idempotence (Req 9):
        1) target_table.legacy_*_id == row.values[<pk_index>]
        2) old_record_links(source_name, old_table, old_id)
        3) None -> nouvelle insertion."""

    def checksum(self, row: ParsedRow) -> str:
        """SHA-256 court via importer.compute_checksum sur les champs clés."""

    def map_row(self, conn: sqlite3.Connection, row: ParsedRow,
                conflict_resolution: str,
                patient_id_map: dict[int, int]) -> MappedWrite:
        """Applique smart enrichment (Req 10.2 — append antécédents avec \\n),
        date parsing (dates.parse_legacy_date),
        missing-parent linkage (Req 10.17/10.18),
        produit MappedWrite ou MappedSkip ou MappedError."""
```

`MappedWrite` est un sum-type :

```python
@dataclass
class MappedInsert:
    target_table: str
    columns: dict[str, Any]
    legacy_id_column: str | None
    legacy_id_value: int | None
    extra_inserts: list[MappedInsert] = field(default_factory=list)  # vital_signs etc.

@dataclass
class MappedUpdate:
    target_table: str
    target_id: int
    columns: dict[str, Any]
    mode: Literal["fill_empty", "overwrite"]

@dataclass
class MappedSkip:
    reason: str                              # "duplicate", "missing_parent", "unchanged_checksum"
    log_action: str                          # "skipped" | "skipped_missing_parent" | ...

@dataclass
class MappedError:
    error: str
    legacy_id: str | None

MappedWrite = MappedInsert | MappedUpdate | MappedSkip | MappedError
```

Cette séparation rend chaque mapper testable comme une fonction pure (input : `ParsedRow`, output : `MappedWrite`) — fondation pour PBT 2.

### REST API

Toutes les routes sont sous `/api/import/legacy-sql/*` (router monté dans `backend/main.py` via `app.include_router(routes.router)`). Toutes utilisent `Depends(require_doctor_or_admin)` (Req 12.1, 12.2).

| Méthode | Chemin | Body / Params | Réponse |
|---|---|---|---|
| `POST` | `/scan` | `multipart/form-data { file, session_id }` | `{ session_id, scan_report }` |
| `POST` | `/detect-conflicts` | `{ session_id, selected_categories[] }` | `ConflictReport` |
| `POST` | `/start` | `{ session_id, selected_categories[], conflict_resolutions[], category_default_actions{} }` | `{ job_id, status:"started" }` |
| `GET`  | `/status/{session_id}` | — | `ProgressState` (snapshot) |
| `POST` | `/cancel/{session_id}` | — | `{ acknowledged:true }` |
| `GET`  | `/report/{job_id}` | — | `{ job, per_category, totals, duration_s }` |
| `GET`  | `/errors/{job_id}` | `?page=1&size=50` | `{ rows, total, page, size }` |

Toutes réponses sont en JSON UTF-8 ; tous les messages d'erreur sont en français (Req 13.1).

#### Auth & audit middleware (`auth.py`)

- `require_doctor_or_admin` : dépendance FastAPI qui :
  - extrait le user de la session/JWT (réutilise le mécanisme actuel de `auth_service.py`),
  - retourne HTTP 401 si non-authentifié (Req 12.1),
  - retourne HTTP 403 avec body `{ "detail": "Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer" }` si rôle ≠ doctor/admin (Req 12.2).
- `audit_start(conn, job_id, user_id, dump_filename, selected_categories)` : insère exactement une ligne dans `audit_log` **avant** le premier `INSERT` de données (Req 12.3) — la transaction d'audit est `BEGIN IMMEDIATE` ; en cas d'échec d'écriture, le worker met l'`import_jobs.status = 'error'` et arrête immédiatement (Req 12.5).
- `audit_finish(conn, job_id, user_id, status, per_category)` : insère exactement une ligne au statut terminal (Req 12.4).

### Frontend Components

Tout le code vit sous `src/legacy_sql_import/` :

```
src/legacy_sql_import/
├── LegacySqlImportWizardModal.jsx      # entrée
├── steps/
│   ├── UploadStep.jsx
│   ├── ScanReportStep.jsx
│   ├── CategorySelectionStep.jsx
│   ├── ConflictReviewStep.jsx
│   ├── ConfirmationStep.jsx
│   ├── ProgressStep.jsx
│   └── SummaryStep.jsx
├── state/
│   ├── reducer.js                      # state machine
│   └── actions.js                      # action creators
├── hooks/
│   ├── useImportPolling.js             # 500-1500ms (Req 6.2)
│   └── useFileValidator.js             # extension + size (Req 1)
├── api.js                              # fetch wrappers
└── strings.fr.js                       # toutes les strings (Req 13.1)
```

Le wizard est ouvert depuis la page Paramètres / Import legacy (l'entrée existante `<ImportWizardPanel />` est conservée pour les imports CSV/Excel/SQLite ; le bouton « Importer un dump SQL GestionMedicale » ouvre `<LegacySqlImportWizardModal />`).

#### Reducer state machine (`state/reducer.js`)

```javascript
const initialState = {
  step: 'upload',           // 'upload' | 'scan' | 'selection' | 'conflict' | 'confirm' | 'progress' | 'summary'
  sessionId: null,
  scanReport: null,
  selected: new Set(),      // Entity_Category names
  conflictReport: null,
  conflictResolutions: {},  // { [conflict_key]: 'ignore'|'merge'|'overwrite'|'duplicate' }
  categoryDefaults: {},     // { [Entity_Category]: 'ignore' }   (Req 4.14)
  jobId: null,
  progress: null,
  finalReport: null,
  error: null,
};

// Transitions: UPLOAD_OK -> scan, SCAN_OK -> selection, SELECT_OK -> conflict,
//              CONFLICT_DONE -> confirm (ou skip vers confirm si 0 conflit, Req 4.8),
//              START_OK -> progress, IMPORT_DONE -> summary,
//              CANCEL_OK -> summary (avec status=rolled_back),
//              RESET -> upload
```

Les transitions arrière (« Précédent ») sont autorisées seulement avant `START_OK`. À partir de `progress`, seul `Annuler` ou `Fermer` (en summary) sont disponibles.

#### `useImportPolling` (Req 6.2)

```javascript
function useImportPolling(sessionId, enabled) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!enabled || !sessionId) return;
    let cancelled = false;
    let delay = 500;            // start at 500 ms
    const tick = async () => {
      try {
        const s = await fetch(`/api/import/legacy-sql/status/${sessionId}`).then(r => r.json());
        if (cancelled) return;
        setState(s);
        // back-off: doubler jusqu'à 1500 max
        delay = Math.min(1500, Math.round(delay * 1.5));
        if (s.phase === 'done' || s.phase === 'rolled_back' || s.phase === 'rollback_failed' || s.phase === 'error') return;
        setTimeout(tick, delay);
      } catch {
        if (!cancelled) setTimeout(tick, 1500);
      }
    };
    tick();
    return () => { cancelled = true; };
  }, [sessionId, enabled]);
  return state;
}
```

L'interval respecte `500 ms ≤ delay ≤ 1500 ms` (Req 6.2).

---

## Data Models

Trois tables existantes sont enrichies. **Aucune n'est créée** par cette feature — toutes existent déjà (le runtime les crée dans `backend/main.py`, certaines aussi dans `schema.sql`).

### `import_jobs` — état de l'import (existant, runtime créé dans `main.py:1721`)

Colonnes existantes utilisées tel quel : `id`, `source_type`, `source_name`, `status`, `dry_run`, `on_duplicate`, `errors`, `backup_path`, `mapping_json`, `created_at`, `finished_at`, `patients_total`, `patients_imported`, `patients_skipped`, `patients_merged`, `patients_updated`, `visits_imported`.

Colonnes ajoutées par cette feature (Req 6.6, 7.3, 12.3) :

```sql
ALTER TABLE import_jobs ADD COLUMN started_at TEXT;
ALTER TABLE import_jobs ADD COLUMN selected_categories TEXT;       -- JSON list
ALTER TABLE import_jobs ADD COLUMN conflict_resolutions TEXT;      -- JSON dict
ALTER TABLE import_jobs ADD COLUMN per_category_counters TEXT;     -- JSON dict
ALTER TABLE import_jobs ADD COLUMN rollback_trigger TEXT;          -- Req 7.3
ALTER TABLE import_jobs ADD COLUMN session_id TEXT;
ALTER TABLE import_jobs ADD COLUMN dump_filename TEXT;
CREATE INDEX IF NOT EXISTS idx_import_jobs_session ON import_jobs(session_id);
```

`status` accepte les valeurs : `started`, `backing_up`, `running`, `done`, `error`, `cancelled`, `failed`, `rolled_back`, `rollback_failed`. (Pas de contrainte `CHECK` SQL — validée côté Python pour rester compatible avec la feature `dry_run`/`on_duplicate` actuelle.)

### `import_logs` — log par-ligne (existant, `main.py:1739`)

Colonnes existantes : `id`, `job_id`, `entity`, `action`, `details`, `created_at`.

Ajouts pour cette feature (Req 6.7, 11.1, 13.7) :

```sql
ALTER TABLE import_logs ADD COLUMN row_index INTEGER;
ALTER TABLE import_logs ADD COLUMN source_table TEXT;
CREATE INDEX IF NOT EXISTS idx_import_logs_job_action ON import_logs(job_id, action);
CREATE INDEX IF NOT EXISTS idx_import_logs_job_row ON import_logs(job_id, row_index);
```

`action` valeurs canoniques utilisées par la feature :
`insert`, `update`, `error`, `skipped`, `skipped_missing_parent`, `linked_to_existing_parent`, `unparseable_date`, `undecodable_text`, `error_threshold_exceeded`, `rollback_started`, `rollback_failed`.

`details` est un JSON texte (≤ 2000 caractères) ; le worker tronque les messages d'exception à 500 caractères (Req 6.7).

### `old_record_links` — chaîne d'idempotence (existant, `main.py:1799`)

Schema actuel : `id, source_name, source_type, old_table, old_id, medismart_table, medismart_id, checksum, imported_at, last_seen_at` avec index unique sur `(source_name, old_table, old_id)`. **Aucun changement requis.**

Convention pour cette feature : `source_name` = filename du dump (ex. `GestionMedicaleDBbackup_02-05-2026.sql`) ; `source_type = 'gestion_medicale_sql'` ; `old_table` = nom de la table source MySQL (ex. `consultation`) ; `old_id` = la PK source en string.

### Migration SQL Snippet

À appliquer une fois au démarrage (idempotent — `_ensure_schema` dans `main.py` exécute déjà ce pattern de `try / except` autour des `ALTER TABLE`) :

```sql
-- backend/legacy_sql_import/migrations.sql (executed by ensure_legacy_sql_schema())

ALTER TABLE import_jobs ADD COLUMN started_at TEXT;
ALTER TABLE import_jobs ADD COLUMN selected_categories TEXT;
ALTER TABLE import_jobs ADD COLUMN conflict_resolutions TEXT;
ALTER TABLE import_jobs ADD COLUMN per_category_counters TEXT;
ALTER TABLE import_jobs ADD COLUMN rollback_trigger TEXT;
ALTER TABLE import_jobs ADD COLUMN session_id TEXT;
ALTER TABLE import_jobs ADD COLUMN dump_filename TEXT;
CREATE INDEX IF NOT EXISTS idx_import_jobs_session ON import_jobs(session_id);

ALTER TABLE import_logs ADD COLUMN row_index INTEGER;
ALTER TABLE import_logs ADD COLUMN source_table TEXT;
CREATE INDEX IF NOT EXISTS idx_import_logs_job_action ON import_logs(job_id, action);
CREATE INDEX IF NOT EXISTS idx_import_logs_job_row    ON import_logs(job_id, row_index);
```

Les colonnes `legacy_*_id` sur les tables cibles existent déjà ou sont ajoutées par les `ALTER TABLE` du runtime de `main.py` (cf. `backend/main.py:1840+` et `backend/import_legacy_mysql_dump.ensure_schema`). Les nouvelles colonnes nécessaires par cette feature :

```sql
-- already present
-- ALTER TABLE patients ADD COLUMN legacy_patient_id INTEGER;
-- ALTER TABLE visits   ADD COLUMN legacy_consultation_id INTEGER;

-- new for this feature (idempotent ALTER ... wrapped in try/except)
ALTER TABLE appointments         ADD COLUMN legacy_rdv_id INTEGER;
ALTER TABLE appointments         ADD COLUMN legacy_app_id INTEGER;
ALTER TABLE prescriptions        ADD COLUMN legacy_ordonnance_id INTEGER;
ALTER TABLE generated_documents  ADD COLUMN legacy_courrier_id INTEGER;
ALTER TABLE generated_documents  ADD COLUMN legacy_source TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_legacy_rdv  ON appointments(legacy_rdv_id) WHERE legacy_rdv_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_legacy_app  ON appointments(legacy_app_id) WHERE legacy_app_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pres_legacy_ordo         ON prescriptions(legacy_ordonnance_id) WHERE legacy_ordonnance_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gendocs_legacy_courrier  ON generated_documents(legacy_courrier_id) WHERE legacy_courrier_id IS NOT NULL;
```

### State Machine — `import_jobs.status`

```mermaid
stateDiagram-v2
    [*] --> started: POST /start
    started --> backing_up: BackupService.create()
    backing_up --> running: backup verified
    backing_up --> error: backup failed (Req 5.4)
    running --> done: tous categories OK
    running --> error: audit-write fail (Req 12.5)
    running --> cancelled: user clicks Annuler
    running --> failed: worker crash (Req 6.8)
    cancelled --> rolled_back: rollback OK (Req 7.3)
    failed --> rolled_back: rollback OK
    error --> rolled_back: rollback OK after 11.5
    cancelled --> rollback_failed: rollback fail (Req 7.4)
    failed --> rollback_failed: rollback fail
    error --> rollback_failed: rollback fail
    done --> [*]
    rolled_back --> [*]
    rollback_failed --> [*]
```

Status terminaux : `done`, `rolled_back`, `rollback_failed`. Les autres sont transitoires.

### Idempotence Lookup Chain

Pour chaque `ParsedRow`, dans cet ordre :

1. **`legacy_*_id` direct** — si la table cible a une colonne dédiée (`patients.legacy_patient_id`, `visits.legacy_consultation_id`, `appointments.legacy_rdv_id`, etc.), `SELECT id FROM <target> WHERE legacy_*_id = ?` (Req 9.1).
2. **`old_record_links`** — sinon (et toujours en complément), `SELECT medismart_id FROM old_record_links WHERE source_name=? AND old_table=? AND old_id=?` (Req 9.2-9.4, 9.7).
3. **Checksum short-circuit** — si une ligne est trouvée et que `old_record_links.checksum == compute_checksum(row)`, `MappedSkip("unchanged_checksum")` (Req 9.6).
4. Sinon, l'action dépend de `conflict_resolutions[conflict_key]` (Req 4.11) ou de la valeur par défaut de la catégorie.

À chaque écriture réussie, le worker `_upsert_link(...)` (réutilisé de `migration/importer.py`). Si l'upsert sur `old_record_links` échoue, le worker `ROLLBACK` la transaction de la ligne courante et incrémente `errors` au lieu de `inserted` (Req 9.8).

---

## Correctness Properties

*Une propriété est une caractéristique ou un comportement qui doit rester vrai à travers toutes les exécutions valides du système — un énoncé formel de ce que le logiciel doit faire. Les propriétés font le pont entre la spécification lisible par un humain et les garanties de correction vérifiables par machine.*

Cette feature couvre du **parsing de format** (MySQL escapes, NULL/'NULL', encoding fallback), de la **logique métier pure** (mappers source → cible, parsing de dates, idempotence) et des **invariants transactionnels** (no-write-before-backup, exactly-one-error-log-per-exception). Tous ces volets sont **propices au PBT** : entrées vastes, sorties déterministes, propriétés universelles claires.

Chaque propriété ci-dessous est issue de l'analyse de prework et reflète l'élimination de redondances logiques (round-trip parser absorbe les escapes, re-import absorbe les chaînes de lookup, etc.).

### Property 1: Parser MySQL round-trip preservation

*For any* valid `INSERT INTO ... VALUES (...)` block whose serialised form is up to 1 MB and contains arbitrary combinations of MySQL escape sequences (`\\`, `\'`, `\"`, `\n`, `\r`, `\t`, `\0`, `\Z`, `\b`, the doubled `''`), unquoted `NULL` tokens, quoted `'NULL'` tokens, integer literals, and decimal literals, parsing the block, then serialising the parsed rows back to a MySQL-compatible block via `LegacyMysqlParser.serialize_insert_block`, then re-parsing, SHALL produce a row sequence with the same row count, the same column count per row, and the same Python value AND Python type at every cell as the original parse.

**Validates: Requirements 2.2, 2.3, 2.4, 2.10**

### Property 2: Encoding fallback handles arbitrary bytes safely

*For any* finite byte sequence and *for any* declared encoding, `decode_with_fallback(bytes, encoding)` SHALL return a `(decoded_str, replacement_count)` pair such that `decoded_str` is a valid Python `str`, `replacement_count` is a non-negative integer counting only positions where neither UTF-8 nor Latin-1 nor CP-1252 decoded the byte successfully, and the U+FFFD replacement character appears in `decoded_str` only at those exact positions.

**Validates: Requirements 2.11, 13.8**

### Property 3: Source-table classification is total

*For any* string `s`, `EntityCategoryMapper.classify(s)` SHALL return a `CategoryInfo` whose `status` is exactly one of `Supporté`, `Partiellement supporté`, `Non supporté`, AND if `s` is a key in `ENTITY_CATEGORIES` the returned info SHALL be the dict's value for that key, otherwise the returned info SHALL be `CategoryInfo("Autre", "Non supporté", [])`.

**Validates: Requirements 2.7, 2.8**

### Property 4: Scan report aggregates are consistent

*For any* `Scan_Report` produced by `ScanService.scan`, the `total_rows` field SHALL equal the sum of `category.row_count` over every `category` in `categories`, AND `file_size_mb` SHALL equal `round(file_size_bytes / 1_048_576, 2)`.

**Validates: Requirements 2.9**

### Property 5: Conflict detection is read-only and rule-correct

*For any* SQLite database state and *for any* selection of categories, the call to `ConflictDetector.detect(selected, session_id)` SHALL leave the database byte-identical (same SHA-256 of the file contents, same `PRAGMA integrity_check` result, same row counts for every table) AND SHALL flag a conflict for a candidate row in entity type `E` if and only if at least one of the predicates listed in Requirement 4.2 (Patients), 4.3 (Visits), 4.4 (Appointments), 4.5 (Prescriptions), 4.6 (Documents) — instantiated for entity type `E` — holds between the candidate row and at least one existing row in the corresponding target table.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6**

### Property 6: Selection reducer is involutive on toggle

*For any* set `S` of categories from a `Scan_Report` and *for any* category `c` that has status `Supporté` or `Partiellement supporté`, applying the selection-toggle reducer twice with the same `c` returns the original selection: `toggle(toggle(S, c), c) == S`. *For any* `S`, applying `Tout cocher` then `Tout décocher` results in an empty selection AND no `Non supporté` category is ever member of the selection at any intermediate state.

**Validates: Requirements 3.2, 3.4, 3.5, 3.6, 3.8**

### Property 7: Backup-and-rollback safety is all-or-nothing

*For any* failure-injection point in the sequence (create snapshot → verify → on failure: rollback partial change → set status `error` → render error message), the active SQLite database file content (SHA-256 of bytes), the contents of `data/backups/` (set of file names with their sizes and mtimes), and the `import_jobs` row state (existence and column values) SHALL be byte-identical to their state at the moment the doctor activated "Confirmer l'import"; AND no `INSERT`, `UPDATE`, or `DELETE` SHALL execute on any application table (anything other than `import_jobs`/`import_logs`/`audit_log`) before the `BackupService.create` call returns successfully and stores the verified absolute path in `import_jobs.backup_path`.

**Validates: Requirements 5.1, 5.4, 5.6, 7.4**

### Property 8: Backup retention preserves migration backups

*For any* current contents of `data/backups/` and *for any* number of subsequent successful `BackupService.create` invocations, after `BackupService.prune` runs, `count(files matching pre_import_*.sqlite3) ≤ 20` AND `set(files matching pre_migration_*.sqlite3)` is unchanged from before the prune.

**Validates: Requirements 5.7**

### Property 9: Idempotent re-import inserts zero rows

*For any* MediSmart database state `D₀`, *for any* legacy SQL dump file `F`, and *for any* user-confirmed Import_Plan `P`, executing `ImportWorker(plan=P, dump=F).run()` against `D₀` to obtain state `D₁`, then executing `ImportWorker(plan=P, dump=F).run()` again against `D₁` to obtain state `D₂`, SHALL satisfy: the second run's per-category `inserted` counter is `0` for every Entity_Category in `P`, the second run's `old_record_links` insert count is `0`, AND `D₁` and `D₂` are equal up to `audit_log` rows, `import_jobs` rows, `import_logs` rows, and `last_seen_at` updates in `old_record_links` (i.e. the application-data tables are byte-identical).

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7**

### Property 10: Every caught exception emits exactly one error log row

*For any* successful import job with `job_id = J` and *for any* sequence of `N` exceptions raised during row processing (whether `sqlite3.IntegrityError` or any other exception class), the count of rows in `import_logs` matching `(job_id = J, action = 'error')` after the import finishes SHALL be exactly `N`, AND processing SHALL continue past every such exception (no exception SHALL be discarded silently and none SHALL halt the worker before the per-category 1001-error or global 5001-error thresholds).

**Validates: Requirements 6.7, 11.1, 11.2, 11.3**

### Property 11: Row mappers preserve legacy IDs and produce one target row

*For any* source row `r` from a supported source table `t` (one of `patient`, `consultation`, `rdvtable`, `appointments`, `motif`, `medicine`, `ordonnance`, `courrier`, `examenpatientstore`), the corresponding `RowMapper.map_row(r, ...)` SHALL produce exactly one `MappedInsert` (or `MappedUpdate` in conflict-resolution paths) on the principal target table for `t`, with the `legacy_*_id` column populated from `r`'s primary key value, AND any auxiliary inserts (e.g. `vital_signs`, `anthropometric_records`, `prescription_items`, `bilan_items`) emitted as `extra_inserts` SHALL be linked to the principal insert's identity via the documented foreign key.

**Validates: Requirements 10.1, 10.3, 10.6, 10.7, 10.11**

### Property 12: Conditional sub-row creation is biconditional

*For any* source `consultation` row `r`, the mapper output SHALL contain a `vital_signs` sub-row if and only if at least one of `r`'s vital-sign fields (systolic BP, diastolic BP, heart rate, temperature, respiratory rate, oxygen saturation) is non-null, AND SHALL contain an `anthropometric_records` sub-row if and only if at least one of weight, height, or BMI is non-null. *For any* source `examenpatientstore` row `r`, the mapper output's `bilans.visit_id` SHALL be the `id` of the matching `visits` row if and only if a `visits` row exists with the same `(patient_id, date)` pair as `r`; otherwise `bilans.visit_id` SHALL be `null`.

**Validates: Requirements 10.4, 10.5, 10.13, 10.14**

### Property 13: Antecedent append preserves both old and new content

*For any* existing target column value `existing` (string or null) and *for any* source antecedent text `new`, the mapper output for the column SHALL be `new` if `existing` is null or empty, OR `existing + "\n" + new` otherwise. *For any* source `medicine` row whose `(lower(brand_name), lower(dosage_strength))` matches an existing `medicines_db` row, the mapper output SHALL leave every column whose existing value is non-null and non-empty unchanged.

**Validates: Requirements 10.2, 10.9**

### Property 14: Configuration mapping is whitelist-restricted

*For any* source `configuration` row with key `k` and value `v`, the mapper output SHALL contain an `app_settings` upsert for `k` if and only if `k` is in the 8-element whitelist `{DOCTOR_NAME, DOCTOR_ADDRESS, DOCTOR_PHONE, DOCTOR_EMAIL, DOCTOR_SPECIALTY, DOCTOR_ORDER_NUMBER, CABINET_ADDRESS, CABINET_PHONE}` AND `v` is neither null nor the empty string; otherwise the mapper output SHALL leave any existing `app_settings` row for `k` unchanged.

**Validates: Requirements 10.15, 10.16**

### Property 15: Missing-parent linkage is biconditional

*For any* source row `r` referencing a legacy patient with `legacy_patient_id = L`, *for any* Import_Plan `P` where the Patients category is unchecked, and *for any* MediSmart database state `D`: if a row exists in `D.patients` with `legacy_patient_id = L`, the mapper SHALL link the dependent row to that `patients.id` and SHALL emit exactly one `import_logs` entry with `action='linked_to_existing_parent'`; otherwise the mapper SHALL skip `r` (no target-table writes) AND SHALL emit exactly one `import_logs` entry with `action='skipped_missing_parent'`.

**Validates: Requirements 10.17, 10.18**

### Property 16: Date parser is total and grammar-correct

*For any* input string `s`, `parse_legacy_date(s)` SHALL return:
- `None` if `s` matches MySQL zero-date format (`0000-00-00` or `0000-00-00 00:00:00`),
- the input `s` unchanged if `s` matches ISO date `YYYY-MM-DD` or ISO datetime `YYYY-MM-DD HH:MM:SS`,
- the ISO equivalent `YYYY-MM-DD` if `s` matches French `DD/MM/YYYY` with `DD ∈ [01..31]`, `MM ∈ [01..12]`, `YYYY ∈ [1900..2100]`,
- `None` together with exactly one emitted `import_logs` row whose `action='unparseable_date'` and whose `details` contains the offending raw value truncated to 100 characters, otherwise.

**Validates: Requirements 13.4, 13.5, 13.6, 13.7**

### Property 17: Diacritics and numeric values are preserved

*For any* source text value `t` containing characters from the diacritic set `{é, è, ê, à, â, ä, ç, ô, ö, î, ï, û, ü, œ, æ, É, È, Ê, À, Â, Ä, Ç, Ô, Ö, Î, Ï, Û, Ü, Œ, Æ}`, the SHA-256 hash of the UTF-8 encoding of the persisted target value SHALL equal the SHA-256 hash of the UTF-8 encoding of `t` after applying only the transformations explicitly permitted by Requirements 13.4–13.7 (zero-date → null, French → ISO date, comma → dot in numeric strings). *For any* source numeric medical value, the only character substitution applied SHALL be replacing exactly one comma decimal separator with one dot.

**Validates: Requirements 13.2, 13.3**

### Property 18: Authorization gates every endpoint uniformly

*For any* HTTP request to any endpoint in `{POST /scan, POST /detect-conflicts, POST /start, GET /status/<sid>, POST /cancel/<sid>, GET /report/<jid>, GET /errors/<jid>}` and *for any* authentication state, the response SHALL be:
- HTTP 401 if the request carries no valid credentials or an expired session, with no row inserted into `import_jobs` and no row inserted into `audit_log`,
- HTTP 403 with body containing `"Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer"` if the authenticated user's role is neither `doctor` nor `admin`, with no row inserted into `import_jobs` and no row inserted into `audit_log`,
- the documented success response otherwise.

**Validates: Requirements 12.1, 12.2**

### Property 19: Audit log brackets every import exactly once

*For any* import job that reaches at least status `started`, `audit_log` SHALL contain exactly one row with `action='legacy_sql_import_started'` and `entity_id=<job_id>` whose `created_at` precedes any `import_logs` row for that `job_id`. *For any* import job that reaches a terminal status in `{done, error, rolled_back, rollback_failed}`, `audit_log` SHALL contain exactly one row with `action='legacy_sql_import_finished'`, `entity_id=<job_id>`, and a `detail` field encoding the final status and per-category counters.

**Validates: Requirements 12.3, 12.4**

---

## Error Handling

### Counter Hierarchy (Req 11)

Two independent counters are tracked in `ProgressState`:

| Counter | Scope | Threshold | Action when reached |
|---|---|---|---|
| `per_category_errors[c]` | reset at each new category | `1001` | Stop processing rows for `c` within 1 s, mark category as `error_threshold_exceeded`, continue to next category in the user-confirmed order |
| `global_errors` | sum across all categories, monotonic | `5001` | Trigger rollback within 1 s, status `rolled_back`, display "Trop d'erreurs détectées — import annulé" |

Each counter increments **exactly once per caught exception**, in the same atomic block that writes the `import_logs` row (Property 10).

### Audit-Write Failure (Req 12.5)

The audit-log write at start (`audit_start`) and at finish (`audit_finish`) is the only operation whose failure is fatal:

```python
try:
    conn.execute("INSERT INTO audit_log ...")
    conn.commit()
except Exception as exc:
    # Req 12.5: status='error', no further data writes for this job, HTTP error response
    conn.execute("UPDATE import_jobs SET status='error', errors=? WHERE id=?",
                 (json.dumps({"audit_failure": str(exc)[:2000]}), job_id))
    conn.commit()
    raise HTTPException(500, detail="Échec de l'écriture du journal d'audit — import annulé")
```

If `audit_start` succeeds but `audit_finish` fails, the worker still attempts the finish-row write up to 3 times (200 ms apart, mirroring `import_logs` retry of Req 11.7), then sets status to `error`.

### `import_logs` Write Failure (Req 11.7)

```python
def _write_log(conn, job_id, entity, action, details, row_index, source_table):
    for attempt in range(3):
        try:
            conn.execute("""INSERT INTO import_logs
                (job_id, entity, action, details, row_index, source_table, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (job_id, entity, action, json.dumps(details)[:2000], row_index, source_table, now_iso()))
            return
        except sqlite3.Error:
            time.sleep(0.2)
    # All 3 retries failed → cancel + rollback (Req 11.7)
    self.cancel_event.set()
    self._rollback("log_write_failed", "import_logs unavailable")
    self._set_status("failed")
```

### Failure Classification Table

| Failure | Status | Triggers rollback? | Wizard message |
|---|---|---|---|
| Backup creation/verification fail | `error` | No (no writes happened) | "Sauvegarde impossible — import annulé" |
| Audit-write fail (start) | `error` | No | "Échec de l'écriture du journal d'audit" |
| Per-category errors == 1001 | (category marked, job continues) | No | shown in summary as `error_threshold_exceeded` |
| Global errors == 5001 | `cancelled` → `rolled_back` | Yes | "Trop d'erreurs détectées — import annulé" |
| `import_logs` write fail × 3 | `failed` → `rolled_back` | Yes | "Journal d'import indisponible — import annulé" |
| Worker thread crash | `failed` → `rolled_back` | Yes | "Erreur inattendue — base de données restaurée" |
| User clicks Annuler | `cancelled` → `rolled_back` | Yes | "Import annulé — base de données restaurée" |
| Rollback itself fails | `rollback_failed` | (terminal) | "Restauration impossible — contactez le support" + backup path |

---

## Security

### Authentication & Authorization (Req 12.1, 12.2)

All `/api/import/legacy-sql/*` endpoints depend on `require_doctor_or_admin`, which:

1. Reads the existing session/JWT token via the same mechanism as the rest of the app (`backend/auth_service.py`).
2. Returns `401` (within 500 ms) if no valid credentials.
3. Returns `403` with the exact French message if role ∉ `{doctor, admin}`.
4. On the rare 401/403, **no row** is written to `import_jobs` or `audit_log` (Property 18).

### Path-Traversal Protection (Req 1.5)

The dump file is stored at `data/imports/<session_id>.sql`. The `session_id` is generated server-side using `secrets.token_hex(16)` (32 hex chars, no dot, no slash). The route validates that:

```python
def _safe_session_path(session_id: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", session_id):
        raise HTTPException(400, "session_id invalide")
    base = (Path("data") / "imports").resolve()
    target = (base / f"{session_id}.sql").resolve()
    if base not in target.parents and base != target.parent:
        raise HTTPException(400, "Chemin invalide")     # path-traversal guard
    return target
```

This prevents `..` traversal, absolute paths, and Windows alternate-stream syntax (`session_id` is restricted to hex).

### File Size Validation (Req 1.3, 1.4, 2.1)

Two checkpoints:

1. **Frontend** (`useFileValidator.js`) — pre-upload sanity check. Rejects `< 1 byte` or `> 524_288_000 bytes` with the documented French messages.
2. **Backend** (`/scan` route) — authoritative. Reads `Content-Length` header, refuses if outside `[1, 524_288_000]`. Then streams `request.stream()` to disk, accumulating bytes; aborts if total exceeds the bound. Then opens the persisted file for parsing; the parser itself rejects sizes outside `[1, 2_147_483_648]` (Req 2.1) — the larger inner bound is intentional for files transferred outside the wizard (CLI replay use cases).

### Integrity After Rollback (Req 7.1)

After `BackupService.restore`, the worker runs:

```python
result = conn.execute("PRAGMA integrity_check").fetchone()[0]
if result != "ok":
    self._set_status("rollback_failed")
    raise IntegrityError(f"Restauration corrompue: {result}")
```

The `PRAGMA integrity_check` runs on a fresh connection opened **after** the file replacement and **before** any new application connection is used.

### Secret Avoidance

Dump files often contain PII (patient names, phone numbers, addresses). The error logs and audit logs **never** echo full row content — they record only `legacy_id`, source table, exception class, and a 500-character truncated message (Req 6.7, 11.1).

---

## Observability

### `audit_log` rows (Req 12.3, 12.4)

```sql
-- start
INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at)
VALUES (
  <user_id>,
  'legacy_sql_import_started',
  'import_jobs',
  <job_id>,
  '{"dump":"GestionMedicaleDBbackup_02-05-2026.sql","categories":["Patients","Consultations"]}',
  '2026-01-15T10:23:00'
);

-- finish
INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at)
VALUES (
  <user_id>,
  'legacy_sql_import_finished',
  'import_jobs',
  <job_id>,
  '{"status":"done","counters":{"Patients":{"imported":847,"skipped":12,"failed":0}, ...}}',
  '2026-01-15T10:25:31'
);
```

### French progress messages (Req 13.1)

Phases reported in `ProgressState.phase`:

| Phase code | Message FR |
|---|---|
| `backing_up` | « Sauvegarde en cours… » |
| `running` | « Import de la catégorie {nom}… » |
| `rolling_back` | « Restauration de la base de données… » |
| `done` | « Import terminé. » |
| `error` | « Erreur — import annulé. » |
| `rolled_back` | « Import annulé — base de données restaurée. » |
| `rollback_failed` | « Restauration impossible — contactez le support. » |

The translation table lives in `src/legacy_sql_import/strings.fr.js` and a backend-side equivalent in `backend/legacy_sql_import/strings.py`. The FR table is the single source of truth — no locale negotiation, no English fallback.

### Diagnostic logs

Each `ImportWorker` writes per-category counter snapshots to `import_logs` with `action='progress_snapshot'` every 5 s, capped at 1 row per 5 s per category. This gives forensic visibility without flooding the log table.

---

## Testing Strategy

### Dual Approach

- **Unit + example tests** : verify specific scenarios, edge cases, and fixed behaviors (UI rendering, error messages, threshold values, tooltips).
- **Property-based tests** : verify the universal properties enumerated above using **Hypothesis** (already available — listed in `backend/requirements.txt` as a test dep, or to be added).
- **Integration tests** : exercise the real worker against an in-memory SQLite DB with a tiny synthetic dump fixture covering every Entity_Category.

Unit tests focus on examples and edge cases; PBT focuses on universal coverage. Both are required.

### PBT Configuration

- **Minimum 100 iterations per property test** (`@settings(max_examples=100)`).
- Each property test is tagged with a comment referencing its design property.
- Tag format: **`Feature: sql-import-selective-wizard, Property <number>: <property text>`**

### PBT 1 — Parser round-trip (Property 1, Requirements 2.10)

File: `backend/tests/legacy_sql_import/test_parser_pbt.py`

```python
# Feature: sql-import-selective-wizard, Property 1: Parser MySQL round-trip preservation
import string
from hypothesis import given, settings, strategies as st
from backend.legacy_sql_import.parser import LegacyMysqlParser

# Strategy: arbitrary cell value drawn from null, integers, decimals, and quoted strings
# containing every escape sequence MySQL recognizes.
mysql_escape_chars = st.sampled_from(["\\\\", "\\'", '\\"', "\\n", "\\r",
                                       "\\t", "\\0", "\\Z", "\\b", "''"])
plain_chars        = st.text(alphabet=st.characters(blacklist_categories=("Cs",),
                                                     blacklist_characters="'\\\0\n\r\t"),
                              min_size=0, max_size=20)
quoted_string      = st.lists(st.one_of(plain_chars, mysql_escape_chars),
                              min_size=0, max_size=8).map(lambda parts: "'" + "".join(parts) + "'")
unquoted_null      = st.just("NULL")
quoted_null        = st.just("'NULL'")
integer_lit        = st.integers(min_value=-2**31, max_value=2**31 - 1).map(str)
decimal_lit        = st.decimals(min_value=-1e9, max_value=1e9, allow_nan=False, allow_infinity=False, places=2).map(str)

cell = st.one_of(unquoted_null, quoted_null, integer_lit, decimal_lit, quoted_string)
row  = st.lists(cell, min_size=1, max_size=12)
rows = st.lists(row, min_size=1, max_size=20)

@given(table=st.text(alphabet=string.ascii_lowercase, min_size=1, max_size=10), data=rows)
@settings(max_examples=200, deadline=None)
def test_parser_round_trip_preserves_values_and_types(table, data):
    # Normalize: ensure all rows have the same column count
    n_cols = len(data[0])
    rows_norm = [r + ["NULL"] * (n_cols - len(r)) if len(r) < n_cols else r[:n_cols] for r in data]
    block = f"INSERT INTO `{table}` VALUES " + ",".join(f"({','.join(r)})" for r in rows_norm) + ";"

    parser = LegacyMysqlParser.from_string(block)
    parsed_1 = list(parser.iter_insert_rows(table))

    re_serialized = LegacyMysqlParser.serialize_insert_block(
        table, columns=[f"c{i}" for i in range(n_cols)],
        rows=[p.values for p in parsed_1],
    )
    parser2 = LegacyMysqlParser.from_string(re_serialized)
    parsed_2 = list(parser2.iter_insert_rows(table))

    assert len(parsed_1) == len(parsed_2)
    for r1, r2 in zip(parsed_1, parsed_2):
        assert len(r1.values) == len(r2.values)
        for v1, v2 in zip(r1.values, r2.values):
            assert type(v1) is type(v2)
            assert v1 == v2
```

### PBT 2 — Idempotent re-import (Property 9, Requirements 9.6)

File: `backend/tests/legacy_sql_import/test_idempotence_pbt.py`

Strategy: Hypothesis stateful machine generates a synthetic in-memory dump fixture covering every Entity_Category, runs `ImportWorker.run()` twice against the same in-memory SQLite DB, and asserts the second run's per-category `inserted` is `0`.

```python
# Feature: sql-import-selective-wizard, Property 9: Idempotent re-import inserts zero rows
import sqlite3
from hypothesis import given, settings, strategies as st
from backend.legacy_sql_import.worker import ImportWorker
from backend.legacy_sql_import.parser import LegacyMysqlParser

# Strategies build a tiny synthetic dump as bytes
@st.composite
def synthetic_dump(draw):
    n_patients     = draw(st.integers(min_value=1, max_value=20))
    n_consultations= draw(st.integers(min_value=0, max_value=30))
    n_ordonnances  = draw(st.integers(min_value=0, max_value=15))
    n_courriers    = draw(st.integers(min_value=0, max_value=10))
    return build_dump_bytes(n_patients, n_consultations, n_ordonnances, n_courriers)

@given(dump=synthetic_dump())
@settings(max_examples=100, deadline=None, max_size=400_000)
def test_re_import_inserts_zero_rows(dump):
    db = sqlite3.connect(":memory:")
    install_schema(db)
    plan = full_plan_all_categories()

    # First run
    r1 = run_worker(db, dump, plan)
    assert r1["status"] in ("done",)

    # Second run — same dump, same plan
    r2 = run_worker(db, dump, plan)
    assert r2["status"] == "done"
    for cat, counters in r2["per_category"].items():
        assert counters["inserted"] == 0, f"Re-import inserted rows for {cat}: {counters}"
    # Also: total old_record_links.imported_at unchanged for existing keys
    assert r2["old_record_links_inserted"] == 0
```

### Other Property Tests (overview)

| File | Properties tested |
|---|---|
| `test_encoding_pbt.py` | Property 2 (decode_with_fallback) |
| `test_categories_pbt.py` | Property 3 (classify total) |
| `test_scan_aggregates_pbt.py` | Property 4 (sum invariant) |
| `test_conflict_detector_pbt.py` | Property 5 (read-only + rules) |
| `test_selection_reducer_pbt.py` | Property 6 (involutive toggle) |
| `test_backup_safety_pbt.py` | Property 7 (no-write-before-backup) + Property 8 (retention) |
| `test_error_logging_pbt.py` | Property 10 (1:1 exceptions ↔ logs) |
| `test_row_mappers_pbt.py` | Properties 11, 12, 13, 14, 15 |
| `test_dates_pbt.py` | Property 16 (date parser total) |
| `test_diacritics_pbt.py` | Property 17 (SHA-256 preservation) |
| `test_auth_pbt.py` | Property 18 (401/403 across endpoints) |
| `test_audit_pbt.py` | Property 19 (start/finish bracketing) |

### Unit Tests (examples-only, NOT property-based)

- **Date parser corner cases** (`test_dates.py`) — `'29/02/2024'` (leap year), `'31/04/2025'` (invalid), `'0000-00-00 00:00:00'`, ISO datetime.
- **Encoding fallback** (`test_encoding.py`) — UTF-8 valid, Latin-1 fallback, mixed bytes triggering U+FFFD.
- **Backup verify** (`test_backup_service.py`) — valid SQLite, 0-byte file, corrupted SQLite (integrity_check fail).
- **UI rendering** (`UploadStep.test.jsx`, etc.) — extension filter, file-size error, French strings, disabled states.
- **Reducer transitions** (`reducer.test.js`) — each step transition, invalid transitions are no-ops.

### Integration Test — Tiny Synthetic Dump

`backend/tests/legacy_sql_import/fixtures/tiny_dump.sql` contains ~50 rows covering:
- 10 `patient` (with diacritics, mixed dates)
- 15 `consultation` (some with vital signs, some without; some with anthropométrie)
- 5 `rdvtable` + 3 `appointments`
- 3 `motif`
- 8 `medicine` (3 overlapping with existing `medicines_db` seed)
- 4 `ordonnance` + 12 `ordonnancemedicine`
- 2 `courrier`
- 6 `examenpatientstore`
- 1 `configuration` (with the 8 whitelisted keys)
- 5 `ophtalmologie` (Non supporté — must be ignored)

The integration test:
1. Initialises a fresh in-memory DB with `schema.sql` + `legacy_sql_import/migrations.sql`.
2. Runs the full wizard through `ScanService` → `ConflictDetector` → `BackupService` → `ImportWorker` programmatically.
3. Asserts row counts in every target table.
4. Re-runs the same import; asserts every per-category `inserted` counter is 0 (Property 9 cross-check).
5. Modifies a few source rows; re-runs; asserts only the modified rows are updated.

---

## Migration / Backwards Compatibility

### `backend/import_legacy_mysql_dump.py` — reduced to a shim

Replaces the inline `parse_values`, `iter_insert_statements`, `import_patients`, `import_consultations` with calls to the new package; preserves `main()` and exit-code semantics so that any external script invoking `python -m backend.import_legacy_mysql_dump` keeps working.

```python
# backend/import_legacy_mysql_dump.py — after this feature
"""DEPRECATED — kept as a thin shim.

Use the GUI wizard (Settings → Import → "Importer un dump SQL GestionMedicale")
or import backend.legacy_sql_import directly.
"""
from __future__ import annotations
import sys
from pathlib import Path

ROOT      = Path(__file__).resolve().parent.parent
DUMP_PATH = ROOT / "GestionMedicaleDBbackup_02-05-2026.sql"


def main() -> int:
    from backend.legacy_sql_import import run_cli_legacy_import
    if not DUMP_PATH.exists():
        print(f"Missing dump file: {DUMP_PATH}", file=sys.stderr)
        return 1
    return run_cli_legacy_import(DUMP_PATH, categories=["Patients", "Consultations"])


if __name__ == "__main__":
    raise SystemExit(main())
```

### `_run_gestion_medicale_full_import` — deprecated alias

The function in `backend/main.py` is kept for backwards compatibility but emits a deprecation warning and **opens the new wizard** rather than running the opaque legacy code path. The wrapper currently used by the `/api/legacy/gestion-medicale/start` endpoint is updated to:

```python
def _run_gestion_medicale_full_import() -> dict[str, Any]:
    """DEPRECATED. Calls the new selective importer with the full default plan."""
    import warnings
    warnings.warn(
        "_run_gestion_medicale_full_import is deprecated. "
        "Use POST /api/import/legacy-sql/start.",
        DeprecationWarning, stacklevel=2,
    )
    from backend.legacy_sql_import import run_default_plan_import
    return run_default_plan_import(DUMP_PATH)
```

The frontend "Importer le dump par défaut" button (if any) is updated to open `<LegacySqlImportWizardModal />` directly with the full default plan pre-selected.

### Schema changes are idempotent

All `ALTER TABLE ... ADD COLUMN` statements are wrapped in the existing `try / except` pattern used in `backend/main.py` (around line 1840) so that re-running the schema migration on an already-migrated DB is a no-op.

---

## Open Questions and Risks

### 1. Streaming for very large dumps

The 500 MB upper bound (Req 1.5) is comfortable for a streaming parser, but PBT 1 (Property 1) generates blocks up to 1 MB only. Decision: this is correct — Property 1 is about parser **logic correctness**, not throughput. Performance under load is covered by the integration test on `tiny_dump.sql` and a manual benchmark on the real `GestionMedicaleDBbackup_02-05-2026.sql` (~57 MB). If real dumps approach 500 MB, we may need to add a chunked-COPY mode that bypasses Python entirely; that is **out of scope** for this feature.

### 2. SQLite WAL during `Connection.backup()`

`sqlite3.Connection.backup()` is documented as safe under WAL mode, including across concurrent writers, provided the source connection holds at least a read transaction. We open the source with `isolation_level=None` and call `BEGIN IMMEDIATE` to acquire the read snapshot before invoking `.backup()`. The lock-acquisition timeout is 10 s (Req 5.1). If another long-running write is in progress, we surface the timeout as a `lock_acquisition_timeout` failure cause in `import_jobs.errors` so the user sees a clear French message.

### 3. Windows file locking on `data/imports/`

On Windows, a file open elsewhere (e.g. by the antivirus, by Tauri's WebView, or by the user's text editor) can prevent deletion. Req 1.7 documents the 3-attempt retry at 60-second intervals. Open question: if all 3 retries fail, should we surface a persistent toast that survives navigation? Decision: yes — we add a `cleanup_failures` table-less in-memory queue plus an `app_settings` row keyed `legacy_sql_import_cleanup_failures` listing the affected paths so the doctor sees them on next app launch.

### 4. Concurrent Tauri WebView + dev server

In development the FastAPI backend can be running both via `uvicorn` and via the Tauri sidecar. The OS-level lock file `data/imports/.import.lock` (with platform-specific `flock`/`msvcrt.locking`) prevents two processes from running an import simultaneously. The 2nd process receives HTTP 409 `Conflict` with body `{"detail": "Un import est déjà en cours dans une autre instance de l'application"}`.

### 5. FTS rebuild cost

Rebuilding `patients_fts` and `medicines_fts` after import is cheap for typical clinics (≤ 10k patients), but on a 50k-patient migration it can take 10-30 s. The progress state stays at phase `running` during the rebuild and the wizard shows "Reconstruction de l'index de recherche…" so the doctor doesn't think the app froze.

### 6. Source `users` table mapping

Requirement 10 does not mandate a target mapping for `users` (it's classified `Partiellement supporté` in `EntityCategoryMapper`). Open question: should we import them into MediSmart `users` as additional doctor accounts, or skip entirely? Decision (subject to user review): **skip in this iteration** — surface as `Partiellement supporté` with tooltip "Les comptes utilisateurs sont gérés via l'écran d'administration ; importez-les manuellement". A follow-up feature can address users-table import once the auth model is finalised.

### 7. `Autre` bucket handling

Source tables not in `ENTITY_CATEGORIES` are aggregated under `Autre` with status `Non supporté`. They appear in the scan report (so the doctor sees the legacy software writes them) but cannot be checked. Open question: should we offer a debug-mode "Exporter les tables non supportées en CSV" button? Decision: **defer** — not in scope for this feature.

