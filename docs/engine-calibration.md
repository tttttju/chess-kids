# 引擎难度与复盘分析标定

运行日期：2026-12-29
chess.js：1.4.0
stockfish：19.0.0
固定随机种子（自研引擎），性能数字仅作参考，不作为 CI 阈值。

## 参数

| 档位 | 深度 | 静态搜索 | 节点上限 | 时间上限(ms) | 随机带宽(分) | 权重随机 |
| --- | --- | --- | --- | --- | --- | --- |
| sprout | 1 | 0 | 600 | 400 | 220 | 是 |
| 1 | 2 | 0 | 3000 | 800 | 80 | 是 |
| 2 | 2 | 1 | 6000 | 1200 | 0 | 否 |
| 3 | 3 | 0 | 20000 | 2000 | 0 | 否 |

## 固定局面结果

| 档位 | 局面 | 类别 | 选择 | 结果 | 节点 | 耗时(ms) | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sprout | start | 合法与终局 | g2g4 | 通过 | 20 | 23.8 | — |
| sprout | checkmate | 合法与终局 | — | 通过 | 0 | 0.2 | — |
| sprout | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| sprout | mate-in-one | 一步将死 | a1a8 | 通过 | 16 | 12.0 | — |
| sprout | no-hang | 不直接送子 | d1d8 | 通过 | 24 | 23.3 | — |
| sprout | check-response | 王安全 | e1f1 | 通过 | 4 | 4.6 | — |
| sprout | promotion-capture | 特殊走法 | e7d8q | 通过 | 11 | 14.7 | — |
| sprout | castling-legal | 特殊走法 | h1h8 | 通过 | 26 | 103.3 | — |
| 1 | start | 合法与终局 | a2a3 | 通过 | 440 | 706.5 | — |
| 1 | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 1 | stalemate | 合法与终局 | — | 通过 | 0 | 0.0 | — |
| 1 | mate-in-one | 一步将死 | a1a8 | 通过 | 152 | 128.7 | — |
| 1 | no-hang | 不直接送子 | d1d8 | 通过 | 349 | 715.6 | — |
| 1 | check-response | 王安全 | e1d2 | 通过 | 72 | 26.5 | — |
| 1 | promotion-capture | 特殊走法 | e7d8q | 通过 | 139 | 94.1 | — |
| 1 | castling-legal | 特殊走法 | a1a8 | 通过 | 320 | 847.3 | — |
| 2 | start | 合法与终局 | b1c3 | 通过 | 860 | 1057.2 | — |
| 2 | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 2 | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 2 | mate-in-one | 一步将死 | a1a8 | 通过 | 312 | 238.6 | — |
| 2 | no-hang | 不直接送子 | d1d8 | 通过 | 576 | 1329.7 | — |
| 2 | free-material | 免费子力 | d1d8 | 通过 | 512 | 1223.3 | — |
| 2 | check-response | 王安全 | e1f1 | 通过 | 165 | 86.5 | — |
| 2 | promotion-capture | 特殊走法 | e7d8q | 通过 | 305 | 235.5 | — |
| 2 | castling-legal | 特殊走法 | a1a8 | 通过 | 384 | 1273.6 | — |
| 3 | start | 合法与终局 | g1f3 | 通过 | 1536 | 2036.3 | — |
| 3 | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 3 | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 3 | mate-in-one | 一步将死 | a1a8 | 通过 | 1506 | 967.4 | — |
| 3 | no-hang | 不直接送子 | d1d8 | 通过 | 1536 | 2084.6 | — |
| 3 | free-material | 免费子力 | d1d8 | 通过 | 1792 | 2008.0 | — |
| 3 | check-response | 王安全 | e1f2 | 通过 | 329 | 195.7 | — |
| 3 | promotion-capture | 特殊走法 | e7d8q | 通过 | 485 | 281.9 | — |
| 3 | castling-legal | 特殊走法 | h1h8 | 通过 | 1216 | 2080.0 | — |
| 3 | mate-in-two | 强制将杀 | g2f3 | 通过 | 1439 | 730.5 | — |

## 性能汇总

| 档位 | 中位数(ms) | 最大值(ms) | 节点合计 |
| --- | --- | --- | --- |
| sprout | 12.0 | 103.3 | 101 |
| 1 | 94.1 | 847.3 | 1472 |
| 2 | 238.6 | 1329.7 | 3114 |
| 3 | 730.5 | 2084.6 | 9839 |

## 复盘分析

深度 2，静态搜索 0，节点上限 12000，单次时间上限 3200 ms，三档阈值：好棋 ≤ 35 分、可以更好 120–249 分、明显失误 ≥ 250 分。

| 局面 | 完成深度 | 要求 | 中断 | 评分 | 节点 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| review-hanging-queen-before | 2 | 2 | 否 | -50 | 1143 | 2370.7 | 通过 |
| review-hanging-queen-after | 2 | 2 | 否 | 785 | 28 | 42.5 | 通过 |
| review-mate-in-one | 2 | 1 | 否 | 99999 | 152 | 104.6 | 通过 |

