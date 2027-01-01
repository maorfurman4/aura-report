// node test.mjs : the report's facts are right
import assert from 'node:assert/strict';
import { ilDay, ilDayStart, reportDay, normalizeError, fingerprint, runsOf, expectedRuns, productsOf, health, botFacts, staleIssues, budget, weekOf, weeklyText, telegramText, slotsOf, watchAlerts, botOf, budgetAlert, limitOf } from './lib.mjs';

assert.equal(ilDay(Date.parse('2026-11-19T22:30:00Z')), '2026-11-20', 'Israel is UTC+2 in winter');
assert.equal(new Date(ilDayStart('2026-11-20')).toISOString(), '2026-11-19T22:00:00.000Z');
assert.equal(new Date(ilDayStart('2026-07-01')).toISOString(), '2026-06-30T21:00:00.000Z', 'UTC+3 in summer');
assert.equal(normalizeError('HTTPError: 503 for order 12345 "abc"'), normalizeError('HTTPError: 502 for order 999 "xyz"'), 'numbers and quotes do not split a problem');
assert.notEqual(fingerprint('news', 'proof', 'x'), fingerprint('news', 'editor', 'x'));

const at = (h, m = 0) => new Date(Date.parse('2026-11-19T22:00:00Z') + (h * 60 + m) * 60_000).toISOString();   // Israel time on 2026-11-20
const rows = [
  { ts: at(7), station_id: 'slot', status: 'working' }, { ts: at(7, 1), station_id: 'broadcast', status: 'done', metrics: { sent: 1 } },
  { ts: at(8), station_id: 'slot', status: 'working' }, { ts: at(8, 2), station_id: 'fit', status: 'error', text: 'boom', metrics: { limit: true } },
  { ts: at(12), station_id: 'guard', status: 'done' },
];
const runs = runsOf(rows);
assert.equal(runs.length, 3, 'bursts with a 5-minute gap are runs');
assert.deepEqual(runs.map((r) => r.failed), [false, true, false]);
const bot = { bot: 'panda', name: 'פנדה', schedule: { hourly: [7, 23] }, checkMissing: true, pipelines: [['slot', 'fit', 'broadcast'], ['guard', 'card']], stations: [{ id: 'slot' }, { id: 'fit' }, { id: 'broadcast' }, { id: 'guard' }, { id: 'card' }] };
assert.equal(expectedRuns(bot), 17);
assert.equal(expectedRuns({ schedule: { il: ['07:00'] } }), null, 'only bots marked checkMissing expect runs');
assert.equal(productsOf(bot, rows).delivered, 1);
assert.equal(productsOf(bot, rows).metrics['broadcast.sent'], 1);
{ // 4.12: debi's two runs reported rain_prob 100 each -> 200; a level is the day's max, a count still adds up
  const wx = [{ station_id: 'weather', status: 'done', metrics: { rain_prob: 100, temp_max: 18, rain: 1 } },
              { station_id: 'weather', status: 'done', metrics: { rain_prob: 60, temp_max: 21, rain: 1 } }];
  const m = productsOf({ pipelines: [['weather']] }, wx).metrics;
  assert.deepEqual([m['weather.rain_prob'], m['weather.temp_max'], m['weather.rain']], [100, 21, 2]);
}
assert.deepEqual(health({ failedRuns: 1, missing: 2, issues: [{ severity: 'critical', title: 'x' }] }).score, 100 - 15 - 20 - 20);
assert.equal(health({ failedRuns: 9 }).score, 0, 'never below 0');

const f = botFacts(bot, rows, { day: '2026-11-20', now: Date.parse('2026-11-20T21:59:00Z'), ai: [{ calls: 3, cost_usd: 0.03 }, { calls: 1, cost_usd: null }], aiWeek: [], openIssues: [] });
assert.equal(f.runs, 3); assert.equal(f.failedRuns, 1); assert.equal(f.success, 67);
assert.equal(f.missing, 17 - 2, 'the deals runs (with slot) count against the hourly schedule; the search burst does not');
assert.equal(f.aiCost, 0.03); assert.equal(f.aiUnpriced, 1); assert.equal(f.costPerProduct, 0.03);
assert.equal(f.limits, 1);
assert.deepEqual(f.silentStations, ['card']);
const early = botFacts(bot, rows, { day: '2026-11-20', now: Date.parse('2026-11-20T10:00:00Z') });
assert.equal(early.missing, 0, 'a day that is not over misses nothing yet');
// the day a report covers, whenever GitHub starts it
assert.equal(reportDay(Date.parse('2026-11-20T21:30:00Z')), '2026-11-20', '23:30 in winter = today');
assert.equal(reportDay(Date.parse('2026-11-21T00:39:00Z')), '2026-11-20', 'a run 5 hours late = yesterday (the bug of 2026-11-21)');
assert.equal(reportDay(Date.parse('2026-11-21T05:30:00Z')), '2026-11-20', 'the morning check = yesterday');
assert.equal(reportDay(Date.parse('2026-07-01T21:30:00Z')), '2026-07-01', '00:30 in summer = yesterday');
assert.equal(reportDay(Date.parse('2026-11-21T10:30:00Z')), '2026-11-21', 'after noon = today');

