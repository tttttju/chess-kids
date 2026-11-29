// All learner-facing interface wording lives here. Lesson content lives in courses.js.
export const text = {
  pageTitle: '小小棋手 · 走法练习',
  tagline: '一起发现国际象棋',
  eyebrow: '第一步 · 走法练习',
  intro: '先观察，再动手。每一步都是新的发现。',
  chooseCourse: '选择练习：',
  task: '小任务',
  promotionTitle: '把兵升变成哪枚棋子？',
  howTo: '小提示',
  howToBody: '点击想要到达的格子即可移动棋子；有多个白棋子时先点棋子。键盘可用 Tab 进入棋盘、方向键移动焦点，回车或空格选择格子。',

  mode: {
    diagram: { caption: '示意棋盘 · 这是走法练习，不是实战局面', heading: '送棋子去完成任务' },
    legal: { caption: '实战规则练习 · 使用完整棋规', heading: '用完整规则完成任务' },
  },

  button: {
    hint: '给我提示',
    cancel: '取消',
    check: '独立挑战',
    checkAgain: '再做一次独立挑战',
    skip: '先跳过，之后再试',
    next: '下一关',
    changeCourse: '切换练习',
    restart: '重新开始',
    restartDamaged: '重新开始并替换本关存档',
    speak: '读给我听',
    recommended: title => `推荐练习：${title}`,
  },

  status: { new: '未开始', practicing: '练习中', completed: '已完成', mastered: '已掌握' },
  knowledgeStatus: { new: '未学', practicing: '练习中', mastered: '已掌握' },
  summary: (total, c) =>
    `共 ${total} 关 · 已掌握 ${c.mastered} 关 · 待独立挑战 ${c.completed} 关 · 练习中 ${c.practicing} 关`,

  progress: {
    mastered: '这一关：已掌握。可以随时再做独立挑战复习。',
    completed: '练习已完成。完成一次没有提示、没有出错的独立挑战，就能掌握这一关。',
    checking: '独立挑战：不使用提示，完成新的目标。出错了也可以继续，或者先跳过。',
    practicing: '这一关：练习中。出错没关系，想一想再试。',
  },

  feedback: {
    welcome: name => `点击目标格，移动白${name}。`,
    welcomeMany: '先点一个白棋子，再点要去的格子。',
    welcomeSolved: '你已经完成这个任务！',
    solved: '太棒了！你完成了任务。',
    alreadySolved: '任务已完成，可以重新开始或进入下一关。',
    goOn: '走得对！继续完成任务。',
    selected: name => `选好了白${name}，再点要去的格子。`,
    pickPiece: '先点一个白棋子，再点要去的格子。',
    lessonLimit: '这一步符合棋子的走法，但走了以后就完不成本题了，换一步试试。',
    legalNotGoal: '可以这样走，但还没有完成任务，再想一想。',
    illegal: '这一步不符合规则，再观察一下。',
    checkStart: '新题目来了，加油！',
    checkPassed: '独立挑战通过！这一关已掌握。',
    checkFinishedWithErrors: '完成了！这次挑战中走错过，下次争取一次成功。',
    skipped: '好的，之后再来挑战。',
    restarted: '准备好了，再试一次吧！',
  },

  demo: {
    path: squares => `示范：${squares.join(' → ')}。`,
    legal: (name, from, to) => `示范：白${name}可以从 ${from} 走到 ${to}。`,
    none: '这次找不到能完成任务的走法，请重新开始。',
  },

  clue: '，提示可走',
  target: '，目标',
  empty: '空格',
  white: '白',
  black: '黑',

  storage: {
    ready: '学习记录仅保存在当前浏览器，完成操作后自动保存。',
    saved: '进度已保存在当前浏览器。',
    unavailable: '本次进度暂时无法保存，你仍然可以继续练习。',
    damaged: '存档无法完整读取，原始记录已保留。可以继续练习；重新开始将替换该关存档。',
  },
};
