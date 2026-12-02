# EnvArchitex Accuracy Evaluation Report

Generated: 2026-12-02T16:52:53.146Z

## Dataset Composition

- **Total Files**: 28 (20 core OSS-modeled JS/TS + Python, 8 polyglot)
- **Core Corpus**: 143 occurrences across 121 unique variables
- **Full Corpus (28 files)**: 188 occurrences across 163 unique variables
- **Negative Traps**: 53 (comments, docstrings, string literals, regex literals, non-env calls)

## Tabel 4.7 (Core Languages): AST Detection vs. Regex Baseline

| Bahasa | AST TP | AST FP | AST FN | AST Precision | AST Recall | AST F1 | Regex TP | Regex FP | Regex FN | Regex Precision | Regex Recall | Regex F1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JavaScript | 29 | 0 | 0 | 100.00% | 100.00% | 100.00% | 25 | 5 | 4 | 83.33% | 86.21% | 84.75% |
| TypeScript | 28 | 0 | 0 | 100.00% | 100.00% | 100.00% | 21 | 4 | 7 | 84.00% | 75.00% | 79.25% |
| JSX/TSX | 19 | 0 | 0 | 100.00% | 100.00% | 100.00% | 19 | 2 | 0 | 90.48% | 100.00% | 95.00% |
| Python | 67 | 0 | 0 | 100.00% | 100.00% | 100.00% | 66 | 18 | 1 | 78.57% | 98.51% | 87.42% |
| **Core Micro Avg** | 143 | 0 | 0 | 100.00% | 100.00% | 100.00% | 131 | 29 | 12 | 81.88% | 91.61% | 86.47% |
| **Core Macro Avg** | - | - | - | 100.00% | 100.00% | 100.00% | - | - | - | 84.10% | 89.93% | 86.60% |

## All 13 Language IDs Breakdown (Core + Polyglot)

| Language ID | AST TP | AST FP | AST FN | AST Precision | AST Recall | AST F1 | Regex TP | Regex FP | Regex FN | Regex Precision | Regex Recall | Regex F1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JavaScript | 29 | 0 | 0 | 100.00% | 100.00% | 100.00% | 25 | 5 | 4 | 83.33% | 86.21% | 84.75% |
| TSX (Next.js) | 7 | 0 | 0 | 100.00% | 100.00% | 100.00% | 7 | 1 | 0 | 87.50% | 100.00% | 93.33% |
| TypeScript | 28 | 0 | 0 | 100.00% | 100.00% | 100.00% | 21 | 4 | 7 | 84.00% | 75.00% | 79.25% |
| JSX (React) | 12 | 0 | 0 | 100.00% | 100.00% | 100.00% | 12 | 1 | 0 | 92.31% | 100.00% | 96.00% |
| Python | 67 | 0 | 0 | 100.00% | 100.00% | 100.00% | 66 | 18 | 1 | 78.57% | 98.51% | 87.42% |
| Rust | 5 | 0 | 0 | 100.00% | 100.00% | 100.00% | 4 | 1 | 1 | 80.00% | 80.00% | 80.00% |
| PHP | 9 | 0 | 0 | 100.00% | 100.00% | 100.00% | 9 | 2 | 0 | 81.82% | 100.00% | 90.00% |
| Go | 6 | 0 | 0 | 100.00% | 100.00% | 100.00% | 6 | 1 | 0 | 85.71% | 100.00% | 92.31% |
| Ruby | 6 | 0 | 0 | 100.00% | 100.00% | 100.00% | 6 | 2 | 0 | 75.00% | 100.00% | 85.71% |
| Java | 7 | 0 | 0 | 100.00% | 100.00% | 100.00% | 5 | 1 | 2 | 83.33% | 71.43% | 76.92% |
| C# | 4 | 0 | 0 | 100.00% | 100.00% | 100.00% | 3 | 1 | 1 | 75.00% | 75.00% | 75.00% |
| C | 4 | 0 | 0 | 100.00% | 100.00% | 100.00% | 4 | 1 | 0 | 80.00% | 100.00% | 88.89% |
| C++ | 4 | 0 | 0 | 100.00% | 100.00% | 100.00% | 4 | 1 | 0 | 80.00% | 100.00% | 88.89% |
| **All Micro Avg** | 188 | 0 | 0 | 100.00% | 100.00% | 100.00% | 172 | 39 | 16 | 81.52% | 91.49% | 86.22% |
| **All Macro Avg** | - | - | - | 100.00% | 100.00% | 100.00% | - | - | - | 82.04% | 91.24% | 86.04% |

## Negative Trap Rejection Rate

- **AST Trap Rejection**: 53/53 rejected (100.00%)
- **Regex Trap Rejection**: 14/53 rejected (26.42%; 39 false positives triggered on traps)

| Trap Type | Total Traps | AST FP Hits | Regex FP Hits |
| :--- | ---: | ---: | ---: |
| comment | 22 | 0 | 21 |
| string_literal | 23 | 0 | 16 |
| regex_literal | 5 | 0 | 0 |
| docstring | 2 | 0 | 2 |
| non_env_call | 1 | 0 | 0 |

## Tabel 4.8: 3x3 Type Inference Confusion Matrix (Core Unique Variables)

| Actual \ Predicted | string | number | boolean | Total (Actual) | Recall |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **string** | 48 | 0 | 0 | 48 | 100.00% |
| **number** | 2 | 37 | 0 | 39 | 94.87% |
| **boolean** | 1 | 0 | 33 | 34 | 97.06% |
| **Total Predicted** | 51 | 37 | 33 | **121** | **Acc: 97.52%** |

| Class | Precision | Recall | F1-Score | Support |
| :--- | ---: | ---: | ---: | ---: |
| string | 94.12% | 100.00% | 96.97% | 48 |
| number | 100.00% | 94.87% | 97.37% | 39 |
| boolean | 100.00% | 97.06% | 98.51% | 34 |

### All 28 Files Unique Variables Confusion Matrix

| Actual \ Predicted | string | number | boolean | Total (Actual) | Recall |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **string** | 66 | 0 | 0 | 66 | 100.00% |
| **number** | 2 | 53 | 0 | 55 | 96.36% |
| **boolean** | 1 | 0 | 41 | 42 | 97.62% |
| **Total Predicted** | 69 | 53 | 41 | **163** | **Acc: 98.16%** |

| Class | Precision | Recall | F1-Score | Support |
| :--- | ---: | ---: | ---: | ---: |
| string | 95.65% | 100.00% | 97.78% | 66 |
| number | 100.00% | 96.36% | 98.15% | 55 |
| boolean | 100.00% | 97.62% | 98.80% | 42 |
