import { lessons, pieces, knowledge } from '../src/courses.js';
import { text } from '../src/text.js';
import { textHash } from '../src/voice-player.js';

export const LECTURE_SHARED_GROUP = 'shared';

// 讲义配音文本全集（纯数据，不读写文件，供构建脚本与覆盖测试共用；文件名取文本哈希，插课不错位）：
// - courses.js 全部 308 个中文字符串（66 关含 check.instruction 的标题、说明、检查说明、
//   提示，以及知识点名与棋子名等）；
// - 文件名取文本哈希 <textHash>.m4a（而非 l001 顺序号），中途插课不会串音；
// - 主站「读给我听」用到的固定反馈与陪练朗读片段（text.feedback 固定文案与六种
//   棋子名变体、claimReady 两种文案、text.practice 状态/反馈/提示/结果固定文案
//   与 selectPiece/cannotMove 的 12 种「白/黑 + 棋子名」变体）。
// 带坐标的动态模板（电脑走子说明、示范路径、被攻击格子提示）不做预生成，界面
// 照常显示文字，朗读时跳过没有配音的片段，不再回退 speechSynthesis。
export function lectureItems() {
  const byText = new Map();
  const add = (str, group) => {
    if (typeof str !== 'string' || !/[一-鿿]/.test(str)) return;
    let item = byText.get(str);
    if (!item) {
      item = { text: str, groups: [] };
      byText.set(str, item);
    }
    if (group && !item.groups.includes(group)) item.groups.push(group);
  };

  for (const lesson of lessons) {
    add(lesson.title, lesson.id);
    add(lesson.instruction, lesson.id);
    add(lesson.check?.instruction, lesson.id);
    (lesson.hints || []).forEach((line) => add(line, lesson.id));
  }
  for (const piece of Object.values(pieces)) {
    piece.hints.forEach((line) => add(line, LECTURE_SHARED_GROUP));
    add(piece.error, LECTURE_SHARED_GROUP);
    add(piece.name, LECTURE_SHARED_GROUP);
  }
  knowledge.forEach((item) => add(item.title, LECTURE_SHARED_GROUP));

  const fb = text.feedback;
  for (const value of Object.values(fb)) {
    if (typeof value === 'string') add(value, LECTURE_SHARED_GROUP);
  }
  for (const name of Object.values(pieces).map((p) => p.name)) {
    add(fb.welcome(name), LECTURE_SHARED_GROUP);
    add(fb.selected(name), LECTURE_SHARED_GROUP);
    add(fb.pieceStuck(name), LECTURE_SHARED_GROUP);
  }
  add(fb.claimReady('fifty'), LECTURE_SHARED_GROUP);
  add(fb.claimReady('threefold'), LECTURE_SHARED_GROUP);
  add(text.demo.none, LECTURE_SHARED_GROUP);

  const tp = text.practice;
  for (const key of [
    'thinking',
    'yourTurn',
    'engineTurn',
    'pickPiece',
    'illegal',
    'warnHang',
    'endedTap',
    'noUndo',
    'undone',
    'endedEarly',
    'claimed',
    'engineClaimed',
    'failed',
    'hintMoves',
    'hintCheck',
    'hintCapture',
    'hintGeneral',
  ]) {
    add(tp[key], LECTURE_SHARED_GROUP);
  }
  Object.values(tp.result).forEach((line) => add(line, LECTURE_SHARED_GROUP));
  for (const color of [text.white, text.black]) {
    for (const name of Object.values(pieces).map((p) => p.name)) {
      add(tp.selectPiece(color + name), LECTURE_SHARED_GROUP);
      add(tp.cannotMove(color + name), LECTURE_SHARED_GROUP);
    }
  }

  return [...byText.values()].map((item) => {
    const id = textHash(item.text);
    return {
      key: id,
      id,
      file: `${id}.m4a`,
      text: item.text,
      lessons: item.groups,
    };
  });
}
