# EnvArchitex Evaluation & Benchmark Suite (`benchmark-eval/`)

Self-contained, reproducible empirical evaluation suite for **EnvArchitex** covering:

1. **Detection & Type Inference Accuracy (`accuracy/` + `dataset/`)** — AST vs. naive Regex baseline across 28 curated files covering all 13 VS Code language IDs / 11 Tree-sitter WASM grammars, plus a $3 \times 3$ Type Inference Confusion Matrix.
2. **Parsing & Cache Performance Benchmarks (`benchmarks/`)** — Cold parse, stateless Warm full parse (`10` to `100,000` LOC + cross-grammar Python/Rust 1k LOC), and 64-entry LRU Cached Scan Hit latencies, plus 300-DPI Figure 4.10 generation.
3. **End-to-End Black-Box Suite (`blackbox/`)** — Automated 18-scenario (`TC-01`–`TC-18`) VS Code Extension Host integration suite alongside the 36 core unit/regression tests.

## Folder Structure

```text
benchmark-eval/
├── README.md                  # This guide
├── package.json               # Evaluation scripts (reuses root ../node_modules)
├── tsconfig.json              # Strict TypeScript checking for evaluation scripts
├── eslint.config.mjs          # ESLint config for evaluation scripts
├── build-eval.mjs             # esbuild bundler (aliases vscode -> accuracy/shims/vscodeShim.ts)
├── dataset/                   # Ground-truth dataset (Lampiran B)
│   ├── RUBRIC.md              # Annotation rules authored prior to running scanners
│   ├── manifest.json          # Corpus metadata & exact reference/trap counts
│   ├── source/                # 20 core (js-ts, python) + 8 polyglot source files
│   └── annotations/           # Matching ground-truth JSON per source file
├── accuracy/                  # Track A: AST vs. Regex accuracy runner
│   ├── regexBaseline.ts       # Naive regex baseline across all 13 language IDs
│   ├── runAccuracy.ts         # Runs AST + Regex, outputs Tabel 4.7 & Tabel 4.8
│   └── shims/vscodeShim.ts    # Minimal vscode API shim for standalone Node runs
├── benchmarks/                # Track B: Synthetic performance benchmarks
│   ├── generateFixtures.ts    # Deterministic 10..100k LOC TS + 1k PY/RS generator
│   ├── coldWorker.ts          # Child-process isolated cold WASM init + parse timer
│   ├── runBench.ts            # Cold, Warm Full Parse, & Cached LRU Hit runner
│   ├── plotChart.ts           # Generates SVG & invokes renderPng.ps1 for 300-DPI PNG
│   └── renderPng.ps1          # Windows .NET System.Drawing 300-DPI chart renderer
├── blackbox/                  # Track C: VS Code Extension Host E2E tests
│   ├── runBlackbox.ts         # Launches VS Code Extension Development Host
│   ├── index.ts               # Mocha TDD runner (36 core tests + 18 TC-01..TC-18)
│   ├── blackboxHelpers.ts     # Polling helpers & deterministic workspace reset
│   └── blackbox.test.ts       # 18 end-to-end Black-Box test scenarios (Tabel 4.6)
└── results/                   # Recorded raw JSON outputs, Markdown reports & charts
    ├── SUMMARY.md
    ├── accuracy-report.md
    ├── accuracy-results.json
    ├── error-analysis.json
    ├── benchmark-report.md
    ├── benchmark-results.json
    ├── figure-4-10-parsing-performance.png
    ├── figure-4-10-parsing-performance.svg
    ├── blackbox-report.md
    └── blackbox-results.json
```

## Prerequisites

Install dependencies and compile the extension once from the **repository root**:

```bash
npm install
npm run compile
```

> `benchmark-eval/` automatically resolves dependencies (`web-tree-sitter`, `esbuild`, `typescript`, `eslint`, `mocha`, `@vscode/test-electron`) from the parent `../node_modules` directory — no separate `npm install` is needed.

## How to Replicate

Run all commands from inside `benchmark-eval/`:

```bash
cd benchmark-eval
```

### 1. Accuracy Evaluation (Track A — Tabel 4.7 & Tabel 4.8)

```bash
npm run eval:accuracy
```

Outputs `results/accuracy-results.json`, `results/error-analysis.json`, and `results/accuracy-report.md`.

### 2. Performance Benchmarks & Chart (Track B — Tabel 4.9 & Gambar 4.10)

```bash
npm run bench
```

Deterministically generates synthetic fixtures in `benchmarks/fixtures/` (git-ignored), runs Cold / Warm / Cached benchmarks with `--expose-gc`, and writes `results/benchmark-results.json`, `results/benchmark-report.md`, and `results/figure-4-10-parsing-performance.{svg,png}`.

> Note: PNG rasterization uses `benchmarks/renderPng.ps1` (Windows `.NET System.Drawing`). On macOS/Linux, the vector chart `results/figure-4-10-parsing-performance.svg` is generated directly by Node.js.

### 3. End-to-End Black-Box Suite (Track C — Tabel 4.6)

Compile the core unit tests in the repo root first if you want all 54 tests (`36` unit + `18` Black-Box) to execute together:

```bash
# Optional: compile core unit tests in repo root
(cd .. && npx tsc -p tsconfig.json)

npm test
```

You can override the VS Code binary used by `@vscode/test-electron` with `VSCODE_EXECUTABLE_PATH=/path/to/code`. Outputs `results/blackbox-results.json` and `results/blackbox-report.md`.

### 4. Type-Check & Lint Evaluation Code

```bash
npm run check-types
npm run lint
```

## Summary of Recorded Results

See [`results/SUMMARY.md`](./results/SUMMARY.md) for the full breakdown:

- **Detection Accuracy (Core 20 files / 143 occurrences)**: EnvArchitex AST **100.00% F1** vs. Regex Baseline **86.47% F1** (All 28 files / 188 occurrences: AST **100.00% F1** vs. Regex **86.22% F1**; Negative Trap Rejection: AST **53/53 = 100.00%** vs. Regex **14/53 = 26.42%**).
- **Type Inference**: Core unique variables **118/121 (97.52%)**, all 28 files unique variables **160/163 (98.16%)**.
- **Performance (NFR-02)**: 1k LOC Warm Full Parse mean **20.494 ms** (`< 200 ms` PASS); 10k LOC Cached Scan Hit mean **0.0034 ms** (`< 50 ms` PASS); linear scaling $R^2 = 0.99995$.
- **Black-Box Suite**: **54/54 passing** (36 unit/regression + 18/18 `TC-01`–`TC-18`).
