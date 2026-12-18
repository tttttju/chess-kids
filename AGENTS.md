# Repository Guidelines

## Project Structure & Module Organization

The project is in its first implementation stage. `docs/design/2026-11-02-chess-kids-design.md` describes a Chinese-language chess learning app with lessons, computer practice, progressive hints, and browser-local progress. The revised design was reviewed on 2026-11-30 (section 13), and the decisions in section 12 were settled from that review. `docs/design/2026-11-30-online-match-design.md` adds casual two-player online games, and `docs/design/2026-11-30-engine-review-design.md` adds engine-assisted practice review; `README.md` is the human entry point and the single source for run, test and verification commands.

The architecture separates UI, chess rules, teaching logic, and the chess engine running in a Web Worker. Preserve these boundaries:

- `src/app.js`, `src/navigation.js`, `src/pieces-svg.js`, `src/style.css`, `index.html`: UI only; no chess rules or goal checks. `app.js` also renders the region map (`renderMap`), forwards factual events to the companion and feedback modules, and toggles map/list catalog views. `pieces-svg.js` supplies the shared Staunton SVG piece symbols (`createPieceDefsSvg`, `ensurePieceDefs`, `createPieceSvg`) and editorial line icons (`createIconSvg`).
- `src/rules.js`: legal positions via `chess.js`. `src/diagram.js`: movement-exercise boards (no king safety); never pass these to an engine.
- `src/lesson.js`: goal types, solver, move attempts, replay, clues and demonstrations. `src/progress.js`: mastery, status, recommendations, knowledge points.
- `src/session.js`: the single owner of lesson state; the board is rebuilt from saved moves only when the record changes. `src/practice.js`: the single owner of practice-game state, engine turns, undo limits, rule-fact review, finished-game records and background engine review. `src/storage.js`: versioned lesson records, current game, practice preferences, feedback preferences (separate key `chess-kids-feedback-v1`), recent practice history with optional analysis and highlights, relay address and migration.
- `src/review.js`: rule-checkable review facts, hanging-piece checks and game highlights (`gameHighlights`) shared by practice and review analysis.
- `src/companion.js`: companion event table and deterministic line rotation for 「小兵豆豆」; pure logic, no DOM, no chess rules. `src/feedback.js`: WebAudio synthesized tones and motion preference; silent no-op when audio is unavailable. `src/map.js`: region definitions, lesson-to-region mapping and station model (`buildMap`); pure data, DOM rendering lives in `app.js`.
- `assets/companion/*.webp`, `assets/map/region-*.webp`, `assets/audio/rules/*.m4a` (+ `manifest.json`): AI-generated original images and narration distributed under MIT (see `assets/README.md`); the Pages workflow copies `assets/`.
- `rules-animation.html`: standalone 13-lesson rules-animation page; stage and controls only, loaded as an ES module (needs a static server, not `file://`). `src/rules-animation-courses.js`: its lesson text and demo scripts (`CH`, `START`). `src/animation-voice.js`: narration player (read-then-advance sync, pause/rate/cancel, watchdog, silent fallback) and `textHash`; pure logic with injected audio factory and timers.
- `src/review-analysis.js`: candidate selection, score conversion, thresholds and deduplication; it receives an injected `analyze(fen)` and never touches the DOM.
- `src/match.js`: the single owner of one player's online match state, using `RulesGame` for every move; it never touches the DOM. `src/online.js`: browser WebSocket wrapper only. `server/relay.js`: server-side rooms, roles, ply checks and forwarding; it never validates chess positions and stores nothing.
- `src/engine-search.js`: self-developed search over legal positions only, including `chooseMove` and `analyzePosition`. `src/engine-worker.js` and `src/engine.js`: self-developed worker entry and main-thread client; `engine.js` routes level 1 moves to the self-developed worker and level 2/3 moves plus all review analyses to Stockfish, falling back to the self-developed engine for moves and to `null` (rule facts only) for analysis. The main thread re-validates every engine move and discards replies from superseded game versions. `src/stockfish.js`: main-thread Stockfish adapter (worker creation, UCI handshake, move/analysis requests, reply parsing, `stop` on cancel, thread drop on timeout or error); it contains no chess rules and is never called directly by UI code.
- `src/courses.js`: lesson content and knowledge points. `src/text.js`: all other learner-facing wording.
- `docs/design/`: dated product and implementation design documents; the main product requirements and acceptance criteria live in `docs/design/2026-11-02-chess-kids-design.md`.
- `docs/reference/fide-laws-summary.md`: paraphrased summary of the FIDE Laws of Chess (effective 1 January 2023, Handbook E012023) for evaluating rule accuracy and coverage, with a link to the official text. The verbatim FIDE text is copyrighted and is not redistributed in this repository.
- `docs/progress.md`: the single unified entry for the overall development plan and progress — stage table with links to per-stage design documents, feature status, remaining work and verification baseline; update its plan table and feature status when a stage or feature status or PR merge changes. New stages need a dated design document in `docs/design/` linked from the plan table before implementation.
- `docs/online-match.md`: online protocol, local run steps and deployment constraints.
- `tests/`: Node tests named `*.test.js`. `tests/engine-positions.js` holds the fixed positions shared by engine tests and calibration; `tests/relay.test.js` drives the relay over real WebSocket connections; `tests/review-analysis.test.js` uses a fake analyzer; `tests/companion.test.js`, `tests/map.test.js`, `tests/feedback.test.js` and `tests/highlights.test.js` cover the companion, map, feedback and highlight modules; `tests/pieces-svg.test.js` covers the shared Staunton SVG piece definitions and UI icons; `tests/animation-voice.test.js` covers narration sync, cancellation, silent fallback and manifest coverage of every rules-animation point; `tests/stockfish.test.js` covers UCI parsing, session cancel/timeout/error handling, `EngineClient` routing and fallback, and Node integration against the lite build (the npm package can only be initialized once per process, so integration transports share one engine).

