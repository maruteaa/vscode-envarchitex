# Changelog

All notable changes to the **EnvArchitex** extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-30

### Added
- **AST-Based Environment Variable Detection:** Bundled 11 Tree-sitter WASM grammars supporting 13 VS Code language IDs (`javascript`, `javascriptreact`, `typescript`, `typescriptreact`, `python`, `rust`, `php`, `go`, `ruby`, `java`, `csharp`, `c`, `cpp`), including:
  - JavaScript/TypeScript property access, subscript notation, and object destructuring with aliases and default values (`const { PORT = 3000, HOST: host } = process.env`) with per-identifier diagnostic ranges.
  - Python `os.environ[...]`, `os.environ.get(...)`, and `os.getenv(...)` including triple-quoted strings and defaults.
  - Rust `std::env::var`, `env::var`, `var`, and `var_os` (standard and raw `r#"..."#` strings) with scoped path constraints.
  - PHP `getenv(...)`, Laravel `env(...)`, `$_ENV[...]`, and `$_SERVER[...]` (single and double quotes).
  - Go `os.Getenv` and `os.LookupEnv` (standard and raw backtick strings).
  - Ruby `ENV[...]` and `ENV.fetch(...)`.
  - Java `System.getenv(...)` and `System.getenv().get(...)`.
  - C# `Environment.GetEnvironmentVariable(...)` (standard and verbatim `@"..."` strings).
  - C/C++ `getenv(...)` and `std::getenv(...)`.
- **Context-First Type Inference:** Infers `string`, `number`, or `boolean` from surrounding AST conversions/casts, boolean-literal equality checks, JS/TS `||` / `??` fallback literals, and language defaults (including chained Rust `.unwrap().parse::<T>()` turbofish calls and qualified Java/C# methods), with cross-file aggregation precedence `boolean > number > string`.
- **Configurable Three-Way Synchronization:** Synchronizes missing keys across **Code → Target**, **Target → Source**, and **Source → Target** via configurable `envarchitex.syncMappings`, including monorepo relative paths and custom filenames.
- **Safety, Concurrency & Deferred Syncs:** Never copies secret values from `.env`; serializes concurrent file writes with `KeyedMutex`; defers writes when target files have unsaved changes (showing a status bar hint and automatically flushing pending keys once the target file is saved); and supports `always`, `summary`, and `off` notification modes.
- **Lossless `.env` Parser:** Preserves comments, blank lines, `export` prefixes, inline comment spacing, unquoted `#` values (hex colors, URL fragments), mixed CRLF/LF line endings, and multi-line quoted values (such as PEM/RSA private keys) without leaking continuation lines.
- **Diagnostics, Quick Fixes & Streaming Workspace Commands:** Real-time debounced `missing-from-example` and `missing-from-local` diagnostics, deduplicated single-key and batch Quick Fixes, versioned LRU + `mtime`/`size` scan caches, language-filtered workspace file discovery, and cancellable bounded-concurrency `Re-scan workspace` and `Sync all workspace files` commands.
- **Standalone Packaging:** Bundles `web-tree-sitter` CJS runtime and copies `web-tree-sitter.wasm` alongside all 11 language grammar WASMs into `dist/resources/` for self-contained `.vsix` builds.
