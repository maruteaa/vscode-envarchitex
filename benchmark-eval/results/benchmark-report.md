# EnvArchitex Parsing & Cache Performance Benchmark Report

## System Environment

- **CPU**: Intel(R) Core(TM) i5-10300H CPU @ 2.50GHz (8 logical cores)
- **RAM**: 15.84 GB
- **OS**: win32 10.0.26200 (x64)
- **Node.js**: v24.13.1 (`--expose-gc`=true)
- **web-tree-sitter**: ^0.26.8
- **Timestamp (UTC)**: 2026-12-02T08:51:00.146Z

> [!NOTE]
> The 100,000-line fixture (`ts-100000.ts`, 3,966,144 bytes) exceeds default `envarchitex.maxFileBytes` (1,048,576 bytes = 1 MiB) and therefore invokes `EnvReferenceScanner.scanText()` directly to stress-test Tree-sitter $O(n)$ scaling.

## NFR-02 Threshold Verification

- **1,000-line Warm Full Parse (< 200 ms)**: Mean = **20.49 ms**, Max = **27.02 ms** -> **PASS**
- **10,000-line Cached Scan Hit (< 50 ms)**: Mean = **0.0034 ms**, Max = **0.0054 ms** -> **PASS**

## Tabel 4.9: Parsing Latency Summary (Cold, Warm Full Parse, Cached Scan Hit)

| Mode & Ukuran Berkas | Bytes | Mean (ms) | Median (ms) | p95 (ms) | Std Dev (ms) | Min (ms) | Max (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cold Parse (Init + Grammar + Parse) — 10 baris | 479 | 118.09 | 123.04 | 184.58 | 33.54 | 78.31 | 184.58 |
| Cold Parse (Init + Grammar + Parse) — 100 baris | 3,811 | 120.69 | 119.31 | 157.42 | 20.37 | 96.06 | 157.42 |
| Cold Parse (Init + Grammar + Parse) — 1,000 baris | 37,794 | 155.09 | 156.69 | 175.69 | 11.74 | 137.66 | 175.69 |
| Cold Parse (Init + Grammar + Parse) — 10,000 baris | 386,181 | 400.87 | 361.59 | 674.82 | 105.12 | 334.36 | 674.82 |
| Cold Parse (Init + Grammar + Parse) — 100,000 baris | 3,966,144 | 2321.80 | 2338.95 | 2432.35 | 106.21 | 2134.18 | 2432.35 |
| Warm Full Parse (Stateless) — 10 baris | 479 | 1.195 | 1.085 | 2.403 | 0.528 | 0.655 | 2.403 |
| Warm Full Parse (Stateless) — 100 baris | 3,811 | 3.026 | 2.929 | 4.770 | 0.884 | 1.861 | 4.770 |
| Warm Full Parse (Stateless) — 1,000 baris | 37,794 | 20.494 | 19.672 | 27.019 | 2.695 | 17.116 | 27.019 |
| Warm Full Parse (Stateless) — 10,000 baris | 386,181 | 197.965 | 194.633 | 230.881 | 15.156 | 177.557 | 230.881 |
| Warm Full Parse (Stateless) — 100,000 baris | 3,966,144 | 2123.526 | 2064.444 | 3046.107 | 458.501 | 1640.922 | 3046.107 |
| Cached Scan Hit (LRU Cache) — 1,000 baris | 37,794 | 0.0074 | 0.0045 | 0.0362 | 0.0104 | 0.0019 | 0.0362 |
| Cached Scan Hit (LRU Cache) — 10,000 baris | 386,181 | 0.0034 | 0.0032 | 0.0054 | 0.0007 | 0.0029 | 0.0054 |

## Cross-Grammar Warm Full Parse Consistency (1,000 Lines)

| Language | Fixture | Refs Detected | Mean (ms) | Median (ms) | Std Dev (ms) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| typescript | ts-1000.ts | 288 | 20.494 | 19.672 | 2.695 |
| python | py-1000.py | 287 | 46.657 | 34.166 | 33.496 |
| rust | rs-1000.rs | 375 | 32.248 | 32.322 | 2.835 |

## Memory Footprint Check (`tree.delete()` Leak Guard)

| Fixture | Heap Before (MB) | Heap After (MB) | Heap Delta (MB) | RSS After (MB) |
| :--- | ---: | ---: | ---: | ---: |
| ts-10.ts | 5.45 | 5.47 | 0.02 | 63.82 |
| ts-100.ts | 5.55 | 5.52 | -0.03 | 56.11 |
| ts-1000.ts | 5.75 | 5.68 | -0.07 | 59.27 |
| ts-10000.ts | 6.85 | 6.70 | -0.14 | 105.51 |
| ts-100000.ts | 16.53 | 15.41 | -1.12 | 470.46 |
| py-1000.py | 15.58 | 4.96 | -10.62 | 463.81 |
| rs-1000.rs | 5.20 | 5.06 | -0.14 | 465.05 |
