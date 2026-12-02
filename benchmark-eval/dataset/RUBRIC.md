# EnvArchitex Ground-Truth Annotation Rubric (`Lampiran B`)

This rubric defines the formal rules used to construct and annotate the EnvArchitex accuracy evaluation dataset (`dataset/`) **prior** to executing the AST scanner or Regex baseline.

## 1. Corpus Composition & Provenance

- **Core Corpus (`core-oss`, 20 files / 10 project domains)**:
  - `js-ts/` (10 files): Express (`javascript`), Next.js (`typescriptreact`, `typescript`), NestJS (`typescript`), React (`javascriptreact`), and Node.js CLI (`javascript`, `typescript`).
  - `python/` (10 files): Flask, Django, FastAPI, pandas ETL, and Python CLI (`python`).
- **Polyglot Corpus (`polyglot`, 8 files / 8 languages)**:
  - `polyglot/`: Rust (`rust`), PHP (`php`), Go (`go`), Ruby (`ruby`), Java (`java`), C# (`csharp`), C (`c`), and C++ (`cpp`).
- **Origin Transparency**: Because the evaluation environment is offline/sandboxed, all 28 source files are marked `"origin": "curated-synthetic-representative"` in `manifest.json` and each annotation file, modeled faithfully after idiomatic production configuration/bootstrap files in those 10 OSS ecosystems plus the 8 polyglot ecosystems.

## 2. Inclusion Rule (`references`)

Every statically named, direct runtime read of an environment variable receives one entry in `references` with `{ key, line, column, type, context }`:

- **Line & Column Coordinates**:
  - `line` is **1-based** (`1, 2, 3, ...`).
  - `column` is **0-based** character offset on that line where the reference expression begins (or where the destructured key identifier begins for JS/TS object destructuring).
- **Included Language Idioms**:
  - **JS / TS / JSX / TSX**: `process.env.KEY`, `process.env['KEY']`, `process.env["KEY"]`, `const { KEY, KEY2 = def, KEY3: alias } = process.env`.
  - **Python**: `os.environ['KEY']`, `os.environ.get('KEY')`, `os.environ.get('KEY', default)`, `os.getenv('KEY')`, `os.getenv('KEY', default)` (including single, double, and triple-quoted string literals).
  - **Rust**: `std::env::var("KEY")`, `env::var("KEY")`, `std::env::var_os("KEY")`, `env::var_os("KEY")`, imported `var("KEY")` / `var_os("KEY")`, and raw string literals `r#"KEY"#`.
  - **PHP**: `getenv('KEY')`, `getenv('KEY', true)`, `env('KEY')`, `env('KEY', default)`, `$_ENV['KEY']`, `$_SERVER['KEY']`.
  - **Go**: `os.Getenv("KEY")`, `os.LookupEnv("KEY")` (interpreted or raw string literals).
  - **Ruby**: `ENV['KEY']`, `ENV.fetch('KEY')`, `ENV.fetch('KEY', default)`.
  - **Java**: `System.getenv("KEY")`, `System.getenv().get("KEY")`.
  - **C#**: `Environment.GetEnvironmentVariable("KEY")` (normal or verbatim `@"KEY"` string literals).
  - **C / C++**: `getenv("KEY")`, `std::getenv("KEY")`.
- **Key Validity**: Keys must match `/^[A-Za-z_][A-Za-z0-9_]*$/`. Dynamic keys (e.g., `process.env[dynamicName]`) are excluded.

## 3. Exclusion / Negative Trap Rule (`negativeTraps`)

Occurrences of environment-variable syntax inside non-executable or non-env contexts are **not** valid environment variable reads and must NOT appear in `references`. They are logged under `negativeTraps` (`{ key, line, trapType, snippet }`) to measure trap rejection in AST vs. Regex:

- `comment`: Single-line comments (`//`, `#`) or block comments (`/* ... */`).
- `docstring`: Python triple-quoted module/function docstrings (`"""..."""`, `'''...'''`).
- `string_literal`: String or template literals mentioning env access patterns in error messages, docs, SQL, or log strings (e.g. `"Set process.env.FAKE_KEY before running"` or `` `os.getenv('FAKE')` ``).
- `regex_literal`: Regular expression literals (e.g. `/process\.env\.X/`).
- `non_env_call`: Calls to similarly named functions outside env modules (e.g. `config::var("NOT_ENV")` in Rust).

## 4. Type Labeling & Aggregation Rule (`string` | `number` | `boolean`)

Ground-truth types are labeled strictly by **developer semantic consumption intent** in the surrounding code:

1. **`number`**:
   - Explicit numeric conversions/parsers: JS/TS `parseInt`, `parseFloat`, `Number`, `Number.parseInt`, `Number.parseFloat`, unary `+`; Python `int(...)`, `float(...)`; Rust `.parse::<u16>()` / `.parse::<i32>()` / `.parse::<f64>()` / typed `let x: u16 = ...parse()`; PHP `intval(...)`, `floatval(...)`; Go `strconv.Atoi`, `strconv.ParseInt`, `strconv.ParseFloat`; Ruby `.to_i`, `.to_f`; Java `Integer.parseInt`, `Integer.valueOf`, `Long.parseLong`, `Double.parseDouble`, etc.; C# `int.Parse`, `int.TryParse`, `Convert.ToInt32`, `double.Parse`, etc.; C/C++ `atoi`, `atol`, `atof`, `strtol`, `strtod`, `std::stoi`, `std::stod`.
   - Numeric fallback/default values: JS/TS `|| 8080`, `?? 3000`, destructuring `= 5432`; Python `os.getenv('K', 5)`; PHP `env('K', 3600)`; or direct multi-statement numeric parsing of an assigned local variable (`const raw = process.env.X; const n = parseInt(raw, 10);`).
2. **`boolean`**:
   - Explicit boolean conversions/parsers: JS/TS `Boolean(...)`; Python `bool(...)`; Rust `.parse::<bool>()`; PHP `boolval(...)`; Go `strconv.ParseBool(...)`; Java `Boolean.parseBoolean(...)`, `Boolean.valueOf(...)`; C# `bool.Parse(...)`, `bool.TryParse(...)`, `Convert.ToBoolean(...)`.
   - Comparisons against boolean literals (`=== 'true'`, `!== 'false'`, `== 'TRUE'`, `"true".equalsIgnoreCase(...)`) or boolean defaults/fallbacks (`?? false`, `|| true`, `= false`, `os.getenv('K', 'True')`, `env('K', true)`).
   - Common boolean string-set idioms (e.g. `os.getenv('FLAG', '0').lower() in ('1', 'true', 'yes')`) are labeled `boolean` according to developer intent.
3. **`string`**:
   - Plain reads, string formatting/interpolation, URL/DSN/token usage, comparisons against non-boolean string literals (`=== 'production'`, `== 'staging'`), existence/truthiness checks (`if (!process.env.API_KEY)`), ternary branch conditions (`process.env.FAST_MODE ? 100 : 5000`), and PHP `getenv('API_KEY', true)` (where `true` is the `$local_only` flag, not a default value).

### Unique Variable Type Aggregation

When the same variable key appears multiple times within a file or across the corpus, its unique ground-truth type is aggregated with strict precedence:

$$\text{boolean} > \text{number} > \text{string}$$
