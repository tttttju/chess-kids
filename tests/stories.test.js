// Unit tests for W5-B interactive storybook famous-game micro-lessons (src/stories.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RulesGame } from '../src/rules.js';
import { solve, replay } from '../src/lesson.js';
import { STORIES, StorySession, storyById, chapterCourse } from '../src/stories.js';

const VALID_PIECES = new Set(['p', 'n', 'b', 'r', 'q', 'k']);
const SQUARE_RE = /^[a-h][1-8]$/;
const ARROW_TONES = new Set(['danger', 'guide', 'tactic', 'block']);
const SQUARE_TONES = new Set(['danger', 'block', 'pin', 'tactic']);

function findKingSquare(board, color) {
  for (const row of board.game.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === 'k') return cell.square;
    }
  }
  return null;
}

function assertValidCausal(causal, label) {
  assert.ok(causal && typeof causal === 'object', `${label} should be an object`);
  assert.ok(Array.isArray(causal.arrows), `${label}.arrows should be an array`);
  assert.ok(Array.isArray(causal.squares), `${label}.squares should be an array`);
  for (const arrow of causal.arrows) {
    assert.match(arrow.from, SQUARE_RE, `${label} arrow.from invalid: ${arrow.from}`);
    assert.match(arrow.to, SQUARE_RE, `${label} arrow.to invalid: ${arrow.to}`);
    assert.notEqual(arrow.from, arrow.to, `${label} arrow must have distinct endpoints`);
    assert.ok(ARROW_TONES.has(arrow.tone), `${label} arrow.tone invalid: ${arrow.tone}`);
  }
  for (const entry of causal.squares) {
    assert.match(entry.square, SQUARE_RE, `${label} square invalid: ${entry.square}`);
    assert.ok(SQUARE_TONES.has(entry.tone), `${label} square.tone invalid: ${entry.tone}`);
  }
}

test('STORIES 包含 6 篇不重复的经典名局，每篇 3–4 幕且元数据与因果标注合法', () => {
  assert.equal(STORIES.length, 6);
  const storyIds = new Set();
  const chapterIds = new Set();
  for (const story of STORIES) {
    assert.ok(story.id && !storyIds.has(story.id), `重复或空故事 ID：${story.id}`);
    storyIds.add(story.id);
    assert.ok(VALID_PIECES.has(story.piece), `${story.id} 无效棋子图标：${story.piece}`);
    assert.ok(story.title.length > 0 && story.subtitle.length > 0 && story.era.length > 0 && story.summary.length > 0);
    assert.ok(
      story.chapters.length >= 3 && story.chapters.length <= 4,
      `${story.id} 章节数应为 3–4，实际 ${story.chapters.length}`,
    );
    for (const chapter of story.chapters) {
      assert.ok(chapter.id && !chapterIds.has(chapter.id), `重复或空章节 ID：${chapter.id}`);
      chapterIds.add(chapter.id);
      assert.ok(chapter.title && chapter.narration && chapter.instruction && chapter.afterNote && chapter.hintText);
      assertValidCausal(chapter.hintCausal, `${chapter.id}.hintCausal`);
      if (chapter.solvedCausal) assertValidCausal(chapter.solvedCausal, `${chapter.id}.solvedCausal`);
    }
  }
  assert.equal(storyById('opera-game').id, 'opera-game');
  assert.equal(storyById('non-existent').id, STORIES[0].id);
});

test('全部 6 篇故事的每一幕均局面合法、白先未终局、求解器可解、StorySession 可通解且 replay 一致', () => {
  for (const story of STORIES) {
    const session = new StorySession();
    session.open(story.id);
    assert.equal(session.story.id, story.id);
    assert.equal(session.chapterCount, story.chapters.length);

    for (let idx = 0; idx < story.chapters.length; idx++) {
      const chapter = story.chapters[idx];
      assert.equal(session.chapterIndex, idx);
      assert.equal(session.chapter.id, chapter.id);

      const board = new RulesGame(chapter.fen);
      assert.equal(board.turn, 'w', `${chapter.id} 应为白方先行`);
      assert.equal(board.status.result, null, `${chapter.id} 开局不应已结束`);
      const blackKing = findKingSquare(board, 'b');
      assert.ok(blackKing, `${chapter.id} 缺少黑王`);
      assert.equal(board.game.isAttacked(blackKing, 'w'), false, `${chapter.id} 黑王开局不应已被将军`);

      const course = chapterCourse(chapter);
      const path = solve(course, board, chapter.goal);
      assert.ok(Array.isArray(path) && path.length > 0, `${chapter.id} 求解器未找到合法解`);

      for (const step of path) {
        const selectRes = session.click(step.from);
        assert.equal(selectRes.status, 'selected', `${chapter.id} 选中 ${step.from} 失败`);
        const moveRes = session.click(step.to, step.promotion);
        assert.ok(
          moveRes.status === 'moved' || moveRes.status === 'solved',
          `${chapter.id} 走 ${step.from}->${step.to} 应成功，实际 ${moveRes.status}`,
        );
      }

      assert.equal(session.solved, true, `${chapter.id} 执行求解路径后应已解决`);
      assert.ok(session.lastCausal, `${chapter.id} 解决后应展示因果庆祝标注`);
      const replayed = replay(course, 'practice', session.moves);
      assert.equal(replayed.solved, true, `${chapter.id} replay 应确认为已解决`);

      if (idx < story.chapters.length - 1) {
        assert.equal(session.isStoryComplete, false);
        assert.equal(session.nextChapter(), true);
      } else {
        assert.equal(session.isStoryComplete, true, `${story.id} 最后一幕完成后应标记故事完成`);
        assert.equal(session.nextChapter(), false);
        assert.ok(session.completedStories.has(story.id), `${story.id} 应加入 completedStories`);
      }
    }
  }
});

