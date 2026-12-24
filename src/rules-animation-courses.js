// 规则动画页（rules-animation.html）的 13 课文案与演示脚本。
// 所有学习者可见文字集中于此；run(s) 只调用页面注入的舞台接口 s，不碰 DOM。
// s.say(i) 为异步：高亮第 i 条讲义并等待配音读完（无配音时立即返回）。

// 初始局面：与页面舞台共用的摆盘字符串。
export const START = (() => {
  const b = 'RNBQKBNR';
  const o = [];
  const F = 'abcdefgh';
  for (let i = 0; i < 8; i++) o.push('w' + b[i] + F[i] + 1, 'wP' + F[i] + 2, 'bP' + F[i] + 7, 'b' + b[i] + F[i] + 8);
  return o.join(' ');
})();

export const CH = [
  {
    title: '棋盘与军阵',
    latin: 'Tabula',
    motto: '六十四格，三十二子',
    points: [
      '棋盘八横八纵，共六十四格，深浅相间。摆盘时，每位棋手右手边的角格必须是浅色。',
      '双方各有十六个子：一王、一后、两车、两象、两马、八兵。',
      '后站在与自己同色的格子上：白后占浅格，黑后占深格。',
      '白方先走，此后双方轮流，每次只走一步。',
    ],
    async run(s) {
      await s.setup(START);
      await s.say(0);
      await s.wait(1200);
      s.mark('h1 a8', 'tint');
      await s.wait(4600);
      s.clear();
      await s.say(1);
      await s.wait(600);
      for (const t of 'KQRBNP') {
        s.pulse(s.find(t));
        await s.wait(760);
      }
      await s.wait(900);
      await s.say(2);
      s.mark('d1 d8', 'from');
      s.pulse(['d1', 'd8']);
      await s.wait(4200);
      s.clear();
      await s.say(3);
      await s.wait(900);
      await s.move('e2', 'e4');
      await s.move('e7', 'e5');
      await s.wait(2200);
    },
  },
  {
    title: '兵',
    latin: 'Pedes',
    motto: '最小的子，只进不退',
    points: [
      '兵只能向正前方走，每次一格，永远不能后退。',
      '还停在起始位置的兵，第一步可以选择一次走两格。',
      '兵吃子的方向和走法不同：只吃斜前方一格的子。正前方的子它吃不了，只会被挡住。',
    ],
    async run(s) {
      await s.setup('wPg2 wPd2');
      await s.say(0);
      s.mark('g2', 'from');
      s.mark('g3', 'dot');
      await s.wait(1900);
      s.clear();
      await s.move('g2', 'g3');
      s.mark('g3', 'from');
      s.mark('g4', 'dot');
      await s.wait(1100);
      s.clear();
      await s.move('g3', 'g4');
      await s.wait(1000);
      await s.say(1);
      s.mark('d2', 'from');
      s.mark('d3 d4', 'dot', 160);
      await s.wait(3000);
      s.clear();
      await s.move('d2', 'd4');
      await s.wait(1300);
      await s.say(2);
      await s.add('bPd5 bNe5');
      s.mark('d4', 'from');
      s.mark('d5', 'block');
      await s.wait(1500);
      s.mark('e5', 'cap');
      s.path('d4 e5');
      await s.wait(3600);
      s.clear();
      await s.move('d4', 'e5');
      await s.wait(2400);
    },
  },
  {
    title: '车',
    latin: 'Turris',
    motto: '直来直去的石塔',
    points: [
      '车沿横线和竖线走，想走几格就走几格。',
      '它不能越过任何棋子。路上遇到对方的子，可以吃掉它并停在那一格；遇到己方的子，只能停在它前面。',
    ],
    async run(s) {
      await s.setup('wRd4');
      await s.say(0);
      s.reach('d4');
      await s.wait(3000);
      s.clear();
      await s.move('d4', 'd8');
      s.reach('d8');
      await s.wait(1300);
      s.clear();
      await s.move('d8', 'h8');
      await s.wait(700);
      await s.say(1);
      await s.add('bBh3 wPc8');
      s.reach('h8');
      s.mark('c8', 'block');
      await s.wait(5200);
      s.clear();
      await s.move('h8', 'h3');
      await s.wait(2400);
    },
  },
  {
    title: '象',
    latin: 'Episcopus',
    motto: '一生只走一种颜色',
    points: [
      '象只走斜线，格数不限，同样不能越过别的棋子。',
      '因为只走斜线，每只象永远留在同一种颜色的格子上。开局时你有一只深格象、一只浅格象。',
    ],
    async run(s) {
      await s.setup('wBc1 wBf1');
      await s.say(0);
      s.reach('c1');
      await s.wait(2800);
      s.clear();
      await s.move('c1', 'g5');
      s.reach('g5');
      await s.wait(1400);
      s.clear();
      await s.move('g5', 'd8');
      await s.wait(800);
      await s.say(1);
      s.mark(s.colorSquares(0), 'tint');
      s.pulse(['d8']);
      await s.wait(3200);
      s.clear();
      s.mark(s.colorSquares(1), 'tint');
      s.pulse(['f1']);
      await s.wait(2600);
      s.clear();
      await s.add('bRc4');
      s.reach('f1');
      await s.wait(1800);
      s.clear();
      await s.move('f1', 'c4');
      await s.wait(2200);
    },
  },
  {
    title: '马',
    latin: 'Eques',
    motto: '唯一会跳的子',
    points: [
      '马走「日」字：先直走两格，再横拐一格，落点像字母 L 的另一端。',
      '它是唯一能跳过其他棋子的子，中间隔着谁都不要紧。',
      '每跳一步，马脚下格子的颜色一定会变。',
    ],
    async run(s) {
      await s.setup('wNd4');
      await s.say(0);
      s.mark('d4', 'from');
      s.path('d4 d6 e6');
      await s.wait(1700);
      s.reach('d4');
      await s.wait(3000);
      s.clear();
      await s.move('d4', 'e6');
      await s.wait(1200);
      await s.say(1);
      await s.setup('wNg1 wRh1 wBf1 wKe1 wPe2 wPf2 wPg2 wPh2');
      s.reach('g1');
      s.path('g1 g3 f3');
      await s.wait(3200);
      s.clear();
      await s.move('g1', 'f3');
      await s.wait(1400);
      await s.say(2);
      s.mark('f3', 'tint');
      await s.wait(1500);
      s.clear();
      await s.move('f3', 'e5');
      s.mark('e5', 'tint');
      await s.wait(1500);
      s.clear();
      await s.move('e5', 'g6');
      s.mark('g6', 'tint');
      await s.wait(2000);
    },
  },
  {
    title: '后',
    latin: 'Regina',
    motto: '棋盘上最强的力量',
    points: [
      '后把车和象的走法合在一起：横、竖、斜八个方向，格数不限。',
      '她是最强的子，但仍然不能越子，也不能像马那样跳。',
    ],
    async run(s) {
      await s.setup('wQd4');
      await s.say(0);
      await s.wait(500);
      s.reach('d4');
      await s.wait(3800);
      s.clear();
      await s.move('d4', 'h8');
      await s.wait(300);
      await s.move('h8', 'h3');
      await s.wait(600);
      await s.say(1);
      await s.add('bRe6 wPf3 bNg4');
      s.reach('h3');
      s.mark('f3', 'block');
      await s.wait(4600);
      s.clear();
      await s.move('h3', 'g4');
      await s.wait(2400);
    },
  },
  {
    title: '王',
    latin: 'Rex',
    motto: '走得最慢，却最要紧',
    points: [
      '王可以朝任意方向走，但每次只走一格。',
      '王不能走进被对方攻击的格子，两只王也不能紧挨在一起。',
      '移动己方其他棋子时，也不能把自己的王暴露在攻击下。图中白象移开就会露王，因此不能走。',
      '王永远不会被吃掉。谁的王被将死，谁就输掉这盘棋；棋手也可以随时认输结束对局。',
    ],
    async run(s) {
      await s.setup('wKe4');
      await s.say(0);
      s.reach('e4');
      await s.wait(2600);
      s.clear();
      await s.move('e4', 'e5');
      await s.wait(600);
      await s.say(1);
      await s.add('bRa6');
      s.path('a6 h6', 'red');
      await s.wait(800);
      s.mark('d6 e6 f6', 'danger', 90);
      s.mark('d5 f5 d4 e4 f4', 'dot', 60);
      s.mark('e5', 'from');
      await s.wait(3200);
      s.clear();
      await s.move('e5', 'd4');
      await s.wait(600);
      await s.setup('wKd4 bKd6');
      s.mark('c5 d5 e5', 'danger', 80);
      s.mark('d4', 'from');
      s.note('两只王不能紧挨在一起');
      await s.wait(3200);
      await s.say(2);
      await s.setup('wKe1 wBe3 bRe8 bKg8');
      s.path('e8 e1', 'red');
      await s.wait(800);
      s.mark('e3', 'block');
      s.note('白象移开就会暴露白王，不能走');
      await s.wait(1400);
      s.flag('e3', 'deny');
      await s.wait(2800);
      s.clear();
      await s.say(3);
      s.pulse(['e1']);
      await s.wait(4200);
    },
  },
  {
    title: '王车易位',
    latin: 'Arx',
    motto: '一步棋，动两个子',
    long: true,
    points: [
      '易位时，王朝车的方向走两格，车越过王，落在王的另一侧。往王翼是短易位，往后翼是长易位。',
      '条件：王和那只车都还没走过，两者之间没有任何棋子。',
      '王正被将军、或王经过和到达的格子受攻击时不能易位；但仅车或车经过的格受攻击，仍可易位。',
    ],
    async run(s) {
      const home = 'wKe1 wRa1 wRh1 wPa2 wPb2 wPc2 wPf2 wPg2 wPh2 bKe8';
      await s.setup(home);
      await s.say(0);
      s.mark('e1 h1', 'from');
      s.path('e1 g1');
      await s.wait(2600);
      s.clear();
      s.note('短易位');
      await s.both(['e1', 'g1'], ['h1', 'f1']);
      await s.wait(2000);
      await s.setup(home);
      s.mark('e1 a1', 'from');
      s.path('e1 c1');
      await s.wait(1500);
      s.clear();
      s.note('长易位');
      await s.both(['e1', 'c1'], ['a1', 'd1']);
      await s.wait(2000);
      await s.setup(home);
      await s.say(1);
      s.mark('f1 g1', 'dot', 120);
      s.mark('b1 c1 d1', 'dot', 120);
      s.pulse(['e1', 'a1', 'h1']);
      await s.wait(4400);
      await s.say(2);
      await s.setup('wKe1 wRa1 wRh1 wPa2 wPb2 wPc2 wPg2 wPh2 bKe8 bRf8');
      s.path('f8 f1', 'red');
      await s.wait(800);
      s.mark('f1', 'danger');
      s.note('王要经过 f1，这一格被黑车攻击');
      await s.wait(2000);
      s.flag('e1', 'deny');
      await s.wait(2200);
      await s.setup('wKe1 wRa1 wPa2 wPc2 wPf2 wPg2 wPh2 bKe8 bRb8');
      s.path('b8 b1', 'red');
      s.mark('b1', 'danger');
      s.note('仅车经过的 b1 受攻击，仍可长易位');
      await s.wait(2000);
      await s.both(['e1', 'c1'], ['a1', 'd1']);
      await s.wait(2400);
    },
  },
  {
    title: '吃过路兵',
    latin: 'In Transitu',
    motto: '只有一步的机会',
    long: true,
    points: [
      '对方的兵从起始位置一次走两格，正好停在你的兵旁边。',
      '这时你可以把它当成只走了一格来吃：你的兵斜进到它身后的空格，那只兵被拿掉。',
      '这个机会只在紧接着的下一步有效，错过就不能再吃。',
    ],
    async run(s) {
      await s.setup('wPe5 bPd7 wKg1 bKg8');
      await s.say(0);
      s.mark('d7', 'from');
      s.mark('d6 d5', 'dot', 160);
      await s.wait(2600);
      s.clear();
      await s.move('d7', 'd5');
      s.mark('d5 e5', 'from');
      await s.wait(2000);
      s.clear();
      await s.say(1);
      s.mark('d6', 'tint');
      s.mark('d5', 'cap');
      s.path('e5 d6');
      await s.wait(4400);
      s.clear();
      await s.move('e5', 'd6', { capture: 'd5' });
      await s.wait(1500);
      await s.say(2);
      s.note('只能在对方走完两格后的下一步吃');
      await s.wait(4200);
    },
  },
  {
    title: '升变',
    latin: 'Promotio',
    motto: '走到尽头的兵会变身',
    points: [
      '兵走到或吃子到达对方底线，必须立刻变成后、车、象或马（不能变王或留作兵），新棋子当步立即生效。',
      '绝大多数时候选后，因为她最强。偶尔选马或别的子，是为了一步特别的好棋。',
      '升变不看原来有几个子，棋盘上可以同时有两个甚至更多的后。',
    ],
    async run(s) {
      await s.setup('wPe7 wKg2 bKb3');
      await s.say(0);
      s.mark('e7', 'from');
      s.mark('e8', 'dot');
      await s.wait(2600);
      s.clear();
      await s.move('e7', 'e8');
      await s.wait(300);
      for (const [t, n] of [
        ['N', '马'],
        ['B', '象'],
        ['R', '车'],
        ['Q', '后'],
      ]) {
        s.morph('e8', t);
        s.note('升变为' + n);
        await s.wait(t === 'Q' ? 600 : 1100);
      }
      await s.say(1);
      s.sparkle('e8');
      await s.wait(1200);
      s.reach('e8');
      await s.wait(3600);
      s.clear();
      await s.say(2);
      await s.add('wPa7 bRb8');
      s.mark('a7', 'from');
      s.mark('b8', 'cap');
      await s.wait(1200);
      s.clear();
      await s.move('a7', 'b8');
      s.morph('b8', 'Q');
      s.sparkle('b8');
      s.flag('b3', 'check');
      s.path('b8 b3', 'red');
      s.note('吃子到底线同样升变，并立即将军');
      await s.wait(3800);
      s.flag('b3', 'check', false);
    },
  },
  {
    title: '将军与将死',
    latin: 'Scaccus Mattus',
    motto: '棋局在这里结束',
    long: true,
    points: [
      '王受到攻击，叫「将军」。被将军的一方必须马上化解，不能置之不理。',
      '化解只有三种办法：把王走开，用别的子挡住攻击路线，或者吃掉进攻的子。',
      '三种办法都行不通，就是「将死」，棋局结束。',
    ],
    async run(s) {
      await s.setup('wKg1 wRa1 wPf2 wPg2 wPh2 bKe8 bNg8 bBb4');
      await s.say(0);
      await s.wait(700);
      await s.move('a1', 'e1');
      s.flag('e8', 'check');
      s.path('e1 e8', 'red');
      s.note('将军');
      await s.wait(3600);
      s.clear();
      await s.say(1);
      s.note('一、把王走开');
      s.mark('d8 d7 f8 f7', 'dot', 90);
      await s.wait(2600);
      s.clear();
      s.note('二、挡住攻击路线');
      s.path('g8 g7 e7');
      s.mark('e7', 'tint');
      await s.wait(2600);
      s.clear();
      s.note('三、吃掉进攻的子');
      s.path('b4 e1');
      s.mark('e1', 'cap');
      await s.wait(2400);
      s.clear();
      await s.move('b4', 'e1');
      s.flag('e8', 'check', false);
      await s.wait(1600);
      await s.say(2);
      await s.setup('bKg8 bPf7 bPg7 bPh7 wRd1 wKg1 wPf2 wPg2 wPh2');
      await s.wait(500);
      await s.move('d1', 'd8');
      s.flag('g8', 'check');
      s.path('d8 g8', 'red');
      await s.wait(1100);
      s.mark('f8 h8', 'danger', 120);
      s.mark('f7 g7 h7', 'block', 90);
      s.note('走不开，挡不住，也吃不掉');
      await s.wait(3600);
      s.flag('g8', 'check', false);
      s.flag('g8', 'fallen');
      await s.wait(900);
      s.stamp('将死', 'Scaccus Mattus');
      await s.wait(3400);
    },
  },
  {
    title: '和棋',
    latin: 'Pax',
    motto: '没有赢家的结局',
    points: [
      '逼和：轮到一方走棋，他的王没有被将军，却没有任何合乎规则的走法，这盘棋判和。',
      '死局（子力不足）：任何合法走法都无法将死对方，如仅剩双王，或王对王加单象、单马，立即判和。',
      '双方各走至少一步后可协议和棋；同一局面出现三次或连续五十回合无吃子无走兵可申请和棋，达五次或七十五回合自动判和（将死优先）。',
    ],
    async run(s) {
      await s.setup('bKa8 wQc2 wKe5');
      await s.say(0);
      await s.wait(1200);
      await s.move('c2', 'c7');
      s.note('轮到黑方走');
      await s.wait(1300);
      s.mark('a7 b7 b8', 'danger', 140);
      await s.wait(1500);
      s.note('黑王没有被将军，却无路可走');
      await s.wait(3400);
      s.stamp('逼和', 'Pax');
      await s.wait(3000);
      await s.say(1);
      await s.setup('wKe4 bKe6');
      s.pulse(['e4', 'e6']);
      await s.wait(2200);
      await s.add('wBc4');
      s.note('王加单象也无法将死');
      s.pulse(['c4', 'e4', 'e6']);
      await s.wait(2800);
      s.clear();
      await s.say(2);
      s.stamp('和棋', 'Pax');
      await s.wait(5200);
    },
  },
  {
    title: '一局棋',
    latin: 'Ludus',
    motto: '把所有规则串起来',
    points: [
      '规则就这么多。看一盘只下了四个回合的棋。',
      '白方的后与象同时瞄准 f7，那是黑王身旁最薄弱的一格。黑方没有看出威胁。',
      '后吃 f7，将死。记住：保护好你的王，每走一步前，先看对手想做什么。',
    ],
    async run(s) {
      await s.setup(START, 26);
      await s.say(0);
      await s.wait(1200);
      await s.move('e2', 'e4');
      await s.move('e7', 'e5');
      await s.move('d1', 'h5');
      await s.move('b8', 'c6');
      await s.say(1);
      await s.move('f1', 'c4');
      s.path('h5 f7', 'red');
      s.path('c4 f7', 'red');
      s.mark('f7', 'danger');
      await s.wait(3800);
      s.clear();
      await s.move('g8', 'f6');
      await s.wait(900);
      await s.say(2);
      await s.move('h5', 'f7');
      s.flag('e8', 'check');
      s.path('c4 f7');
      s.mark('d8 f8 d7', 'block', 90);
      s.mark('e7', 'danger');
      await s.wait(3000);
      s.flag('e8', 'check', false);
      s.flag('e8', 'fallen');
      await s.wait(800);
      s.stamp('将死', 'Finis');
      await s.wait(5000);
    },
  },
];