const tg = (over) => telegramText({ day: '2026-11-20', total: { runs: 3, failedRuns: 1, aiCost: 0.03 }, facts: [f, { ...f, bot: 'news', name: 'חדשות', health: 100, healthMinus: [] }], ...over });
assert.ok(tg({ facts: [{ ...f, health: 100, healthMinus: [] }] }).includes('כל 1 הבוטים תקינים'), 'all well = one line');
const t = tg({ problems: [{ bot: 'panda', station: 'fit', _new: true, title: 'x<y', explanation: 'למה', suggestion: 'מה', file: 'a.js', line: 3, day_counts: { '2026-11-20': 2 } }], late: true });
assert.ok(t.startsWith('⚠️') && t.includes('🔴 <b>פנדה</b>') && t.includes('🟢 תקינים: חדשות'));
assert.ok(t.includes('x&lt;y') && t.includes('×2') && t.includes('מה לבדוק: מה (a.js:3)') && !t.includes('localhost'));
assert.ok(tg({ misreads: [{ bot: 'yahli' }, { bot: 'yahli' }] }).includes('🤔 יהלי לא הבין 2 פעמים השבוע'), 'misreads line');
assert.ok(!tg({}).includes('🤔'), 'no misreads, no line');
const long = tg({ problems: Array.from({ length: 40 }, () => ({ bot: 'panda', explanation: 'א'.repeat(220), suggestion: 'ב'.repeat(220) })) });
assert.ok(long.length <= 4000 && long.endsWith('\n…'), 'Telegram\'s limit, cut on a line');
// problems close by themselves after 3 clean days, only while the bot keeps running
const iss = (bot, last, status = 'open') => ({ bot, status, last_seen: `${last}T10:00:00Z` });
const stale = staleIssues([iss('panda', '2026-11-17'), iss('panda', '2026-11-18'), iss('news', '2026-11-10'), iss('panda', '2026-11-01', 'fixed')], '2026-11-20', new Set(['panda']));
assert.deepEqual(stale.map((i) => i.last_seen.slice(0, 10)), ['2026-11-17'], '18, 19, 20 are not 3 clean days after the 18th; a bot that did not run closes nothing');

// the month's AI money: spent + the last days' average for the days left
assert.equal(limitOf({ settings: { budget_usd: 20 } }, undefined), 20, 'the AURA field wins');
assert.equal(limitOf({ settings: {} }, '12'), 12, 'then REPORT_BUDGET');
assert.equal(limitOf(null, undefined), 15, 'then 15');
assert.equal(limitOf({ settings: { budget_usd: 'x' } }, undefined), 15, 'a bad value is ignored');
const m = budget([{ day: '2026-11-19', cost_usd: 0.2 }, { day: '2026-11-20', cost_usd: 0.4 }, { day: '2026-10-31', cost_usd: 9 }], '2026-11-20', 15);
assert.equal(m.spent, 0.6, 'only this month');
assert.equal(m.forecast, Number((0.6 + 0.3 * 10).toFixed(4))); assert.equal(m.over, false);
assert.equal(budget([{ day: '2026-11-20', cost_usd: 2 }], '2026-11-20').over, true, '$2 a day for the 10 days left = $22, over $15');
const tm = tg({ closed: [{ title: 'ישנה' }], budget: { spent: 0.6, forecast: 16, limit: 15, over: true } });
assert.ok(tm.includes('נסגרו לבד') && tm.includes('ישנה') && tm.includes('⚠️ מעל התקציב ($15)'));

