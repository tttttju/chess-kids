// Interactive storybook famous-game micro-lessons (W5-B).
// Pure chess & session logic: delegates rules to RulesGame, goal checks/solver
// to lesson.js, and board visual cues to causal.js. No DOM state.
import { pieces } from './courses.js';
import { RulesGame } from './rules.js';
import { attempt, clueSquares, demonstration, errorMessage, movableSquares } from './lesson.js';
import { deriveLessonCausal, deriveStuckPieceCausal } from './causal.js';
import { text } from './text.js';

export const STORIES = Object.freeze([
  Object.freeze({
    id: 'scholars-defense',
    title: '四步陷阱与巧解',
    subtitle: '识破开局偷袭，淡定反守为攻',
    era: '经典开局陷阱',
    piece: 'q',
    summary: '黑棋开局就把王后冲出来，想四步将死白王。跟着豆豆三步拆招：先挡住杀招、再赶走黑后，最后跳马反击！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'sd-1',
        title: '第一幕 · 识破偷袭',
        narration: '黑后和黑象一起盯住了薄弱的 f2 格！别慌，用一个小兵就能既堵住斜线、又把黑后赶跑。',
        instruction: '把 g2 格的白兵向前推一步到 g3，挡住黑后的进攻路线。',
        afterNote: '稳住了！黑后如果贸然吃 e4，会被白马 c3 反吃掉，只好灰溜溜后退。',
        fen: 'rnb1k1nr/pppp1ppp/8/2b1p3/2B1P2q/2N5/PPPP1PPP/R1BQK1NR w KQkq - 4 4',
        goal: Object.freeze({ type: 'reach', square: 'g3', piece: 'p' }),
        hintText: '看看 h4 上的黑后正沿着斜线瞄准 f2，把 g2 小兵推上去挡住它！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'h4', to: 'f2', tone: 'danger', dashed: true }),
            Object.freeze({ from: 'c5', to: 'f2', tone: 'danger', dashed: true }),
            Object.freeze({ from: 'g2', to: 'g3', tone: 'guide' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'f2', tone: 'danger' }),
            Object.freeze({ square: 'g3', tone: 'tactic' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'g3', to: 'h4', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'g3', tone: 'tactic' }),
            Object.freeze({ square: 'h4', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'sd-2',
        title: '第二幕 · 稳稳护住 f2',
        narration: '黑后退到 f6 还不死心，沿着 f 竖线继续瞄准 f2！请出底线上的白马，顺势出子又防守。',
        instruction: '把 g1 格的白马跳到 f3，封住 f 竖线的威胁。',
        afterNote: '攻守兼备！白马既保护了 f2，又控制了中心，下一步就能安心易位。',
        fen: 'rnb1k1nr/pppp1ppp/5q2/2b1p3/2B1P3/2N3P1/PPPP1P1P/R1BQK1NR w KQkq - 1 5',
        goal: Object.freeze({ type: 'reach', square: 'f3', piece: 'n' }),
        hintText: '把还在底线的 g1 白马跳到 f3，挡在黑后和 f2 之间。',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'f6', to: 'f2', tone: 'danger', dashed: true }),
            Object.freeze({ from: 'g1', to: 'f3', tone: 'guide' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'f2', tone: 'danger' }),
            Object.freeze({ square: 'f3', tone: 'tactic' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'f3', to: 'e5', tone: 'tactic' }),
            Object.freeze({ from: 'f3', to: 'd4', tone: 'guide' }),
          ]),
          squares: Object.freeze([Object.freeze({ square: 'f3', tone: 'tactic' })]),
        }),
      }),
      Object.freeze({
        id: 'sd-3',
        title: '第三幕 · 跳马捉双反击',
        narration: '黑后东奔西跑却忘了回防家里，白马已经冲到 d5！现在找一步绝妙捉双，同时盯住黑王和黑车。',
        instruction: '跳起白马安全吃掉 c7 兵，形成将王捉车的大捉双！',
        afterNote: '漂亮反击！早早乱冲王后反而露出大破绽，白棋稳稳赢下一辆城堡。',
        fen: 'rnb1k1nr/ppp2ppp/3p2q1/2bNp3/2B1P3/5NP1/PPPP1P1P/R1BQK2R w KQkq - 2 7',
        goal: Object.freeze({ type: 'tactic', kind: 'fork' }),
        hintText: 'd5 的白马跳到 c7，能同时攻击 e8 的黑王和角落 a8 的黑车！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'd5', to: 'c7', tone: 'guide' }),
            Object.freeze({ from: 'c7', to: 'e8', tone: 'tactic', dashed: true }),
            Object.freeze({ from: 'c7', to: 'a8', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'c7', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
            Object.freeze({ square: 'a8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'c7', to: 'e8', tone: 'tactic' }),
            Object.freeze({ from: 'c7', to: 'a8', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'c7', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'tactic' }),
            Object.freeze({ square: 'a8', tone: 'tactic' }),
          ]),
        }),
      }),
    ]),
  }),

  Object.freeze({
    id: 'opera-game',
    title: '歌剧院的华丽一击',
    subtitle: '1858 年巴黎歌剧院名局：长易位、弃后、底线将死',
    era: '1858 · 保罗·莫菲',
    piece: 'r',
    summary: '1858 年巴黎歌剧院里，莫菲在悠扬乐声中走出传世名局：长易位亮出城堡，再华丽弃后，最后车象合力将死！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'og-1',
        title: '第一幕 · 长易位亮出城堡',
        narration: '白象已经把黑马钉在黑王面前！莫菲决定做长易位，既藏好白王，又把城堡瞬间送到中路 d1。',
        instruction: '把 e1 白王向左走两格到 c1，完成王车长易位！',
        afterNote: '一举两得！长易位让白王安全入堡，白车还立刻对准了被牵制的 d7 格。',
        fen: 'r3kb1r/p2nqppp/5n2/1B2p1B1/4P3/1Q6/PPP2PPP/R3K2R w KQkq - 2 12',
        goal: Object.freeze({ type: 'reach', square: 'c1', piece: 'k' }),
        hintText: '点 e1 的白王，再点向左两格的 c1，白车就会自动跳到 d1！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'e1', to: 'c1', tone: 'guide' }),
            Object.freeze({ from: 'a1', to: 'd1', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'c1', tone: 'tactic' }),
            Object.freeze({ square: 'd7', tone: 'pin' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'd1', to: 'd7', tone: 'tactic' }),
            Object.freeze({ from: 'b5', to: 'd7', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'd1', tone: 'tactic' }),
            Object.freeze({ square: 'd7', tone: 'pin' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'og-2',
        title: '第二幕 · 吃子打开中路',
        narration: '黑车死死守在 d7，挡着白车通往底线的路。用 b5 的白象果断吃掉 d7 黑车将军！',
        instruction: '用 b5 白象吃掉 d7 黑车，把黑马引到 d7 并打开通道。',
        afterNote: '好气魄！黑马被迫吃回 d7，白车依然牢牢占着 d 竖线准备总攻。',
        fen: '4kb1r/p2r1ppp/4qn2/1B2p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 2 15',
        goal: Object.freeze({ type: 'reach', square: 'd7', piece: 'b' }),
        hintText: '用 b5 上的白象斜着吃掉 d7 格的黑车！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'b5', to: 'd7', tone: 'guide' }),
            Object.freeze({ from: 'd1', to: 'd7', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'd7', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'd7', to: 'e8', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'd7', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'og-3',
        title: '第三幕 · 华丽弃后底线杀',
        narration: '最激动人心的瞬间来了！黑马挡在 d7，只要用白后在 b8 华丽弃后将军，黑马离开后白车就能底线将死！',
        instruction: '先走白后 b8 将军弃后，等黑马吃后，再用白车 d8 完成将死！',
        afterNote: '歌剧院全场鼓掌！这就是国际象棋史上最著名的「歌剧院将死」：白车与白象默契绝杀！',
        fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16',
        goal: Object.freeze({ type: 'endgame-win', target: 'checkmate', maxMoves: 2 }),
        hintText: '第一步把白后从 b3 冲到 b8 将军，逼黑马离开 d7；第二步把白车推到 d8 将死！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'b3', to: 'b8', tone: 'guide' }),
            Object.freeze({ from: 'd1', to: 'd8', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'b8', tone: 'tactic' }),
            Object.freeze({ square: 'd8', tone: 'tactic' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'd8', to: 'e8', tone: 'tactic' }),
            Object.freeze({ from: 'g5', to: 'd8', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'd8', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
          ]),
        }),
      }),
    ]),
  }),

  Object.freeze({
    id: 'pawn-marathon',
    title: '小兵的万里长征',
    subtitle: '突破防线冲上第 8 横排，华丽变身王后',
    era: '残局升变名局',
    piece: 'p',
    summary: '小小的兵虽然一步只能走一格，只要找准时机斜吃突破，冲到底线就能变身强大的王后，一举锁定胜局！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'pm-1',
        title: '第一幕 · 斜吃破封锁',
        narration: '白兵一路冲到 e6，正前方却被 e7 黑兵死死堵住。仔细看斜前方，有没有能安全突破的缺口？',
        instruction: '用 e6 白兵斜着安全吃掉 d7 黑兵，打开通往底线的道路！',
        afterNote: '巧借斜吃绕开路障！现在前面再也没有人挡着小兵了。',
        fen: 'k7/3pp3/4P3/4K3/8/8/8/8 w - - 0 1',
        goal: Object.freeze({ type: 'safe-capture' }),
        hintText: '直走被 e7 挡住了，试试让 e6 白兵斜向前吃掉 d7 黑兵！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([Object.freeze({ from: 'e6', to: 'd7', tone: 'guide' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'e7', tone: 'block' }),
            Object.freeze({ square: 'd7', tone: 'tactic' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'd7', to: 'd8', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'd7', tone: 'tactic' }),
            Object.freeze({ square: 'd8', tone: 'tactic' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'pm-2',
        title: '第二幕 · 登顶变身王后',
        narration: '黑王拼命追回 b7，还是慢了一步！离第 8 横排只差最后一步，小兵要迎来高光时刻啦。',
        instruction: '把 d7 白兵推到 d8，在弹窗里选择升变成「后」！',
        afterNote: '万里长征修成正果！勇敢的小兵光荣加冕为新王后！',
        fen: '8/1k1Pp3/8/4K3/8/8/8/8 w - - 1 2',
        goal: Object.freeze({ type: 'promote', piece: 'q' }),
        hintText: '把 d7 格的小兵向前走到 d8 格，并选择变身成王后！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([Object.freeze({ from: 'd7', to: 'd8', tone: 'guide' })]),
          squares: Object.freeze([Object.freeze({ square: 'd8', tone: 'tactic' })]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([]),
          squares: Object.freeze([Object.freeze({ square: 'd8', tone: 'tactic' })]),
        }),
      }),
      Object.freeze({
        id: 'pm-3',
        title: '第三幕 · 新王后一击制胜',
        narration: '白王已经赶到 c6 牢牢封住黑王向右的退路。现在轮到刚变身的新王后登场收官！',
        instruction: '移动 d8 白后，配合 c6 白王一步将死 a6 黑王！',
        afterNote: '小兵变王后，王后定乾坤！这就是每个小兵心里藏着的梦想。',
        fen: '3Q4/8/k1K5/8/8/8/8/8 w - - 2 3',
        goal: Object.freeze({ type: 'checkmate' }),
        hintText: '把白后走到有白王保护的 b6 格贴身将军，或者飞到 a8 沿边线将死！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'd8', to: 'b6', tone: 'guide' }),
            Object.freeze({ from: 'c6', to: 'b6', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'b6', tone: 'tactic' }),
            Object.freeze({ square: 'a6', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'c6', to: 'b6', tone: 'tactic' })]),
          squares: Object.freeze([Object.freeze({ square: 'a6', tone: 'danger' })]),
        }),
      }),
    ]),
  }),

  Object.freeze({
    id: 'twin-rooks-wall',
    title: '双车接力筑高墙',
    subtitle: '两辆城堡轮流切线，把孤王稳稳赶到边线',
    era: '经典残局战法',
    piece: 'r',
    summary: '双车推土机是最有节奏感的团队配合：一辆车守住横排当高墙，另一辆车越过去将军，一步一步把黑王请到边线！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'tr-1',
        title: '第一幕 · 筑起第一道墙',
        narration: 'a5 的白车已经把第 5 横排封成了高墙，黑王退不下来。现在让 b4 白车接力向前将军！',
        instruction: '把 b4 白车推到 b6 将军，逼黑王退向第 7 横排。',
        afterNote: '推土机启动啦！第 5 横排被封死，黑王只好乖乖往后退。',
        fen: '8/8/4k3/R7/1R6/8/8/K7 w - - 0 1',
        goal: Object.freeze({ type: 'reach', square: 'b6', piece: 'r' }),
        hintText: 'a5 白车守住第 5 排，把 b4 白车推到第 6 排的 b6 格将军！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'a5', to: 'h5', tone: 'block', dashed: true }),
            Object.freeze({ from: 'b4', to: 'b6', tone: 'guide' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'b6', tone: 'tactic' }),
            Object.freeze({ square: 'e6', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'b6', to: 'e6', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'b6', tone: 'tactic' }),
            Object.freeze({ square: 'e6', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'tr-2',
        title: '第二幕 · 接力再推一格',
        narration: '轮到 b6 白车当高墙，a5 白车可以越过它继续向前！两辆城堡就像交替迈步的巨人。',
        instruction: '把 a5 白车推到 a7 将军，把黑王赶上最后一道边线！',
        afterNote: '配合太默契了！黑王已经被逼到第 8 横排，退无可退。',
        fen: '8/3k4/1R6/R7/8/8/8/K7 w - - 1 2',
        goal: Object.freeze({ type: 'reach', square: 'a7', piece: 'r' }),
        hintText: '现在 b6 白车封住了第 6 排，把后方的 a5 白车推到 a7 将军！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'b6', to: 'h6', tone: 'block', dashed: true }),
            Object.freeze({ from: 'a5', to: 'a7', tone: 'guide' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'a7', tone: 'tactic' }),
            Object.freeze({ square: 'd7', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'a7', to: 'd7', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'a7', tone: 'tactic' }),
            Object.freeze({ square: 'd7', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'tr-3',
        title: '第三幕 · 边线封顶将死',
        narration: 'a7 白车像铁门一样锁住第 7 横排！最后一棒交给 b6 白车，登上第 8 横排完成将死！',
        instruction: '把 b6 白车推到 b8，完成经典的双车推土机将死！',
        afterNote: '完美收官！记住这个口诀：一辆封排当高墙，一辆前进把王将！',
        fen: '4k3/R7/1R6/8/8/8/8/K7 w - - 2 3',
        goal: Object.freeze({ type: 'checkmate' }),
        hintText: 'a7 已经封住了第 7 排，把 b6 白车推到第 8 排的 b8 格就将死了！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'a7', to: 'h7', tone: 'block', dashed: true }),
            Object.freeze({ from: 'b6', to: 'b8', tone: 'guide' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'b8', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'b8', to: 'e8', tone: 'tactic' }),
            Object.freeze({ from: 'a7', to: 'h7', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'b8', tone: 'tactic' }),
            Object.freeze({ square: 'e8', tone: 'danger' }),
          ]),
        }),
      }),
    ]),
  }),

  Object.freeze({
    id: 'miracle-knight',
    title: '跳进角落的奇迹小马',
    subtitle: '弃后围城再跃马，上演经典角落闷杀',
    era: '古典闷杀名局',
    piece: 'n',
    summary: '大家都以为国王躲进角落最安全，可一旦被自家棋子围得水泄不通，只有会跳日字的小马能飞越人墙完成奇迹闷杀！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'mk-1',
        title: '第一幕 · 双将逼进角落',
        narration: '白后藏在白马身后盯着黑王！让白马一跃跳向 h6，白马和白后就会同时将军，逼黑王钻进死角 h8。',
        instruction: '把 f7 白马跳到 h6，发动精彩的双重将军！',
        afterNote: '双将威力无穷！黑棋吃不掉两枚将军的棋子，黑王只能躲进角落 h8。',
        fen: 'r4rk1/pp3Npp/8/8/8/1Q6/PP4PP/6K1 w - - 0 1',
        goal: Object.freeze({ type: 'reach', square: 'h6', piece: 'n' }),
        hintText: '把 f7 白马跳到 h6，既自己将军，又露出身后 b3 白后的斜线将军！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'f7', to: 'h6', tone: 'guide' }),
            Object.freeze({ from: 'b3', to: 'g8', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'h6', tone: 'tactic' }),
            Object.freeze({ square: 'g8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'h6', to: 'g8', tone: 'tactic' }),
            Object.freeze({ from: 'b3', to: 'g8', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'h6', tone: 'tactic' }),
            Object.freeze({ square: 'g8', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'mk-2',
        title: '第二幕 · 弃后堵死退路',
        narration:
          '黑王缩在 h8，旁边只剩 g8 一个出口！大胆把白后送到 g8 将军，因为白马护着 g8，黑王不敢吃，只能让黑车来堵门！',
        instruction: '把 b3 白后冲到 g8 将军，上演惊艳的弃后魔术！',
        afterNote: '黑车被迫走到 g8 吃后，反而亲手把自家黑王关进了密不透风的小屋！',
        fen: 'r4r1k/pp4pp/7N/8/8/1Q6/PP4PP/6K1 w - - 1 2',
        goal: Object.freeze({ type: 'reach', square: 'g8', piece: 'q' }),
        hintText: '沿斜线把 b3 白后直接冲到 g8 将军，h6 白马会保护它不让黑王吃！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'b3', to: 'g8', tone: 'guide' }),
            Object.freeze({ from: 'h6', to: 'g8', tone: 'tactic', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'g8', tone: 'tactic' }),
            Object.freeze({ square: 'h8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'g8', to: 'h8', tone: 'tactic' }),
            Object.freeze({ from: 'h6', to: 'g8', tone: 'tactic' }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'g8', tone: 'tactic' }),
            Object.freeze({ square: 'h8', tone: 'danger' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'mk-3',
        title: '第三幕 · 小马飞跃绝杀',
        narration: '黑王四周被黑车和两个小兵挤得满满当当，一步也动不了！奇迹小马，起飞吧！',
        instruction: '把 h6 白马跳回 f7，越过人墙完成「闷杀」将死！',
        afterNote: '全场惊叹的「闷杀」！小马独自飞越重重阻拦，立下头等大功！',
        fen: 'r5rk/pp4pp/7N/8/8/8/PP4PP/6K1 w - - 0 3',
        goal: Object.freeze({ type: 'checkmate' }),
        hintText: '把 h6 上的白马按日字形跳到 f7，黑王动弹不得也没棋子能吃马！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([Object.freeze({ from: 'h6', to: 'f7', tone: 'guide' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'f7', tone: 'tactic' }),
            Object.freeze({ square: 'h8', tone: 'danger' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'f7', to: 'h8', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'f7', tone: 'tactic' }),
            Object.freeze({ square: 'h8', tone: 'danger' }),
          ]),
        }),
      }),
    ]),
  }),

  Object.freeze({
    id: 'stalemate-magic',
    title: '绝境里的逼和魔术',
    subtitle: '子力落后别放弃，巧造逼和守住半盘',
    era: '残局奇谋',
    piece: 'k',
    summary: '子力落后眼看赢不了？别灰心！只要让对手没被将军却一步也走不了，就能触发神奇的「逼和」守住和棋！',
    chapters: Object.freeze([
      Object.freeze({
        id: 'sm-1',
        title: '第一幕 · 锁住逃跑格',
        narration: '白棋少了一枚象，硬拼肯定赢不了。但黑王和黑象都挤在角落，先推进 h 兵锁住黑王唯一能溜出来的 g7 格！',
        instruction: '把 h5 白兵向前推到 h6，冻住 h7 黑兵并看住 g7 格。',
        afterNote: '妙啊！黑王和角落里的黑象都被冻住啦，只剩 f7 黑兵还能动。',
        fen: '6bk/5p1p/8/p4P1P/Pp6/1P6/8/K7 w - - 0 1',
        goal: Object.freeze({ type: 'reach', square: 'h6', piece: 'p' }),
        hintText: '把最右边的 h5 白兵向前推进一格到 h6，同时卡住 h7 和斜前方的 g7！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([Object.freeze({ from: 'h5', to: 'h6', tone: 'guide' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'h6', tone: 'tactic' }),
            Object.freeze({ square: 'g7', tone: 'block' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([Object.freeze({ from: 'h6', to: 'g7', tone: 'tactic' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'h6', tone: 'tactic' }),
            Object.freeze({ square: 'g7', tone: 'block' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'sm-2',
        title: '第二幕 · 封死最后一格',
        narration: '现在整个棋盘上，黑棋只有 f7 小兵还能迈一步！把 f5 白兵顶上去，看看会发生什么魔术！',
        instruction: '把 f5 白兵推到 f6，让黑棋无路可走触发逼和！',
        afterNote: '逼和魔术成功！黑王没有被将军，所有黑棋却一步都动不了，白棋守住和棋！',
        fen: '6bk/5p1p/7P/p4P2/Pp6/1P6/8/K7 w - - 0 2',
        goal: Object.freeze({ type: 'draw', result: 'stalemate' }),
        hintText: '把 f5 白兵向前推到 f6 挡住 f7 黑兵，黑棋就会彻底动弹不得！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([Object.freeze({ from: 'f5', to: 'f6', tone: 'guide' })]),
          squares: Object.freeze([
            Object.freeze({ square: 'f6', tone: 'tactic' }),
            Object.freeze({ square: 'f7', tone: 'block' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([]),
          squares: Object.freeze([
            Object.freeze({ square: 'f6', tone: 'tactic' }),
            Object.freeze({ square: 'h8', tone: 'pin' }),
          ]),
        }),
      }),
      Object.freeze({
        id: 'sm-3',
        title: '第三幕 · 飞象一钉定乾坤',
        narration: '再来一招更神奇的逼和！黑棋多了一辆强大的黑车，正要大举反攻。你能用白象一招把整支黑军都冻在原地吗？',
        instruction: '把 f4 白象斜走一步到 e5，牵制住 g7 黑车触发逼和！',
        afterNote: '太机智了！黑车被死死钉在黑王面前不能动，白棋靠着逼和绝处逢生！',
        fen: '5b1k/4pPrp/4P2P/8/5B2/8/8/K7 w - - 0 1',
        goal: Object.freeze({ type: 'draw', result: 'stalemate' }),
        hintText: '把 f4 白象移到 e5，沿着斜线把 g7 黑车钉在 h8 黑王前面！',
        hintCausal: Object.freeze({
          kind: 'guide',
          arrows: Object.freeze([
            Object.freeze({ from: 'f4', to: 'e5', tone: 'guide' }),
            Object.freeze({ from: 'e5', to: 'h8', tone: 'block', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'e5', tone: 'tactic' }),
            Object.freeze({ square: 'g7', tone: 'pin' }),
          ]),
        }),
        solvedCausal: Object.freeze({
          kind: 'tactic-success',
          arrows: Object.freeze([
            Object.freeze({ from: 'e5', to: 'g7', tone: 'tactic' }),
            Object.freeze({ from: 'g7', to: 'h8', tone: 'block', dashed: true }),
          ]),
          squares: Object.freeze([
            Object.freeze({ square: 'e5', tone: 'tactic' }),
            Object.freeze({ square: 'g7', tone: 'pin' }),
            Object.freeze({ square: 'h8', tone: 'pin' }),
          ]),
        }),
      }),
    ]),
  }),
]);

export function storyById(id) {
  return STORIES.find((story) => story.id === id) || STORIES[0];
}

// Minimal course adapter so story chapters reuse lesson.js solver, attempt and replay directly.
export function chapterCourse(chapter) {
  const setup = { fen: chapter.fen, goal: chapter.goal };
  return {
    id: chapter.id,
    mode: 'legal',
    practice: setup,
    check: setup,
  };
}

export class StorySession {
  constructor(initialCompleted = []) {
    this.completedStories = new Set(initialCompleted);
    this.story = null;
    this.chapterIndex = 0;
    this.board = null;
    this.selected = null;
    this.moves = [];
    this.solved = false;
    this.hintLevel = 0;
    this.feedback = '';
    this.lastCausal = null;
    this.lastMoveFacts = null;
    this.errors = 0;
    this.open(STORIES[0].id);
  }

  open(storyId) {
    this.story = storyById(storyId);
    this.chapterIndex = 0;
    this.#loadChapter();
    return this.story;
  }

  #loadChapter() {
    const ch = this.chapter;
    this.board = new RulesGame(ch.fen);
    this.moves = [];
    this.solved = false;
    this.hintLevel = 0;
    this.errors = 0;
    this.lastCausal = null;
    this.lastMoveFacts = null;
    const movable = movableSquares(this.board);
    this.selected = movable.length === 1 ? movable[0] : null;
    this.feedback = '';
  }

  get chapter() {
    return this.story.chapters[this.chapterIndex];
  }

  get chapterCount() {
    return this.story.chapters.length;
  }

  get isLastChapter() {
    return this.chapterIndex >= this.story.chapters.length - 1;
  }

  get isStoryComplete() {
    return this.isLastChapter && this.solved;
  }

  get lastMove() {
    const move = this.moves.at(-1);
    return move ? { from: move.from, to: move.to } : null;
  }

  get clueSquares() {
    if (this.solved || this.hintLevel < 1) return [];
    const course = chapterCourse(this.chapter);
    const fromSquares = this.selected ? [this.selected] : movableSquares(this.board);
    const direct = [...new Set(fromSquares.flatMap((sq) => clueSquares(course, this.board, this.chapter.goal, sq)))];
    if (direct.length || !this.selected) return direct;
    // If learner selected a non-solution piece, still highlight true clue destinations on hint.
    return [
      ...new Set(movableSquares(this.board).flatMap((sq) => clueSquares(course, this.board, this.chapter.goal, sq))),
    ];
  }

  get hintText() {
    if (this.solved || this.hintLevel < 1) return '';
    if (this.hintLevel >= 2) {
      return demonstration(chapterCourse(this.chapter), this.board, this.chapter.goal);
    }
    return this.chapter.hintText;
  }

  click(square, promotion) {
    if (this.solved) {
      this.feedback = text.stories.chapterAlreadySolved;
      return { status: 'already-solved' };
    }
    this.lastCausal = null;
    const piece = this.board.pieceAt(square);
    if (piece?.color === 'w') {
      if (this.board.legalMoves(square).length) {
        this.selected = square;
        this.feedback = text.feedback.selected(pieces[piece.type].name);
        return { status: 'selected', square };
      }
      this.feedback = text.feedback.pieceStuck(pieces[piece.type].name);
      this.lastCausal = deriveStuckPieceCausal(this.board, square);
      return { status: 'stuck', square };
    }
    if (!this.selected) {
      this.feedback = text.feedback.pickPiece;
      return { status: 'pick-piece' };
    }

    const from = this.selected;
    const course = chapterCourse(this.chapter);
    const goal = this.chapter.goal;
    const boardBefore = this.board.clone();
    const result = attempt(course, this.board, goal, from, square, promotion);
    if (result.status === 'choose-promotion') return result;

    if (result.status === 'moved' || result.status === 'solved') {
      const { to, promotion: promoted } = result.move;
      this.lastMoveFacts = {
        captured: Boolean(result.move.captured),
        castle: /[kq]/.test(result.move.flags || ''),
        promotion: Boolean(promoted),
        check: /[+#]/.test(result.move.san || ''),
      };
      this.moves = [...this.moves, { from, to, ...(promoted ? { promotion: promoted } : {}) }];
      if (result.reply) {
        this.moves = [
          ...this.moves,
          {
            from: result.reply.from,
            to: result.reply.to,
            ...(result.reply.promotion ? { promotion: result.reply.promotion } : {}),
          },
        ];
      }
      this.selected = null;
      if (result.status === 'moved') {
        this.feedback = text.stories.keepGoing;
        return result;
      }
      this.solved = true;
      this.feedback = this.isLastChapter ? text.stories.storySolved : text.stories.chapterSolved;
      if (this.isLastChapter) this.completedStories.add(this.story.id);
      const derived = deriveLessonCausal({
        boardBefore,
        boardAfter: this.board,
        course,
        goal,
        from,
        to: square,
        promotion,
        result,
      });
      this.lastCausal = derived || this.chapter.solvedCausal || null;
      return result;
    }

    this.errors++;
    this.feedback = errorMessage(course, this.board, from, result);
    this.lastCausal = deriveLessonCausal({
      boardBefore,
      boardAfter: this.board,
      course,
      goal,
      from,
      to: square,
      promotion,
      result,
    });
    return result;
  }

  hint() {
    if (this.solved) return this.hintLevel;
    this.hintLevel = Math.min(2, this.hintLevel + 1);
    this.lastCausal = this.chapter.hintCausal || null;
    return this.hintLevel;
  }

  restartChapter() {
    this.#loadChapter();
    this.feedback = text.stories.chapterRestarted;
  }

  nextChapter() {
    if (this.isLastChapter) return false;
    this.chapterIndex++;
    this.#loadChapter();
    return true;
  }

  goToChapter(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.chapterCount) return false;
    if (index === this.chapterIndex) return true;
    this.chapterIndex = index;
    this.#loadChapter();
    return true;
  }

  nextStoryId() {
    const idx = STORIES.findIndex((item) => item.id === this.story.id);
    const next = STORIES[(idx + 1) % STORIES.length];
    return next.id;
  }
}
