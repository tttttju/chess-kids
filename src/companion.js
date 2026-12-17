// Companion reactions: maps factual lesson/game events to a mood and a line.
// Pure logic: no chess rules and no DOM. Every line comes from text.companion.
import { text } from './text.js';

export const MOODS = ['greet', 'idle', 'think', 'hint', 'celebrate', 'cheer', 'comfort'];

// Each event names the mood image and the wording key. Events only fire on facts
// that already exist in the lesson or practice state.
export const EVENTS = {
  'lesson-welcome': { mood: 'greet', lineKey: 'lessonWelcome' },
  'lesson-already-solved': { mood: 'celebrate', lineKey: 'lessonAlreadySolved' },
  'lesson-select': { mood: 'idle', lineKey: 'lessonSelect' },
  'lesson-progress': { mood: 'idle', lineKey: 'lessonProgress' },
  'lesson-blocked': { mood: 'cheer', lineKey: 'lessonBlocked' },
  'lesson-hint': { mood: 'hint', lineKey: 'lessonHint' },
  'lesson-solved': { mood: 'celebrate', lineKey: 'lessonSolved' },
  'lesson-check-start': { mood: 'cheer', lineKey: 'lessonCheckStart' },
  'lesson-check-passed': { mood: 'celebrate', lineKey: 'lessonCheckPassed' },
  'lesson-check-soft': { mood: 'cheer', lineKey: 'lessonCheckSoft' },
  'lesson-skipped': { mood: 'comfort', lineKey: 'lessonSkipped' },
  'lesson-restarted': { mood: 'cheer', lineKey: 'lessonRestarted' },
  'practice-thinking': { mood: 'think', lineKey: 'practiceThinking' },
  'practice-turn': { mood: 'idle', lineKey: 'practiceTurn' },
  'practice-moved': { mood: 'idle', lineKey: 'practiceMoved' },
  'practice-warn': { mood: 'hint', lineKey: 'practiceWarn' },
  'practice-select': { mood: 'idle', lineKey: 'practiceSelect' },
  'practice-illegal': { mood: 'cheer', lineKey: 'practiceIllegal' },
  'practice-responded-check': { mood: 'cheer', lineKey: 'practiceRespondedCheck' },
  'practice-won-piece': { mood: 'celebrate', lineKey: 'practiceWonPiece' },
  'practice-win': { mood: 'celebrate', lineKey: 'practiceWin' },
  'practice-lose': { mood: 'cheer', lineKey: 'practiceLose' },
  'practice-draw': { mood: 'cheer', lineKey: 'practiceDraw' },
  'practice-early': { mood: 'comfort', lineKey: 'practiceEarly' },
  'practice-undo': { mood: 'idle', lineKey: 'practiceUndo' },
};

// Picks the next line in a fixed rotation; no randomness so tests are repeatable.
export class CompanionSpeaker {
  constructor(table = text.companion) {
    this.table = table;
    this.counts = new Map();
    this.mood = 'idle';
    this.line = '';
  }

  react(kind, facts = {}) {
    const event = EVENTS[kind];
    if (!event) return null;
    const lines = this.table[event.lineKey];
    if (!Array.isArray(lines) || !lines.length) return null;
    const count = this.counts.get(event.lineKey) || 0;
    this.counts.set(event.lineKey, count + 1);
    const picked = lines[count % lines.length];
    const line = typeof picked === 'function' ? picked(facts) : picked;
    this.mood = event.mood;
    this.line = line;
    return { mood: event.mood, line };
  }

  reset() {
    this.counts.clear();
    this.mood = 'idle';
    this.line = '';
  }
}