## Build, Test, and Development Commands

The run, test, lint, format and browser-verification commands are defined in `README.md` under “运行和测试”. That section is the single source; update it there rather than duplicating commands here.

Constraints the commands assume:

- Node.js and Python 3 are required. `chess.js` 1.4.0 (BSD-2-Clause) is the only browser runtime library imported by project code; the page loads it from `node_modules` through an import map, and the module worker imports the same file by relative path. Static deployments must include `node_modules/chess.js/dist/esm/chess.js` and the Stockfish files below. The relay uses `ws` 8.23.1 (MIT) on the server only.
- Stockfish integration follows `docs/design/2026-12-10-stockfish-engine-design.md`: `stockfish` 19.0.0 (GPL-3.0) runs in its own classic Web Worker and is controlled only through UCI text commands; never import, modify or bundle its code into the project's modules, so the project's own code stays under MIT. Use only the lite single-threaded build (`stockfish-19-lite-single.js` + `.wasm`), deploy both files together with `Copying.txt`, keep the “关于与许可” footer entry and its text in `src/text.js`, and keep `src/engine-search.js` for the lowest level and as the fallback. `src/stockfish.js` validates the FEN shape before sending and waits for a cancelled search's late `bestmove` before dispatching the next request; keep those safeguards when editing it.
- There is no build step yet; do not add build output. The one generated report kept in the repository is `docs/engine-calibration.md`.
- `npm run relay` starts the online relay on port 8080 (`PORT`/`HOST` override). GitHub Pages only hosts the static page; the relay needs a separate Node.js host and `wss://` under HTTPS.
- `npm run verify:ui` needs Chrome (default `/usr/bin/google-chrome`, override with `CHROME_PATH`), serves the files with an in-process Node static server, and writes ignored screenshots to `ui-shots/`.
- `npm run calibrate` is a manual check, not part of CI. It uses fixed seeds and rewrites `docs/engine-calibration.md` (self-developed levels, Stockfish move choices, and review analysis); refresh and commit that report when difficulty, Stockfish parameters or review-analysis parameters change. Wall-clock timings are informational only.
- `npm run voice:manifest` rebuilds `assets/audio/rules/manifest.json` from rules-animation lesson text hashes and `afinfo` durations (macOS only). Run it after editing lesson text or re-recording clips; the manifest coverage test fails on stale hashes or missing files. Narration production follows `docs/design/2026-12-18-rules-animation-voice-design.md` (reference-audio pipeline, baseline WAV kept in `docs/design/2026-12-18-voice-sources/`).

Useful inspection commands from the repository root:

- `rg --files --hidden -g '!.git'`: list project files.
- `cat docs/design/2026-11-02-chess-kids-design.md`: read the product requirements and acceptance criteria.

When adding or changing a command, update `README.md` first; record here only what agents must know beyond it.

## Coding Style & Naming Conventions

ESLint and Prettier are configured (`eslint.config.js`, `.prettierrc.json`); run the commands above before committing. Follow `.editorconfig`: two-space indentation, LF line endings, and readable multi-line HTML and CSS (no minified source). JavaScript uses ES modules, single quotes, and semicolons.

Use descriptive Markdown headings, short paragraphs, and actionable examples. Follow the existing `YYYY-MM-DD-topic-design.md` naming pattern for additional dated design documents and keep them in `docs/design/`. Keep Chinese learner-facing text centralized: lesson content in `src/courses.js`, rules-animation content in `src/rules-animation-courses.js`, everything else in `src/text.js`; never embed wording in UI or teaching logic. New lessons define a mode (`diagram` or `legal`), practice and check setups, and a goal type rather than a fixed move.

## Testing Guidelines

Tests use the Node built-in test runner; no coverage threshold is configured. Use section 9 of the design document as the acceptance checklist. When adding tests, name cases by observable behavior and adopt the selected framework’s file convention.

Prioritize special moves, king safety, history-dependent draws, save restoration and migration, finished-game history and highlights, companion lines staying factual and non-discouraging, map coverage of every lesson, rejection of stale engine responses after undo or restart, relay role/ply checks, online state resynchronisation and restart consent, and engine-review score perspective, thresholds, deduplication and cancellation. Every lesson is checked automatically to be solvable in both phases; keep that test passing when adding lessons. `npm run verify:ui` covers desktop/tablet/phone layouts, the region map and list toggle, keyboard entry from the map, companion lines, feedback switches, mouse and touch dragging, keyboard play, practice speech, the practice flow, Stockfish loading only on the practice page, a Stockfish medium-level move and review suggestion, play continuing when engine files are unavailable, highlights, engine review success/failure, a two-context online match and the rules-animation narration flow (gesture unlock, pause/lesson-switch sync, toggle persistence, silent progress with audio unavailable); still check the screenshots in `ui-shots/`. Child usability sessions and real two-device network checks require actual participants.

## Commit & Pull Request Guidelines

Git history is unavailable in this workspace, so no existing commit convention can be verified. Use concise, imperative subjects, such as `docs: clarify lesson acceptance criteria`.

Keep changes focused. PR descriptions should explain the purpose, reference relevant design sections or issues, and report validation performed. Include screenshots for UI changes and identify unverified acceptance criteria.
