# Repository Guidelines

## Project Structure & Module Organization

The project is in its first implementation stage. `2026-11-02-chess-kids-design.md` describes a Chinese-language chess learning app with lessons, computer practice, progressive hints, and browser-local progress. The revised design (2026-11-10) is awaiting review; its open questions are listed in section 12.

The architecture separates UI, chess rules, teaching logic, and (not yet built) a chess engine running in a Web Worker. Preserve these boundaries:

- `src/app.js`, `src/navigation.js`, `src/style.css`, `index.html`: UI only; no chess rules or goal checks.
- `src/rules.js`: legal positions via `chess.js`. `src/diagram.js`: movement-exercise boards (no king safety); never pass these to an engine.
- `src/lesson.js`: goal types, solver, move attempts, replay, clues and demonstrations. `src/progress.js`: mastery, status, recommendations, knowledge points.
- `src/session.js`: the single owner of lesson state; the board is rebuilt from saved moves only when the record changes. `src/storage.js`: versioned per-lesson records and migration.
- `src/courses.js`: lesson content and knowledge points. `src/text.js`: all other learner-facing wording.
- `docs/reference/fide-laws-of-chess-2023.md`: official FIDE Laws of Chess (effective 1 January 2023, Handbook E012023) verbatim reference for evaluating rule accuracy and coverage.
- `tests/`: Node tests named `*.test.js`.

## Build, Test, and Development Commands

Requires Node.js and Python 3. Run `npm ci` once to install `chess.js` 1.4.0 (BSD-2-Clause), the only runtime dependency; the page loads it from `node_modules` through an import map, so static deployments must include that file. Run `npm start` and open `http://localhost:8000`; run `npm test` for the Node test suite. There is no build step yet.

Useful inspection commands from the repository root:

- `rg --files --hidden -g '!.git'`: list project files.
- `cat 2026-11-02-chess-kids-design.md`: read the product requirements and acceptance criteria.

Document any new setup, build, or test commands here together with the tooling that provides them.

## Coding Style & Naming Conventions

No formatter or linter is installed yet. Follow `.editorconfig`: two-space indentation, LF line endings, and readable multi-line HTML and CSS (no minified source). JavaScript uses ES modules, single quotes, and semicolons.

Use descriptive Markdown headings, short paragraphs, and actionable examples. Follow the existing `YYYY-MM-DD-topic-design.md` naming pattern for additional dated design documents. Keep Chinese learner-facing text centralized: lesson content in `src/courses.js`, everything else in `src/text.js`; never embed wording in UI or teaching logic. New lessons define a mode (`diagram` or `legal`), practice and check setups, and a goal type rather than a fixed move.

## Testing Guidelines

Tests use the Node built-in test runner; no coverage threshold is configured. Use section 9 of the design document as the acceptance checklist. When adding tests, name cases by observable behavior and adopt the selected framework’s file convention.

Prioritize special moves, king safety, history-dependent draws, save restoration and migration, and rejection of stale engine responses after undo or restart. Every lesson is checked automatically to be solvable in both phases; keep that test passing when adding lessons. Check desktop/tablet layouts and keyboard interaction. Child usability sessions require actual participants.

## Commit & Pull Request Guidelines

Git history is unavailable in this workspace, so no existing commit convention can be verified. Use concise, imperative subjects, such as `docs: clarify lesson acceptance criteria`.

Keep changes focused. PR descriptions should explain the purpose, reference relevant design sections or issues, and report validation performed. Include screenshots for UI changes and identify unverified acceptance criteria.
