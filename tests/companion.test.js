import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionSpeaker, EVENTS, MOODS } from '../src/companion.js';
import { text } from '../src/text.js';

test('每个事件都映射到合法表情和一条非空台词', () => {
  for (const [kind, event] of Object.entries(EVENTS)) {
    assert.ok(MOODS.includes(event.mood), `${kind} 的表情不在表情集中`);
    const lines = text.companion[event.lineKey];
    assert.ok(Array.isArray(lines) && lines.length >= 1, `${kind} 缺少台词`);
    const speaker = new CompanionSpeaker();
    const reaction = speaker.react(kind, { highlights: [{ kind: 'responded-check', count: 2 }] });
    assert.ok(reaction && reaction.line.length > 0, `${kind} 没有产生台词`);
    assert.equal(reaction.mood, event.mood);
  }
});

test('未定义的事件不产生反应', () => {
  const speaker = new CompanionSpeaker();
  assert.equal(speaker.react('unknown-event'), null);
});

test('轮换顺序固定：两句台词交替，不依赖随机数', () => {
  const speaker = new CompanionSpeaker();
  const first = speaker.react('lesson-welcome').line;
  const second = speaker.react('lesson-welcome').line;
  const third = speaker.react('lesson-welcome').line;
  assert.equal(first, text.companion.lessonWelcome[0]);
  assert.equal(second, text.companion.lessonWelcome[1]);
  assert.equal(third, first);
});

test('输棋和安慰台词不出现打击性措辞', () => {
  const forbidden = ['失败', '真差', '笨', '太差', '没用'];
  for (const [kind, event] of Object.entries(EVENTS)) {
    if (!['comfort', 'cheer'].includes(event.mood)) continue;
    const speaker = new CompanionSpeaker();
    const { line } = speaker.react(kind, {});
    for (const word of forbidden) assert.ok(!line.includes(word), `${kind} 台词含有「${word}」`);
  }
});

test('输棋台词在有亮点时引用真实亮点，没有时只给中性鼓励', () => {
  const withFacts = new CompanionSpeaker().react('practice-lose', {
    highlights: [{ kind: 'responded-check', count: 2 }],
  });
  assert.match(withFacts.line, /成功应将 2 次/);
  const without = new CompanionSpeaker().react('practice-lose', { highlights: [] });
  assert.match(without.line, /下一局/);
});

test('trait 台词表里的每个键都被某个事件使用', () => {
  const used = new Set(Object.values(EVENTS).map((event) => event.lineKey));
  for (const key of Object.keys(text.companion)) {
    assert.ok(used.has(key), `text.companion.${key} 没有任何事件使用`);
  }
});
