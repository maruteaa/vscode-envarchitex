# EnvArchitex Evaluation Suite — Empirical Summary

All evaluation code, ground-truth datasets, benchmark generators, charts, and empirical reports are organized inside `benchmark-eval/`.

## 1. Ground-Truth Dataset (`Lampiran B`)

- **Rubric**: `dataset/RUBRIC.md` (authored before running any scanner)
- **Manifest**: `dataset/manifest.json` (`"origin": "curated-synthetic-representative"` due to offline sandbox environment; modeled after 10 OSS domains + 8 polyglot ecosystems)
- **Dataset Size vs. Thesis Draft Estimates (142 / 89)**:
  - **Core Corpus (20 files: 10 JS/TS/JSX/TSX + 10 Python)**: **143** occurrences across **121** unique variables (`string`: 48, `number`: 39, `boolean`: 34). *(Note: thesis manuscript draft `[TBD]` placeholders of 142 occurrences / 89 unique variables should be updated to **143 occurrences / 121 unique variables** for Core, or **188 occurrences / 163 unique variables** across all 28 files.)*
  - **Polyglot Corpus (8 files: Rust, PHP, Go, Ruby, Java, C#, C, C++)**: **45** occurrences across **42** unique variables.
  - **Full Corpus (28 files, all 13 VS Code language IDs)**: **188** occurrences across **163** unique variables (`string`: 66, `number`: 55, `boolean`: 42) + **53** negative traps (22 comments, 23 string literals, 5 regex literals, 2 docstrings, 1 non-env call).

## 2. Accuracy Evaluation (`Tabel 4.7` & `Tabel 4.8`)

Source reports:
- `results/accuracy-report.md`
- `results/accuracy-results.json`
- `results/error-analysis.json`

### Detection Accuracy (`Tabel 4.7`)

- **Core Languages (143 occurrences)**:
  - **EnvArchitex AST**: TP = 143, FP = 0, FN = 0 → **Precision = 100.00%**, **Recall = 100.00%**, **Micro F1 = 100.00%** (Macro F1 = 100.00%).
  - **Regex Baseline**: TP = 131, FP = 29, FN = 12 → **Precision = 81.88%**, **Recall = 91.61%**, **Micro F1 = 86.47%** (Macro F1 = 86.60%).
- **All 13 Language IDs (28 files, 188 occurrences)**:
  - **EnvArchitex AST**: TP = 188, FP = 0, FN = 0 → **Precision = 100.00%**, **Recall = 100.00%**, **Micro F1 = 100.00%** (Macro F1 = 100.00%).
  - **Regex Baseline**: TP = 172, FP = 39, FN = 16 → **Precision = 81.52%**, **Recall = 91.49%**, **Micro F1 = 86.22%** (Macro F1 = 86.04%).
- **Negative Trap Rejection Rate (53 traps)**:
  - **AST**: **53 / 53 rejected (100.00%)** (0 trap false positives).
  - **Regex**: **14 / 53 rejected (26.42%)** (39 false positives: 21 comments, 16 string literals, 2 Python docstrings).
  - **Regex False Negatives (16)**: JS/TS object destructuring (`DATABASE_URL`, `DB_POOL_MIN`, `DB_POOL_MAX`, `DB_SSL_REJECT_UNAUTHORIZED`, `QUEUE_BROKER_URL`, `WORKER_CONCURRENCY`, `WORKER_RETRY_LIMIT`, `ENABLE_DEAD_LETTER_QUEUE`, `MIGRATOR_DB_URL`, `MIGRATOR_BATCH_SIZE`, `MIGRATOR_DRY_RUN`), Python triple-quoted key (`os.getenv("""DJANGO_DB_ENGINE""")`), Rust raw string (`var(r#"RUST_LOG"#)`), Java `System.getenv().get("CLOUD_REGION")` (2 occurrences), and C# verbatim string (`@"HTTP_TIMEOUT_SEC"`).

### Type Inference Confusion Matrix (`Tabel 4.8`)

- **Core Unique Variables (121 matched unique variables)**:
  - Overall Accuracy: **118 / 121 (97.52%)**
  - `string` (48): 48 predicted `string`, 0 `number`, 0 `boolean` (P = 94.12%, R = 100.00%, F1 = 96.97%)
  - `number` (39): 2 predicted `string`, 37 `number`, 0 `boolean` (P = 100.00%, R = 94.87%, F1 = 97.37%)
  - `boolean` (34): 1 predicted `string`, 0 `number`, 33 `boolean` (P = 100.00%, R = 97.06%, F1 = 98.51%)
- **All 28 Files Unique Variables (163 matched unique variables)**:
  - Overall Accuracy: **160 / 163 (98.16%)** (`string` 66/66, `number` 53/55, `boolean` 41/42).
- **BAB IV / BAB VI Error Analysis (`error-analysis.json`)**:
  - The 3 unique-variable misclassifications demonstrate the documented safe-fallback boundary of parent-node AST analysis (no inter-statement dataflow tracking):
    1. `JWKS_CACHE_MAX_AGE` (`js-ts/04-nextjs-auth-route.ts` L17): `const rawCacheAge = process.env.JWKS_CACHE_MAX_AGE; parseInt(rawCacheAge || '3600', 10)` → expected `number`, predicted `string`.
    2. `WAREHOUSE_UPLOAD_BATCH` (`python/08-pandas-warehouse-sync.py` L12): `raw_batch = os.getenv("WAREHOUSE_UPLOAD_BATCH"); int(raw_batch or "1000")` → expected `number`, predicted `string`.
    3. `ENABLE_SQL_TRACE` (`python/04-django-cache-email.py` L12): `trace_raw = os.getenv("ENABLE_SQL_TRACE", "0"); trace_raw.lower() in ("1", "true", "yes")` → expected `boolean`, predicted `string`.
  - Additionally, 3 occurrence-level differences (`PORT` in `01-express-server.js`, `DATABASE_URL` & `REDIS_URL` in `02-express-database.js`) occur because `EnvReferenceScanner.scanText()` aggregates types per key across an entire file (`boolean > number > string`), so `Boolean(process.env.KEY)` lifts all occurrences of that key in the file to `boolean`.

## 3. Performance Benchmarks (`Tabel 4.9` & `Gambar 4.10`)

Source reports & artifacts:
- `results/benchmark-results.json`
- `results/benchmark-report.md`
- `results/figure-4-10-parsing-performance.png` (300 DPI) & `results/figure-4-10-parsing-performance.svg`

Environment: Intel Core i5-10300H @ 2.50 GHz (8 logical cores), 15.84 GB RAM, Windows 11 (`win32 10.0.26200 x64`), Node `v24.13.1` (`--expose-gc`), `web-tree-sitter ^0.26.8`.

- **NFR-02 Verification**:
  - **1,000-line Warm Full Parse (< 200 ms)**: Mean = **20.494 ms** (Median = 19.672 ms, Max = 27.019 ms) → **PASS**
  - **10,000-line Cached Scan Hit (< 50 ms)**: Mean = **0.0034 ms** (Median = 0.0032 ms, Max = 0.0054 ms) → **PASS** (and 1,000-line Cached Hit Mean = **0.0074 ms**)
- **Scaling Summary**:
  - Cold Parse (10–100k LOC): 118.09 ms (10 LOC), 120.69 ms (100 LOC), 155.09 ms (1k LOC), 400.87 ms (10k LOC), 2,321.80 ms (100k LOC).
  - Warm Full Parse (10–100k LOC): 1.195 ms (10 LOC), 3.026 ms (100 LOC), 20.494 ms (1k LOC), 197.965 ms (10k LOC), 2,123.526 ms (100k LOC, exceeding 1 MiB `maxFileBytes` so `scanText` was invoked directly). Linear regression confirms $O(n)$ scaling ($R^2 = 0.99995$, ~21.25 ms / 1k LOC).
  - Cross-grammar 1,000-line Warm Full Parse: TypeScript = 20.494 ms, Rust = 32.248 ms, Python = 46.657 ms.
  - Heap delta across iterations remained bounded (`tree.delete()` prevents WASM/JS heap leaks).

## 4. End-to-End Black-Box Suite (`Tabel 4.6`)

Source reports:
- `blackbox/blackbox.test.ts`, `blackbox/blackboxHelpers.ts`, `blackbox/index.ts`, `blackbox/runBlackbox.ts`
- `results/blackbox-report.md` & `results/blackbox-results.json`

- **VS Code Extension Host Run**: **54 passing (45s)** (36 existing unit/regression tests in `../out/test/*.test.js` + **18 / 18** Black-Box scenarios `TC-01`–`TC-18` passing).