## Stockfish（轻量单线程版 19.0.0）

参数：owl（书卷小鸮）Skill Level 0 / depth 5 / 180 ms，中等难度（思思象骑士）Skill Level 3 / 500 ms，knight（疾风铁马）Skill Level 6 / depth 10 / 400 ms，最高难度（石铁高塔卫）Skill Level 20 / 500 ms；复盘 go depth 14 movetime 1500 ms。完成深度一列取同一局面的复盘分析结果。

### 固定局面

| 档位 | 局面 | 类别 | 选择 | 结果 | 完成深度 | 耗时(ms) | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| owl | start | 合法与终局 | b1c3 | 通过 | 14 | 1.8 | — |
| 2 | start | 合法与终局 | d2d4 | 通过 | 14 | 500.3 | — |
| knight | start | 合法与终局 | e2e4 | 通过 | 14 | 19.6 | — |
| 3 | start | 合法与终局 | e2e4 | 通过 | 14 | 500.4 | — |
| owl | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 2 | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| knight | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 3 | checkmate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| owl | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 2 | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| knight | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| 3 | stalemate | 合法与终局 | — | 通过 | 0 | 0.1 | — |
| owl | mate-in-one | 一步将死 | a1a8 | 通过 | 14 | 1.1 | — |
| 2 | mate-in-one | 一步将死 | a1a8 | 通过 | 14 | 500.2 | — |
| knight | mate-in-one | 一步将死 | a1a8 | 通过 | 14 | 1.9 | — |
| 3 | mate-in-one | 一步将死 | a1a8 | 通过 | 14 | 3.0 | — |
| owl | no-hang | 不直接送子 | d1d8 | 通过 | 14 | 1.0 | — |
| 2 | no-hang | 不直接送子 | d1h5 | 通过 | 14 | 499.9 | — |
| knight | no-hang | 不直接送子 | d1d8 | 通过 | 14 | 3.8 | — |
| 3 | no-hang | 不直接送子 | d1d8 | 通过 | 14 | 500.2 | — |
| owl | free-material | 免费子力 | d1d8 | 通过 | 14 | 0.7 | — |
| 2 | free-material | 免费子力 | d1d8 | 通过 | 14 | 499.9 | — |
| knight | free-material | 免费子力 | d1d8 | 通过 | 14 | 3.2 | — |
| 3 | free-material | 免费子力 | d1d8 | 通过 | 14 | 499.9 | — |
| owl | check-response | 王安全 | e1f1 | 通过 | 14 | 0.6 | — |
| 2 | check-response | 王安全 | e1d1 | 通过 | 14 | 500.0 | — |
| knight | check-response | 王安全 | e1d1 | 通过 | 14 | 2.9 | — |
| 3 | check-response | 王安全 | e1d2 | 通过 | 14 | 499.8 | — |
| owl | promotion-capture | 特殊走法 | e7d8q | 通过 | 14 | 0.8 | — |
| 2 | promotion-capture | 特殊走法 | e7d8q | 通过 | 14 | 500.1 | — |
| knight | promotion-capture | 特殊走法 | e7d8q | 通过 | 14 | 2.5 | — |
| 3 | promotion-capture | 特殊走法 | e7d8q | 通过 | 14 | 499.3 | — |
| owl | castling-legal | 特殊走法 | a1a8 | 通过 | 14 | 1.9 | — |
| 2 | castling-legal | 特殊走法 | a1a8 | 通过 | 14 | 499.7 | — |
| knight | castling-legal | 特殊走法 | a1a8 | 通过 | 14 | 5.3 | — |
| 3 | castling-legal | 特殊走法 | h1h8 | 通过 | 14 | 499.9 | — |
| knight | mate-in-two | 强制将杀 | g2g3 | 通过 | 14 | 11.4 | — |
| 3 | mate-in-two | 强制将杀 | g2f3 | 通过 | 14 | 4.1 | — |

### 复盘分析

| 局面 | 完成深度 | 要求 | 中断 | 评分 | 节点 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| review-hanging-queen-before | 14 | 2 | 否 | -29 | 62280 | 63.4 | 通过 |
| review-hanging-queen-after | 14 | 2 | 否 | 728 | 19421 | 21.0 | 通过 |
| review-mate-in-one | 14 | 1 | 否 | 99999 | 232 | 0.4 | 通过 |

### 复盘三档分级（Stockfish）

| 局面 | 预期档位 | 实际档位 | 类型 | 厘兵差 | 完成深度 | 耗时(ms) | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| grade-good-scotch | good | good | good-move | 0 | 14 | 95.5 | 通过 |
| grade-inaccuracy-b4 | inaccuracy | inaccuracy | material-loss | 158 | 14 | 55.6 | 通过 |
| grade-blunder-qf7 | blunder | blunder | material-loss | 698 | 14 | 91.5 | 通过 |


## 结论

共 82 项，0 项未通过。







全部通过。