test('错误走法不破坏棋盘、累计 errors、产出反馈并在阻挡或送子时生成因果箭头', () => {
  const session = new StorySession();
  // twin-rooks-wall 第一幕：a5 白车试图向右穿过空白不算阻挡；用 scholars-defense 第一幕测试阻挡与非目标走法
  session.open('scholars-defense');
  const initialFen = session.board.fen;

  // 非目标合法走法：a2 -> a3
  session.click('a2');
  const notGoal = session.click('a3');
  assert.equal(notGoal.status, 'not-goal');
  assert.equal(session.errors, 1);
  assert.equal(session.board.fen, initialFen, '错误走法不得改动棋盘');
  assert.ok(session.feedback.length > 0);
  assert.equal(session.solved, false);

  // 点击无合法步数的棋子（Rh1 被 g1 白马和 h2 白兵围住）：返回 stuck 且不计错误
  const stuck = session.click('h1');
  assert.equal(stuck.status, 'stuck');
  assert.equal(session.selected, 'a2');
  assert.equal(session.errors, 1);

  session.open('opera-game');
  // 第一幕中白后 b3 试图穿过 b2 到 b1（合法直线但被 b2 挡住）
  session.click('b3');
  const blocked = session.click('b1');
  assert.equal(blocked.status, 'illegal');
  assert.equal(session.lastCausal?.kind, 'blocked-ray');
  assert.equal(session.lastCausal.squares[0].square, 'b2');
});

test('hint() 逐级展开提示、亮出 hintCausal 与 clueSquares；restartChapter() 彻底重置本幕', () => {
  const session = new StorySession();
  session.open('miracle-knight');
  assert.equal(session.hintLevel, 0);
  assert.equal(session.hintText, '');
  assert.deepEqual(session.clueSquares, []);
  assert.equal(session.lastCausal, null);

  session.hint();
  assert.equal(session.hintLevel, 1);
  assert.equal(session.hintText, session.chapter.hintText);
  assert.deepEqual(session.lastCausal, session.chapter.hintCausal);
  assert.ok(session.clueSquares.includes('h6'));

  session.hint();
  assert.equal(session.hintLevel, 2);
  assert.ok(session.hintText.includes('h6'));
  assert.ok(session.clueSquares.includes('h6'));

  // 多次调用 hint() 停在 2 级
  session.hint();
  assert.equal(session.hintLevel, 2);

  // 走错一次后重走本幕
  session.click('b3');
  session.click('b4');
  assert.equal(session.errors, 1);

  session.restartChapter();
  assert.equal(session.hintLevel, 0);
  assert.equal(session.errors, 0);
  assert.equal(session.solved, false);
  assert.equal(session.moves.length, 0);
  assert.equal(session.lastCausal, null);
  assert.equal(session.board.fen, session.chapter.fen);
});

test('歌剧院第三幕（两步弃后杀）、小兵升变弹窗与逼和魔术均符合真实规则', () => {
  const session = new StorySession();

  // 1. 歌剧院名局第三幕：Qb8+ 迫使黑方自动回应 Nxb8，再 Rd8# 将死
  session.open('opera-game');
  assert.equal(session.goToChapter(2), true);
  session.click('b3');
  const sac = session.click('b8');
  assert.equal(sac.status, 'moved');
  assert.equal(sac.reply.from, 'd7');
  assert.equal(sac.reply.to, 'b8');
  assert.equal(session.solved, false);
  assert.equal(session.moves.length, 2);
  session.click('d1');
  const mate = session.click('d8');
  assert.equal(mate.status, 'solved');
  assert.equal(session.board.status.result, 'checkmate');
  assert.equal(session.isStoryComplete, true);

  // 2. 小兵的万里长征第二幕：未指定升变棋子时触发 choose-promotion，选后通过
  session.open('pawn-marathon');
  assert.equal(session.goToChapter(1), true);
  session.click('d7');
  const choose = session.click('d8');
  assert.equal(choose.status, 'choose-promotion');
  assert.ok(choose.promotions.includes('q'));
  const promoted = session.click('d8', 'q');
  assert.equal(promoted.status, 'solved');
  assert.equal(session.board.pieceAt('d8')?.type, 'q');

  // 3. 绝境里的逼和魔术第二、三幕：走对后棋盘真实处于 stalemate 状态
  session.open('stalemate-magic');
  assert.equal(session.goToChapter(1), true);
  session.click('f5');
  assert.equal(session.click('f6').status, 'solved');
  assert.equal(session.board.status.result, 'stalemate');

  assert.equal(session.nextChapter(), true);
  session.click('f4');
  assert.equal(session.click('e5').status, 'solved');
  assert.equal(session.board.status.result, 'stalemate');
  assert.equal(session.nextStoryId(), STORIES[0].id);
});