// the weekly summary
assert.deepEqual(weekOf('2026-11-21'), ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']);
assert.equal(weekOf('2026-11-21', 7)[6], '2026-11-14');
assert.equal(weekOf('2026-03-28')[0], '2026-03-22', 'over the March DST change');
const day1 = { facts: { total: { aiCost: 1 }, bots: [{ bot: 'panda', name: 'פנדה', runs: 9, failedRuns: 1, missing: 0, aiCost: 1 }, { bot: 'news', name: 'חדשות', runs: 0, failedRuns: 0, missing: 0, aiCost: 0 }] } };
const w = weeklyText({ days: weekOf('2026-11-21'), reports: [day1, day1], prevReports: [{ facts: { total: { aiCost: 1 } } }],
  issues: [{ bot: 'panda', title: 'חוזרת', day_counts: { '2026-11-16': 2, '2026-11-18': 1 } }, { bot: 'panda', title: 'פעם', day_counts: { '2026-11-16': 1 } }] });
assert.ok(w.includes('15/11–21/11') && w.includes('2/7 ימים') && w.includes('(שבוע קודם $1.00, +100%)'));
assert.ok(w.includes("🔴 <b>פנדה</b>: אמינות 89% · 18 ריצות · 2 נכשלו") && w.includes('⚪ <b>חדשות</b>: לא רץ'), '16 of 18');
assert.ok(w.includes('• חוזרת (פנדה · 2 ימים · ×3)') && !w.includes('פעם'));
// the hourly watch (now: 2026-11-20 14:00 in Israel)
const NOW = Date.parse('2026-11-20T12:00:00Z');
assert.ok(slotsOf({ il: ['05:30'] }, NOW).includes(Date.parse('2026-11-20T03:30:00Z')));
assert.ok(slotsOf({ utc: ['04:00'] }, NOW).includes(Date.parse('2026-11-20T04:00:00Z')));
assert.equal(slotsOf({ hourly: [7, 23] }, NOW).length, 34);
const wb = [
  { bot: 'debi', name: 'דבי', schedule: { il: ['05:30', '22:00'] }, checkMissing: true, pipelines: [['weather', 'writer']] },
  { bot: 'news', name: 'חדשות', schedule: { utc: ['04:00'] }, checkMissing: true, pipelines: [['market', 'courier']] },
  { bot: 'panda', name: 'פנדה', pipelines: [['slot', 'fit', 'broadcast']] },
];
const ev = (bot, iso, station_id, status, text) => ({ bot, ts: `2026-11-${iso}Z`, station_id, status, text });
const alerts = watchAlerts({ bots: wb, now: NOW, events: [
  ev('debi', '20T03:31:00', 'writer', 'done'), ev('news', '20T04:20:00', 'courier', 'done'),
  ev('panda', '20T10:00:00', 'fit', 'error', 'soft'), ev('panda', '20T10:01:00', 'broadcast', 'done'),
  ev('panda', '20T11:00:00', 'slot', 'working'), ev('panda', '20T11:01:00', 'fit', 'error', 'boom <x>'),
] });
assert.deepEqual(alerts.map((a) => a.key), ['miss|debi|2026-11-19T20:00:00.000Z', 'fail|panda|2026-11-20T11:00:00.000Z'],
  'debi ran at 05:30 but not at 22:00 yesterday; news ran late but within 3 hours; panda delivered at 12:00 despite an error, not at 13:00');
assert.deepEqual(watchAlerts({ bots: wb.map((b) => ({ ...b, paused: true })), now: NOW, events: [ev('panda', '20T11:00:00', 'slot', 'working'), ev('panda', '20T11:01:00', 'fit', 'error')] }), [], 'a paused bot gets no alerts');
assert.ok(alerts[0].text.includes('22:00 לא קרתה') && alerts[1].text.includes('תחנה fit') && alerts[1].text.includes('boom &lt;x&gt;'));
assert.equal(watchAlerts({ bots: wb.slice(2), now: Date.parse('2026-11-20T11:05:00Z'), events: [ev('panda', '20T11:00:00', 'slot', 'working'), ev('panda', '20T11:01:00', 'fit', 'error')] }).length, 0, 'a run 4 minutes old may still retry');
// the registry row (public.bots) and the budget alert
const row = { id: 'news', name: 'חדשות', schedule: { utc: ['04:00'] }, pipelines: [['a']], stations: [{ id: 'a' }], check_missing: true, paused: false };
assert.equal(botOf(row).bot, 'news'); assert.equal(expectedRuns(botOf(row)), 1);
assert.equal(expectedRuns(botOf({ ...row, paused: true })), null, 'a paused bot expects no runs');
assert.equal(budgetAlert({ spent: 11, forecast: 14, limit: 15 }, '2026-11-21'), null);
assert.equal(budgetAlert({ spent: 12, forecast: 20, limit: 15 }, '2026-11-21').key, 'budget|2026-11|80');
assert.equal(budgetAlert({ spent: 15.5, forecast: 20, limit: 15 }, '2026-11-21').key, 'budget|2026-11|over');
console.log('ok: report facts');

// stage 6: the knowledge file and the setting actions
{
  const { knowledgeMd, cleanSuggestions } = await import('./lib.mjs');
  const kbots = [
    botOf({ id: 'debi', name: 'דבי', repo: 'maorfurman4/bot-debi-briefing', host: 'GitHub Actions', schedule: { il: ['05:30'] }, pipelines: [['calendar', 'writer']], stations: [{ id: 'calendar', name: 'המזכירה', does: 'יומנים' }, { id: 'writer', name: 'הכותבת', does: 'שולחת' }] }),
    botOf({ id: 'mail', name: 'מייל', repo: 'maorfurman4/bot-mailbox-sync', pipelines: [['smart']], stations: [{ id: 'smart', name: 'הממיין', does: 'AI' }], settings: [{ key: 'DAILY_LIMIT', kind: 'int', min: 0, max: 20 }] }),
  ];
  const day = '2026-11-21', ts = (d) => `${d}T08:00:00Z`;
  const md = knowledgeMd({
    day, builtAt: Date.parse('2026-11-21T21:30:00Z'), bots: kbots,
    week: [{ day: '2026-11-20', bots: [{ bot: 'debi', runs: 2, failedRuns: 1 }] }, { day, bots: [{ bot: 'debi', runs: 2, failedRuns: 0, health: 90, costPerProduct: 0.01 }] }],
    issues: [{ bot: 'debi', title: 'שגיאת יומן', count: 3, file: 'briefing.py', line: 40, status: 'open', last_seen: ts('2026-11-20') },
      { bot: 'debi', title: 'ישנה', count: 9, status: 'open', last_seen: ts('2026-11-01') }],
    changes: [{ id: 1, ts: ts('2026-11-19'), actor: 'maor', bot: 'mail', key: 'DAILY_LIMIT', old: 3, new: 5 },
      { id: 2, ts: ts('2026-11-19'), actor: 'maor', bot: 'mail', key: 'DAILY_LIMIT', old: 5, new: 3, undo_of: 1 }],
    ai: { week: [{ bot: 'mail', cost_usd: 0.5 }], month: [{ bot: 'mail', cost_usd: 1.25 }] }, money: { spent: 4, limit: 15, forecast: 9 },
    suggestions: [{ bot: 'mail', kind: 'cost', text: 'להוריד מגבלה', action: { key: 'DAILY_LIMIT', value: 2 } }],
    lessons: [{ bot: 'debi', lesson: 'ICS מחזיר 500 בלילה' }],
  });
  assert.match(md, /^# AURA/);
  assert.ok(md.includes('## דבי (debi)'));
  assert.ok(md.includes('- שגיאת יומן (3) briefing.py:40 — פתוחה'), 'an issue of this week with its place');
  assert.ok(!md.includes('ישנה'), 'an issue last seen weeks ago is not "this week"');
  assert.ok(md.includes('השבוע: 4 ריצות, 1 נכשלו (75% הצלחה) · ציון היום 90'));
  assert.ok(md.includes('DAILY_LIMIT: 3→5 (maor) (בוטל)'), 'an undone change is marked, the undo row itself is not listed');
  assert.ok(md.includes('עלות AI: השבוע $0.50 · החודש $1.25'));
  assert.ok(md.includes('[הגדרה DAILY_LIMIT → 2]'));
  assert.ok(md.includes('ICS מחזיר 500 בלילה'));
  // 7 big bots stay short
  const big = Array.from({ length: 7 }, (_, n) => botOf({ id: `b${n}`, name: `b${n}`, pipelines: [Array.from({ length: 11 }, (_, k) => `s${k}`)], stations: Array.from({ length: 11 }, (_, k) => ({ id: `s${k}`, name: 's', does: 'd' })) }));
  const many = big.flatMap((b) => Array.from({ length: 20 }, () => ({ bot: b.bot, title: 'x', count: 1, status: 'open', last_seen: ts(day) })));
  const chs = big.flatMap((b, n) => Array.from({ length: 20 }, (_, k) => ({ id: n * 100 + k + 1, ts: ts(day), actor: 'maor', bot: b.bot, key: 'K', old: 1, new: 2 })));
  const sgs = big.slice(0, 2).flatMap((b) => Array.from({ length: 3 }, () => ({ bot: b.bot, text: "t" })));   // the report keeps 6 in all
  const lines = knowledgeMd({ day, builtAt: Date.now(), bots: big, issues: many, changes: chs, suggestions: sgs, lessons: Array(20).fill({ lesson: 'l' }) }).split('\n').length;
  assert.ok(lines <= 250, `knowledge file is ${lines} lines`);
  // setting actions survive only for a key the bot has
  const cs = cleanSuggestions([{ bot: 'mail', text: 'a', action: { key: 'DAILY_LIMIT', value: 5 } }, { bot: 'mail', text: 'b', action: { key: 'NOPE', value: 1 } }, { bot: 'debi', text: 'c', action: { key: 'DAILY_LIMIT', value: 1 } }, { bot: 'mail', text: 'd', action: { key: 'DAILY_LIMIT' } }], kbots);
  assert.deepEqual(cs.map((s) => s.action || null), [{ key: 'DAILY_LIMIT', value: 5 }, null, null, null]);
  assert.equal(cleanSuggestions(null, kbots).length, 0);
  // 8.12: Yahli's misreads (station "misread", status done) get their own list, with his words
  const ybot = botOf({ id: 'yahli', name: 'יהלי', stations: [{ id: 'agent', name: 'הסוכן', does: 'x' }] });
  const mr = [{ ts: ts('2026-11-21'), bot: 'yahli', text: '«תעביר את יום הולדת לדודו ל-16» → change_event · התכוון: ליום 16' },
    { ts: ts('2026-11-19'), bot: 'yahli', text: '«אמממ» → - · התכוון: -' }];
  const ymd = knowledgeMd({ day, builtAt: Date.now(), bots: [ybot, ...kbots], misreads: mr });
  const ysec = ymd.split('## ')[1];
  assert.ok(ysec.startsWith('יהלי (yahli)') && ysec.includes('לא הבין השבוע (2):') && ysec.includes('- 21.11 «תעביר את יום הולדת לדודו ל-16» → change_event · התכוון: ליום 16'), ysec);
  assert.ok(!knowledgeMd({ day, builtAt: Date.now(), bots: kbots, misreads: mr }).includes('לא הבין'), 'only under the bot that misread');
  assert.ok(!md.includes('לא הבין'), 'no misreads, no line');
  assert.equal(cleanSuggestions(Array(9).fill({ bot: 'mail', text: 'x' }), kbots).length, 6);
  console.log('ok: knowledge file');
}

// the central scheduler (stage 7): AURA starts GitHub-dispatched bots at Maor's RUN_TIMES, only when the switch is on
{
  const { dueSlots, scheduleOf, scheduleJobs, dispatchBody, runSchedule, auraTimesOf, withAuraTimes } = await import('./lib.mjs');
  const Z = (iso) => Date.parse(iso);
  // 05:33 Israel (winter) -> the 05:30 slot with its input tag; 05:41 -> none (10-minute window)
  assert.deepEqual(dueSlots(['05:30 morning', '22:00 evening'], Z('2026-11-22T03:33:00Z')), [{ slot: Z('2026-11-22T03:30:00Z'), input: 'morning' }]);
  assert.deepEqual(dueSlots(['05:30 morning'], Z('2026-11-22T03:41:00Z')), []);
  assert.deepEqual(dueSlots(['05:30 morning'], Z('2026-11-22T03:29:59Z')), [], 'not before the slot');
  assert.deepEqual(dueSlots(['hourly 07-23'], Z('2026-11-22T07:02:00Z')), [{ slot: Z('2026-11-22T07:00:00Z'), input: null }], '09:02 -> the 09:00 slot');
  assert.deepEqual(dueSlots(['hourly 07-23'], Z('2026-11-22T22:02:00Z')), [], 'midnight is outside 07-23');
  // daylight saving: 05:30 stays 05:30 Israel time on the change day (2026-03-27) and in summer
  assert.deepEqual(dueSlots(['05:30'], Z('2026-03-27T02:31:00Z')).map((s) => s.slot), [Z('2026-03-27T02:30:00Z')]);
  assert.deepEqual(dueSlots(['05:30'], Z('2026-07-01T02:31:00Z')).map((s) => s.slot), [Z('2026-07-01T02:30:00Z')]);
  assert.deepEqual(dueSlots(['bad', '25:00'], Z('2026-11-22T03:33:00Z')), [], 'bad entries are skipped');
  // a slot late in the evening is still due after midnight (the call at 00:00 is already the next Israel day)
  assert.deepEqual(dueSlots(['23:57'], Z('2026-11-22T22:02:00Z')), [{ slot: Z('2026-11-22T21:57:00Z'), input: null }], '23:57 caught at 00:02');
  // RUN_TIMES -> the schedule shape the missed-run check reads
  assert.deepEqual(scheduleOf(['05:30 morning', '22:00 evening', 'hourly 07-23']), { il: ['05:30', '22:00'], hourly: [7, 23] });
  const debi = botOf({ id: 'debi', name: 'דבי', schedule: { il: ['05:30', '22:00'] }, check_missing: true, dispatch: { repo: 'o/debi', file: 'main.yml', input: 'mode' } });
  const panda = botOf({ id: 'panda', name: 'פנדה', schedule: { hourly: [7, 23] }, dispatch: { repo: 'o/panda', file: 'daily-deals.yml', inputs: { force: 'false' } } });
  const news = botOf({ id: 'news', name: 'חדשות', schedule: { utc: ['04:00'] }, dispatch: { repo: 'o/news', file: 'main.yml' } });
  const paused = botOf({ id: 'mail', name: 'מייל', paused: true, dispatch: { repo: 'o/mail', file: 'x.yml' } });
  const settings = [
    { bot: 'debi', key: 'AURA_SCHEDULES', value: true }, { bot: 'debi', key: 'RUN_TIMES', value: ['05:30 morning', '22:00 evening'] },
    { bot: 'panda', key: 'AURA_SCHEDULES', value: true },   // no RUN_TIMES row: the schema default is the bot's real schedule
    { bot: 'news', key: 'RUN_TIMES', value: ['05:30'] },     // times without the switch: nothing
    { bot: 'mail', key: 'AURA_SCHEDULES', value: true }, { bot: 'mail', key: 'RUN_TIMES', value: ['05:30'] },   // paused: nothing
  ];
  const defaults = { panda: ['hourly 07-23'], debi: ['05:30 morning', '22:00 evening'] };
  assert.deepEqual(auraTimesOf(settings, defaults), { debi: ['05:30 morning', '22:00 evening'], panda: ['hourly 07-23'], mail: ['05:30'] }, 'only switched-on bots (pause is checked by scheduleJobs)');
  const jobs = scheduleJobs({ bots: [debi, panda, news, paused], settings, defaults, now: Z('2026-11-22T03:33:00Z') });
  assert.deepEqual(jobs.map((j) => [j.bot, j.input]), [['debi', 'morning']], '05:33: Debi only (panda starts at 07:00)');
  assert.equal(scheduleJobs({ bots: [debi], settings: [{ bot: 'debi', key: 'AURA_SCHEDULES', value: false }], defaults, now: Z('2026-11-22T03:33:00Z') }).length, 0, 'switch off -> nothing');
  assert.deepEqual(dispatchBody(debi.dispatch, 'morning'), { ref: 'main', inputs: { mode: 'morning' } });
  assert.deepEqual(dispatchBody(panda.dispatch, null), { ref: 'main', inputs: { force: 'false' } });
  assert.deepEqual(dispatchBody({ repo: 'o/x', file: 'y.yml' }, 'tag'), { ref: 'main' }, 'a tag without an input name is dropped');
  // each (bot, slot) is dispatched once: a second run in the same window inserts nothing and dispatches nothing
  const seen = new Set(), calls = [], alerts = [];
  const io = {
    insert: async (j) => { const k = `${j.bot}|${j.slot}`; if (seen.has(k)) return false; seen.add(k); return true; },
    dispatch: async (j) => { calls.push(j.bot); return { ok: true, status: 204 }; },
    record: async () => {}, alert: async (k) => { alerts.push(k); },
  };
  assert.deepEqual(await runSchedule(jobs, io), { dispatched: 1, skipped: 0, failed: 0 });
  assert.deepEqual(await runSchedule(jobs, io), { dispatched: 0, skipped: 1, failed: 0 });
  assert.deepEqual(calls, ['debi']);
  // a failed dispatch -> a once-alert, counted
  const bad = { ...io, insert: async () => true, dispatch: async () => ({ ok: false, status: 404 }) };
  assert.deepEqual(await runSchedule(jobs, bad), { dispatched: 0, skipped: 0, failed: 1 });
  assert.equal(alerts.length, 1);
  // the missed-run check follows RUN_TIMES when the switch is on
  const moved = withAuraTimes([debi], { debi: ['06:15 morning'] });
  assert.deepEqual(moved[0].schedule, { il: ['06:15'] });
  assert.deepEqual(withAuraTimes([news], {})[0].schedule, { utc: ['04:00'] }, 'switch off -> the registry schedule');
  console.log('ok: scheduler');
}

// 2026-11-22: two false Telegram messages
{
  const { scheduledDay, auraSinceOf, withAuraTimes } = await import('./lib.mjs');
  // a run time Maor just added is not checked on the days before he added it ("15:32 did not happen" at 15:30)
  const since = auraSinceOf([
    { bot: 'debi', key: 'AURA_SCHEDULES', value: true, updated_at: '2026-11-22T13:21:00Z' },
    { bot: 'debi', key: 'RUN_TIMES', value: [], updated_at: '2026-11-22T13:28:00Z' },
  ]);
  assert.deepEqual(since, { debi: Date.parse('2026-11-22T13:28:00Z') }, 'the latest change of the switch or the times');
  const times = { debi: ['05:30 morning', '15:32 evening', '22:00 evening'] };
  const ran = [ev('debi', '21T03:31:00', 'writer', 'done'), ev('debi', '21T20:01:00', 'writer', 'done'), ev('debi', '22T03:31:00', 'writer', 'done')];
  const keys = (bots, now) => watchAlerts({ bots, now: Date.parse(now), events: ran }).map((a) => a.key);
  assert.deepEqual(keys(withAuraTimes([wb[0]], times), '2026-11-22T13:30:00Z'), ['miss|debi|2026-11-21T13:32:00.000Z'], 'without the change time: the false alarm');
  assert.deepEqual(keys(withAuraTimes([wb[0]], times, since), '2026-11-22T13:30:00Z'), [], 'yesterday 15:32 is before the change');
  assert.deepEqual(keys(withAuraTimes([wb[0]], times, since), '2026-11-22T17:00:00Z'), ['miss|debi|2026-11-22T13:32:00.000Z'], 'a slot after the change is still checked');
  // a scheduled report run builds the night's day; a GitHub fallback started hours late never builds a half day
  assert.equal(scheduledDay(Date.parse('2026-11-20T21:30:00Z')), '2026-11-20', '23:30 = today');
  assert.equal(scheduledDay(Date.parse('2026-11-21T05:30:00Z')), '2026-11-20', 'the 07:30 morning check = yesterday');
  assert.equal(scheduledDay(Date.parse('2026-11-22T13:29:00Z')), '2026-11-21', 'the 07:30 fallback GitHub started at 15:29 = yesterday (already built, so skipped)');
  assert.equal(scheduledDay(Date.parse('2026-07-01T21:30:00Z')), '2026-07-01', '00:30 in summer = yesterday');
  console.log('ok: false alarms');
}

// GitHub Actions minutes (aura_metrics row from the office): 80%, then out; the month in the key, so once a month each
{
  const { minutesAlert } = await import('./lib.mjs');
  const m = (minutes, month = '2026-11') => ({ month, minutes, free: 2000, byRepo: { 'm/app': { minutes: Math.round(minutes * 0.7) }, 'm/dash': { minutes: Math.round(minutes * 0.3) } } });
  assert.equal(minutesAlert(m(1500)), null);
  const w = minutesAlert(m(1650));
  assert.equal(w.key, 'ghmin|2026-11|80'); assert.match(w.text, /1650 מתוך 2000/); assert.match(w.text, /app 1155/);
  const o = minutesAlert(m(2010));
  assert.equal(o.key, 'ghmin|2026-11|out'); assert.match(o.text, /נגמרו/);
  assert.equal(minutesAlert(null), null); assert.equal(minutesAlert({ minutes: 5 }), null, 'no month or free: no alert');
  console.log('ok minutes alert');
}

// 2026-11-22 06:40 reels: timing failed, the script was rewritten, the 5-minute render sent no report, the reel went out.
// One run, not failed: a station that errs and then finishes is a retry; a station still working keeps the run open.
{
  const { runsOf, watchAlerts } = await import('./lib.mjs');
  const at = (hms) => `2026-11-22T04:${hms}Z`, row = (t, s, st) => ({ ts: at(t), bot: 'reels', station_id: s, status: st });
  const rows = [row('40:55', 'pick', 'working'), row('41:03', 'pick', 'done'), row('41:30', 'timing', 'working'), row('41:33', 'timing', 'error'),
    row('41:33', 'script', 'working'), row('42:01', 'script', 'done'), row('42:08', 'timing', 'working'), row('42:12', 'timing', 'done'),
    row('42:13', 'render', 'working'), row('47:19', 'render', 'done'), row('47:20', 'preview', 'working'), row('47:24', 'preview', 'done'), row('47:24', 'approve', 'working')];
  const runs = runsOf(rows);
  assert.equal(runs.length, 1, 'the render kept the run open');
  assert.equal(runs[0].failed, false, 'timing recovered on the retry');
  // a station that ends on an error is still a failed run; a silent gap with nothing working still splits runs
  assert.equal(runsOf([row('40:00', 'script', 'working'), row('40:05', 'script', 'error')])[0].failed, true);
  assert.equal(runsOf([row('40:00', 'pick', 'done'), row('47:00', 'pick', 'done')]).length, 2);
  // a station stuck "working" (approve waits for Maor) does not glue runs together forever
  assert.equal(runsOf([row('00:00', 'approve', 'working'), { ts: '2026-11-22T05:10:00Z', bot: 'reels', station_id: 'pick', status: 'done' }]).length, 2);
  const bots = [{ bot: 'reels', name: 'עורך הווידאו', pipelines: [['pick', 'timing', 'render', 'preview', 'approve', 'publish']], checkMissing: false }];
  assert.deepEqual(watchAlerts({ bots, events: rows, now: Date.parse('2026-11-22T05:30:00Z') }), [], 'no "failed without a product" alert');
  console.log('ok retry is not a failure');
}

// the weekly summary's Claude section (bot-office plan 2026-11-23-claude-district): counts from aura_metrics
{
  const { claudeLines } = await import('./lib.mjs');
  const now = Date.parse('2026-11-29T07:00:00Z'), row = (daysOld, v = {}) => ({ updated_at: new Date(now - daysOld * 86_400_000).toISOString(), value: { top: [{ name: 'a', uses: 12 }, { name: '<x>', uses: 7 }], unused: { n: 14, names: ['p', 'q'] }, heavy: [{ name: 'a', tokensWeek: 12345 }], ...v } });
  const l = claudeLines(row(1), now);
  assert.equal(l[1], '<b>Claude השבוע</b>');
  assert.ok(l.some((x) => x.startsWith('הכי בשימוש:') && x.includes('a 12') && x.includes('&lt;x&gt; 7')));
  assert.ok(l.some((x) => x.startsWith('לא בשימוש 30 יום: 14') && x.includes('p, q')));
  assert.ok(l.some((x) => x.startsWith('הכי כבדים:') && x.includes('≈12k')));
  assert.match(claudeLines(row(9), now).join('\n'), /אין נתונים עדכניים/);
  assert.deepEqual(claudeLines(undefined, now), []);
  assert.deepEqual(claudeLines(row(1, { top: [], unused: { n: 0, names: [] }, heavy: [] }), now).slice(2), ['לא היה שימוש בסקילים השבוע']);
  console.log('ok claude week');
}

// the webhook check retries one Telegram failure once; a bad token (401/404) alerts at once
{
  const { webhookInfo } = await import('./lib.mjs');
  const answers = (...list) => { let n = 0; const get = async () => list[n++]; get.calls = () => n; return get; };
  const okInfo = { ok: true, result: { url: 'https://x' } }, wait = async () => {};
  let get = answers({ ok: false, why: 'timeout' }, okInfo);
  assert.deepEqual(await webhookInfo(get, wait), okInfo, 'a timeout, then an answer: no alert');
  get = answers({ ok: false, status: 502, why: '502' }, { ok: false, status: 429, why: '429 Too Many Requests' });
  const bad = await webhookInfo(get, wait);
  assert.equal(bad.result, undefined);
  assert.equal(bad.why, '429 Too Many Requests', 'both failed: the alert carries the last reason');
  assert.equal(get.calls(), 2);
  get = answers({ ok: false, status: 401, why: '401 Unauthorized' }, okInfo);
  assert.equal((await webhookInfo(get, wait)).why, '401 Unauthorized');
  assert.equal(get.calls(), 1, 'a bad token is not retried');
  console.log('ok webhook check retry');
}

{ // a webhook bot answers messages all day: only runs through its schedule's station count as the scheduled run
  const yahli = { bot: 'yahli', name: 'יהלי', schedule: { il: ['07:00', '21:00'], station: 'clock' }, checkMissing: true, pipelines: [['parse', 'router'], ['clock']], stations: [] };
  const evs = [ev('yahli', '20T05:09:00', 'clock', 'done'), ev('yahli', '20T19:10:00', 'parse', 'done', 'a message, not the 21:00 plan')];
  const now = Date.parse('2026-11-20T22:30:00Z');   // past the 3-hour grace of 21:00
  const keys = watchAlerts({ bots: [yahli], now, events: evs }).map((a) => a.key);
  assert.ok(keys.includes('miss|yahli|2026-11-20T19:00:00.000Z'), 'a message near 21:00 does not stand in for the evening plan');
  assert.ok(!keys.includes('miss|yahli|2026-11-20T05:00:00.000Z'), 'the 07:00 plan ran');
  const rows = evs.map((e, i) => ({ ...e, run_id: `r${i}`, kind: 'station' }));
  const facts = botFacts(yahli, rows, { day: '2026-11-20', now });
  assert.equal(facts.runs, 2); assert.equal(facts.expected, 2); assert.equal(facts.missing, 1);
  console.log('ok webhook bot counts only its cron station');
}

{ // scout on the Mac: 'idle' heartbeats every 30 minutes; 12 hours of silence is one alert, a night's sleep is not
  const scout = { bot: 'scout', name: 'גפרי', schedule: null, checkMissing: true, pipelines: [['receive', 'act']], stations: [] };
  const beat = (iso) => ({ bot: 'scout', ts: iso, station_id: 'receive', status: 'idle' });
  const evs = [beat('2026-11-20T08:00:00Z'), beat('2026-11-20T08:30:00Z')];
  const at = (iso) => watchAlerts({ bots: [scout], now: Date.parse(iso), events: evs });
  assert.equal(at('2026-11-20T18:00:00Z').length, 0, '9.5 hours of quiet (a night) is not an alert');
  const a = at('2026-11-20T21:00:00Z');
  assert.deepEqual(a.map((x) => x.key), ['silent|scout|2026-11-20T08:30:00.000Z']);
  assert.ok(a[0].text.includes('12 שעות'));
  assert.equal(watchAlerts({ bots: [{ ...scout, checkMissing: false }], now: Date.parse('2026-11-20T21:00:00Z'), events: evs }).length, 0, 'off unless check_missing');
  assert.equal(watchAlerts({ bots: [{ ...scout, bot: 'yahli' }], now: Date.parse('2026-11-20T21:00:00Z'), events: [{ ...evs[0], bot: 'yahli', status: 'done' }] }).length, 0, 'bots without heartbeats are not checked for silence');
  console.log('ok heartbeat silence alert');
}
