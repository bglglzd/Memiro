# TinyASR, vendored

- Upstream: https://github.com/dkaraush/tinyasr
- Commit: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-30)
- License: Apache License 2.0, see [LICENSE](LICENSE). Upstream ships no `NOTICE` file.
  Do not take the `0.1.0` release from crates.io: it was published under GPL-3.0-or-later
  before the author relicensed the project (commit `ded454fb883c967cbb970a866170ada4b7f85fc9`).

It is a copy rather than a Cargo git dependency because the upstream repository
keeps its models in history (about 1.9 GB), which every build would download.

## Changes from upstream

- `src/` and `LICENSE` are unmodified. The C headers, web build and models are not included.
- `Cargo.toml`: only the `rlib` target is built; `readme` and the release profile are
  removed (the profile lives in the workspace `Cargo.toml`).

## Models

Not in this repository. The app downloads them from
https://huggingface.co/TelegramMessenger/TinyASR at the revision and SHA-256
pinned in `core/src/tinyasr.rs`. The recognizer is Apache-2.0; Silero VAD is MIT,
see [LICENSE-silero-vad](LICENSE-silero-vad).
