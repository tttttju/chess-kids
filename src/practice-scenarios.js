// Pure definitions for the 6 smooth-gradient opponents and 6 tiered
// mini-practice scenarios (all legal RulesGame positions; never diagrams).
// Shared by practice.js, storage.js, profile-backup.js and practice-view.js.

export const OPPONENTS = Object.freeze([
  Object.freeze({
    id: 'sprout',
    tier: 1,
    radioValue: 'sprout',
    assistance: 'learn',
    level: 1,
    engineProfile: 'sprout',
    undoLimit: Infinity,
    portrait: 'sprout',
    piece: 'p',
  }),
  Object.freeze({
    id: 'pony',
    tier: 2,
    radioValue: 'learn',
    assistance: 'learn',
    level: 1,
    engineProfile: 1,
    undoLimit: Infinity,
    portrait: 'pony',
    piece: 'n',
  }),
  Object.freeze({
    id: 'owl',
    tier: 3,
    radioValue: 'owl',
    assistance: 'try',
    level: 2,
    engineProfile: 'owl',
    undoLimit: 5,
    portrait: 'owl',
    piece: 'b',
  }),
  Object.freeze({
    id: 'bishop',
    tier: 4,
    radioValue: 'try',
    assistance: 'try',
    level: 2,
    engineProfile: 2,
    undoLimit: 3,
    portrait: 'bishop',
    piece: 'b',
  }),
  Object.freeze({
    id: 'knight',
    tier: 5,
    radioValue: 'knight',
    assistance: 'solo',
    level: 3,
    engineProfile: 'knight',
    undoLimit: 1,
    portrait: 'knight',
    piece: 'n',
  }),
  Object.freeze({
    id: 'tower',
    tier: 6,
    radioValue: 'solo',
    assistance: 'solo',
    level: 3,
    engineProfile: 3,
    undoLimit: 0,
    portrait: 'tower',
    piece: 'r',
  }),
]);

export const OPPONENT_IDS = Object.freeze(OPPONENTS.map((item) => item.id));
const OPPONENT_BY_ID = new Map(OPPONENTS.map((item) => [item.id, item]));
const OPPONENT_BY_RADIO = new Map(OPPONENTS.map((item) => [item.radioValue, item]));
const LEGACY_BY_ASSISTANCE = Object.freeze({ learn: 'pony', try: 'bishop', solo: 'tower' });

export const isOpponentId = (id) => typeof id === 'string' && OPPONENT_BY_ID.has(id);
export const opponentById = (id) => (typeof id === 'string' ? OPPONENT_BY_ID.get(id) || null : null);
export const opponentByRadioValue = (value) =>
  typeof value === 'string' ? OPPONENT_BY_RADIO.get(value) || OPPONENT_BY_ID.get(value) || null : null;

export function resolveOpponent(settings) {
  if (settings && isOpponentId(settings.opponent)) return OPPONENT_BY_ID.get(settings.opponent);
  const fallbackId = LEGACY_BY_ASSISTANCE[settings?.assistance] || 'pony';
  return OPPONENT_BY_ID.get(fallbackId);
}

// Six legal mini-practice scenarios bridging 34-lesson rules to 32-piece play.
// Every FEN has both kings legally placed, no side in check, and White to move
// (asymmetric endgames mirror colors when the learner chooses Black).
export const PRACTICE_SCENARIOS = Object.freeze([
  Object.freeze({
    id: 'pawn-race',
    piece: 'p',
    fenWhite: '4k3/2pppp2/8/8/8/8/2PPPP2/4K3 w - - 0 1',
    fenBlack: '4k3/2pppp2/8/8/8/8/2PPPP2/4K3 w - - 0 1',
    centerGuidePlies: 0,
  }),
  Object.freeze({
    id: 'two-rooks',
    piece: 'r',
    fenWhite: '8/8/8/4k3/8/8/8/R3K2R w - - 0 1',
    fenBlack: 'r3k2r/8/8/8/4K3/8/8/8 w - - 0 1',
    centerGuidePlies: 0,
  }),
  Object.freeze({
    id: 'queen-mate',
    piece: 'q',
    fenWhite: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1',
    fenBlack: '3qk3/8/8/8/4K3/8/8/8 w - - 0 1',
    centerGuidePlies: 0,
  }),
  Object.freeze({
    id: 'rook-mate',
    piece: 'r',
    fenWhite: '8/8/8/4k3/8/8/8/4K2R w - - 0 1',
    fenBlack: '4k2r/8/8/8/4K3/8/8/8 w - - 0 1',
    centerGuidePlies: 0,
  }),
  Object.freeze({
    id: 'rook-vs-pawns',
    piece: 'r',
    fenWhite: '4k3/8/2p1p1p1/8/8/8/8/3RK3 w - - 0 1',
    fenBlack: '3rk3/8/8/8/8/2P1P1P1/8/4K3 w - - 0 1',
    centerGuidePlies: 0,
  }),
  Object.freeze({
    id: 'opening-center',
    piece: 'n',
    fenWhite: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    fenBlack: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    centerGuidePlies: 8,
  }),
]);

export const SCENARIO_IDS = Object.freeze(PRACTICE_SCENARIOS.map((item) => item.id));
const SCENARIO_BY_ID = new Map(PRACTICE_SCENARIOS.map((item) => [item.id, item]));

export const isScenarioId = (id) => typeof id === 'string' && SCENARIO_BY_ID.has(id);
export const scenarioById = (id) => (typeof id === 'string' ? SCENARIO_BY_ID.get(id) || null : null);

export function scenarioFen(scenarioId, side = 'w') {
  const scenario = scenarioById(scenarioId);
  if (!scenario) return undefined;
  return side === 'b' ? scenario.fenBlack : scenario.fenWhite;
}

export const CENTER_GUIDE_SQUARES = Object.freeze(['d4', 'e4', 'd5', 'e5']);