// 每节规则动画对应的主站实战练习入口（规则动画页独用，嵌入式预览时隐藏）。
export const CHAPTER_PRACTICE = [
  { lessonId: 'board-basics', href: './?lesson=board-basics', label: '去练「认识棋盘」' },
  { lessonId: 'pawn-forward', href: './?lesson=pawn-forward', label: '去练「认识兵的前进」' },
  { lessonId: 'rook-vertical', href: './?lesson=rook-vertical', label: '去练「认识车的走法」' },
  { lessonId: 'bishop-diagonal', href: './?lesson=bishop-diagonal', label: '去练「认识象的走法」' },
  { lessonId: 'knight-jump', href: './?lesson=knight-jump', label: '去练「认识马的走法」' },
  { lessonId: 'queen-movement', href: './?lesson=queen-movement', label: '去练「认识后的走法」' },
  { lessonId: 'king-step', href: './?lesson=king-step', label: '去练「认识王的走法」' },
  { lessonId: 'castle-intro', href: './?lesson=castle-intro', label: '去练「王车易位」' },
  { lessonId: 'en-passant', href: './?lesson=en-passant', label: '去练「吃过路兵」' },
  { lessonId: 'promotion', href: './?lesson=promotion', label: '去练「兵升变」' },
  { lessonId: 'king-safety-check', href: './?lesson=king-safety-check', label: '去练「将军时保护国王」' },
  { lessonId: 'threefold-repeat', href: './?lesson=threefold-repeat', label: '去练「三次重复和棋」' },
  { lessonId: null, href: './#practice', label: '去和电脑下一盘' },
];
