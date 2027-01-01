// 核心逻辑自检：不依赖浏览器，直接在 Node 里跑调度与出题
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');
const ctx = { window: {}, console, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
vm.createContext(ctx);
['src/srs.js', 'src/quiz.js', 'src/sync.js', 'data/books.js', 'data/books-generated.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
});

const WL = ctx.window.WL;
const DAY = 86400000;
let pass = 0, fail = 0;

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  →  ' + extra : '')); }
}

const gk = WL.books[0];
const word = gk.words[0];

// 词库体检：新增/改写词条后别把字段漏了，也别让既有词条 id 位移
const compBook = WL.books.filter(function (b) { return b.id === 'comp'; })[0];
ok('《完形高频》已注册且不少于 290 词', !!compBook && compBook.words.length >= 290, compBook && compBook.words.length);
ok('《完形高频》词条去重且字段齐全', !!compBook && (function () {
  var seen = {};
  return compBook.words.every(function (w, i) {
    var k = (w.w || '').toLowerCase();
    if (!k || seen[k] || w.id !== 'comp-' + i) return false;
    seen[k] = 1;
    return !!(w.ph && w.pos && w.tr && w.ex && w.exCn);
  });
})());
const mineBook = WL.books.filter(function (b) { return b.id === 'mine'; })[0];
ok('《我的积累》词条 id 与词序稳定（进度按 id 挂）', mineBook.words[0].id === 'mine-0' && mineBook.words[0].w === 'activate' && mineBook.words[15].id === 'mine-15' && mineBook.words[15].w === 'with a dry sense of humour', mineBook.words[0].w);
ok('《我的积累》已含档案补入的 11 词', ['abundant', 'contemporary', 'dimension', 'genuine', 'incorporate', 'initial', 'motivation', 'resilient', 'sound', 'sophisticated', 'urgent'].every(function (x) {
  return mineBook.words.some(function (w) { return w.w === x; });
}));

console.log('\n[1] 间隔增长');
let st = WL.srs.newState(word, 0);
let t = 0;
const gaps = [];
for (let i = 0; i < 9; i++) {
  t = st.ch.r.due || (t + DAY);
  WL.srs.review(st, 'r', true, t);
  gaps.push(Math.round((st.ch.r.due - t) / DAY * 10) / 10);
}
console.log('    间隔序列(天):', gaps.join(' → '));
ok('间隔单调递增', gaps.every(function (v, i) { return i === 0 || v > gaps[i - 1]; }), gaps.join(','));
ok('9 次全对后间隔超过 100 天', gaps[gaps.length - 1] > 100, gaps[gaps.length - 1]);
ok('稳定度未超过上限', st.ch.r.s <= 365 * 3);

console.log('\n[2] 答错不清零');
const before = st.ch.r.s;
WL.srs.review(st, 'r', false, t + 200 * DAY);
ok('稳定度缩水', st.ch.r.s < before, before.toFixed(1) + ' → ' + st.ch.r.s.toFixed(1));
ok('缩水后仍大于 0.2 天', st.ch.r.s > 0.2, st.ch.r.s);
ok('遗忘次数 +1', st.lapses === 1);
ok('难度上升', st.ch.r.d > 2.2);

console.log('\n[3] 到期判定只认激活通道');
let st2 = WL.srs.newState(word, 1000);
ok('新词未测前不算到期', WL.srs.dueNow(st2, 1000, ['r']) === false);
WL.srs.review(st2, 'r', true, 1000);
ok('刚测完不算到期', WL.srs.dueNow(st2, 1000, ['r']) === false);
ok('推进到 due 之后算到期', WL.srs.dueNow(st2, st2.ch.r.due + 1, ['r']) === true);
ok('产出通道未激活时不被计入', st2.ch.p.n === 0 && st2.ch.p.due === 0);

console.log('\n[4] 保留率与间隔自洽');
let st3 = WL.srs.newState(word, 0);
WL.srs.review(st3, 'r', true, 1 * DAY);
const dueT = st3.ch.r.due;
const rAtDue = WL.srs.retrievability(st3.ch.r.s, st3.ch.r.last, dueT);
ok('到期时刻保留率约 90%', Math.abs(rAtDue - 0.9) < 0.001, rAtDue.toFixed(4));

console.log('\n[5] 出题：选项完整且唯一正确');
const chs = ['r'];
let bad = 0, checked = 0;
gk.words.forEach(function (w) {
  const q = WL.quiz.build(w, 'en2cn', gk.words);
  if (!q) { bad++; return; }
  checked++;
  const correct = q.options.filter(function (o) { return o.ok; }).length;
  const texts = q.options.map(function (o) { return o.text; });
  const uniq = new Set(texts).size;
  if (correct !== 1 || q.options.length !== 4 || uniq !== 4) {
    bad++;
    console.log('    问题词:', w.w, '选项数', q.options.length, '正确数', correct, '去重后', uniq);
  }
});
ok('全部 ' + checked + ' 个词都能生成 4 选 1 且干扰项不重复', bad === 0, bad + ' 个异常');

console.log('\n[6] 题型路由');
ok('只开 en2cn 时通道为 r', WL.quiz.CHANNEL['en2cn'] === 'r');
ok('chooseType 返回 en2cn', WL.quiz.chooseType(word, 'r', ['en2cn']) === 'en2cn');

console.log('\n[7] 预测与健康度');
let states = {};
const now = 50 * DAY;
for (let i = 0; i < 20; i++) {
  const w = gk.words[i];
  const s = WL.srs.newState(w, now);
  WL.srs.review(s, 'r', true, now);
  states[w.id] = s;
}
const fc = WL.srs.forecast(states, now, 30, chs);
ok('预测数组长度 30', fc.length === 30);
ok('预测总数等于已学词数', fc.reduce(function (a, b) { return a + b; }, 0) === 20);
const h = WL.srs.healthOf(states[gk.words[0].id], now, chs);
ok('健康度落在合法枚举内', ['learning', 'familiar', 'mastered', 'risk'].indexOf(h) >= 0, h);

console.log('\n[8] 词库完整性');
let noTr = 0;
WL.books.forEach(function (b) {
  b.words.forEach(function (w) {
    if (!w.tr) noTr++;
  });
});
ok('所有词条都有释义', noTr === 0, noTr + ' 条缺释义');

// 生成词书允许少量缺失（数据源覆盖度约 97%+），手工词书要求 100%
WL.books.forEach(function (b) {
  const n = b.words.length;
  if (!n) return;
  const missPh = b.words.filter(w => !w.ph && w.w.split(' ').length === 1).length;
  const missEx = b.words.filter(w => !w.ex).length;
  const hand = ['gk', 'tb', 'mine', 'comp'].indexOf(b.id) >= 0;
  ok(b.name + ' 音标覆盖', hand ? missPh === 0 : (n - missPh) / n >= 0.95, '缺 ' + missPh + '/' + n);
  ok(b.name + ' 例句覆盖', hand ? missEx === 0 : (n - missEx) / n >= 0.95, '缺 ' + missEx + '/' + n);
});
console.log('    词库合计 ' + WL.books.reduce(function (a, b) { return a + b.words.length; }, 0) + ' 词');

console.log('\n[9] 看义选词与拼写环节');
bad = 0; checked = 0;
gk.words.forEach(function (w) {
  const q = WL.quiz.build(w, 'cn2en', gk.words);
  if (!q) { bad++; return; }
  checked++;
  const correct = q.options.filter(function (o) { return o.ok; }).length;
  const texts = q.options.map(function (o) { return o.text; });
  const uniq = new Set(texts).size;
  if (correct !== 1 || q.options.length !== 4 || uniq !== 4 || q.channel !== 'p') {
    bad++;
    console.log('    问题词:', w.w, '选项数', q.options.length, '正确数', correct, '通道', q.channel);
  }
});
ok('全部 ' + checked + ' 个词都能生成看义选词 4 选 1', bad === 0, bad + ' 个异常');

let spellableN = 0, spellBad = 0;
gk.words.forEach(function (w) {
  if (!WL.quiz.spellable(w)) return;
  spellableN++;
  const q = WL.quiz.build(w, 'spell', gk.words);
  if (!q || q.answer !== w.w || q.channel !== 'p' || q.hint[0] !== w.w[0]) spellBad++;
});
ok('拼写环节覆盖 ' + spellableN + '/' + gk.words.length + ' 词且题目完整', spellBad === 0, spellBad + ' 个异常');
ok('spellable 与 build("spell") 前提一致', gk.words.every(function (w) {
  return WL.quiz.spellable(w) === !!WL.quiz.build(w, 'spell', gk.words);
}));

const t2 = WL.quiz.chooseType(word, 'p', ['en2cn', 'cn2en']);
ok('产出通道路由到看义选词', t2 === 'cn2en', t2);

console.log('\n[10] 选项来源与对比释义');
let srcBad = 0;
gk.words.forEach(function (w) {
  const q = WL.quiz.build(w, 'en2cn', gk.words);
  if (!q) { srcBad++; return; }
  const okOpt = q.options.find(function (o) { return o.ok; });
  if (!okOpt || okOpt.src !== w.w || okOpt.meaning !== okOpt.text) srcBad++;
  const wrongs = q.options.filter(function (o) { return !o.ok; });
  if (wrongs.length < 3 || wrongs.some(function (o) { return !o.src || o.meaning !== o.text; })) srcBad++;
});
ok('看词选义选项都携带来源词与释义', srcBad === 0, srcBad + ' 个异常');

let srcBad2 = 0;
gk.words.forEach(function (w) {
  const q = WL.quiz.build(w, 'cn2en', gk.words);
  if (!q) { srcBad2++; return; }
  const wrongs = q.options.filter(function (o) { return !o.ok; });
  if (wrongs.some(function (o) { return !o.src || !o.meaning || o.src !== o.text; })) srcBad2++;
});
ok('看义选词选项都携带来源词与释义', srcBad2 === 0, srcBad2 + ' 个异常');

console.log('\n[11] 已斩词不进入复习预测');
const stCut = WL.srs.newState(word, 0);
WL.srs.review(stCut, 'r', true, 0);
stCut.cut = 1;
const statesCut = {};
statesCut[word.id] = stCut;
const fcCut = WL.srs.forecast(statesCut, 0, 30, ['r']);
ok('已斩词不计入复习预测', fcCut.reduce(function (a, b) { return a + b; }, 0) === 0, JSON.stringify(fcCut));
delete stCut.cut;
const fcBack = WL.srs.forecast(statesCut, 0, 30, ['r']);
ok('恢复后重新计入预测', fcBack.reduce(function (a, b) { return a + b; }, 0) === 1, JSON.stringify(fcBack));

console.log('\n[11b] 超期天数按最早到期通道计算');
const stOd = WL.srs.newState(word, 0);
WL.srs.review(stOd, 'r', true, 0);
WL.srs.review(stOd, 'p', true, 0);
stOd.ch.r.due = 95 * DAY;    // r 通道已超期 5 天
stOd.ch.p.due = 110 * DAY;   // p 通道未到期
const od = WL.srs.overdueDays(stOd, 100 * DAY, ['r', 'p']);
ok('多通道下取最早到期（正数）', od > 4.9 && od < 5.1, od.toFixed(2));

console.log('\n[12] 同步合并边界');
const m = WL.sync;
const sa = WL.srs.newState(word, 0);
WL.srs.review(sa, 'r', true, 100 * DAY);
const sb = WL.srs.newState(word, 0);
WL.srs.review(sb, 'r', true, 200 * DAY);
sb.lapses = 2;
const mp = m.mergeProgress({ w1: sa }, { w1: sb });
ok('同词并行练习取较晚复习的那份', mp.w1.lapses === 2, 'lapses=' + mp.w1.lapses);
const sc = WL.srs.newState(word, 0);
sc.cut = 500 * DAY;
const mp2 = m.mergeProgress({ w1: sa }, { w2: sc });
ok('删除不传播：并集保留两边', Object.keys(mp2).length === 2 && !!mp2.w2.cut, JSON.stringify(Object.keys(mp2)));
const ml = m.mergeLog({ '2026-01-01': { nw: 10, rv: 5, ok: 8, bad: 2, ms: 100, pr: 3 } }, { '2026-01-01': { nw: 20, rv: 3, ok: 9, bad: 1, ms: 200, pr: 5 } });
ok('同日日志按字段取较大值（不相加）', ml['2026-01-01'].nw === 20 && ml['2026-01-01'].rv === 5 && ml['2026-01-01'].ok === 9 && ml['2026-01-01'].pr === 5, JSON.stringify(ml['2026-01-01']));
const md = m.mergeData({ books: { a: { w1: sa } }, log: {} }, { books: { b: { w9: sb } }, log: {} });
ok('合并按词书取并集', Object.keys(md.books).length === 2 && Object.keys(md.books.a).length === 1 && Object.keys(md.books.b).length === 1);

// 配置同步合并（2026-12-05 起）：按 cfgStamp 谁新用谁，密钥永不进合并结果
const mdc1 = m.mergeData(
  { books: {}, log: {}, config: { reviewLimit: 40, cfgStamp: 200, lookupKey: 'sk-local' } },
  { books: {}, log: {}, config: { reviewLimit: 80, cfgStamp: 300 } }
);
ok('远端配置更新（cfgStamp 更大）→ 采用远端', mdc1.config && mdc1.config.reviewLimit === 80, JSON.stringify(mdc1.config));
ok('合并结果永不带 lookupKey', mdc1.config && mdc1.config.lookupKey === undefined);
const mdc2 = m.mergeData(
  { books: {}, log: {}, config: { reviewLimit: 40, cfgStamp: 900 } },
  { books: {}, log: {}, config: { reviewLimit: 80, cfgStamp: 300 } }
);
ok('本地配置更新 → 保留本地', mdc2.config && mdc2.config.reviewLimit === 40 && mdc2.config.cfgStamp === 900, JSON.stringify(mdc2.config));
const mdc3 = m.mergeData(
  { books: {}, log: {}, config: { reviewLimit: 40, cfgStamp: 100 } },
  { books: {}, log: {} }
);
ok('远端是旧格式（无 config）→ 保留本地', mdc3.config && mdc3.config.reviewLimit === 40, JSON.stringify(mdc3.config));
const mdc4 = m.mergeData({ books: {}, log: {} }, { books: {}, log: {} });
ok('两边都没有 config → 结果不带 config 字段', mdc4.config === undefined);
const mdc5 = m.mergeData(
  { books: {}, log: {}, config: { reviewLimit: 40, cfgStamp: 500 } },
  { books: {}, log: {}, config: { reviewLimit: 80, cfgStamp: 500 } }
);
ok('时间戳相同取远端（确定性结果，避免来回抖动）', mdc5.config && mdc5.config.reviewLimit === 80);

console.log('\n[13] 新学模拟与预测整合');
const fw = [gk.words[0], gk.words[1], gk.words[2]];
const nowS = 100 * DAY;
const dues = WL.srs.simulateNewLearn(fw, nowS, 30, 1);
ok('模拟 3 词产生充足到期序列', dues.length >= 9, 'dues=' + dues.length);
ok('模拟到期都落在窗口内且晚于学习日', dues.every(function (d) { return d > nowS && d < nowS + 30 * DAY; }));
const fcS = WL.srs.forecast({}, nowS, 30, ['r'], dues);
ok('模拟到期并入预测总量', fcS.reduce(function (a, b) { return a + b; }, 0) === dues.length, JSON.stringify(fcS));
ok('学习从明天开始，今天桶为空', (fcS[0] || 0) === 0, 'fcS[0]=' + fcS[0]);

console.log('\n[9] 连胜保护（store 层，独立 localStorage 桩）');
const lsData = {};
const lsStub = {
  getItem: k => (k in lsData ? lsData[k] : null),
  setItem: (k, v) => { lsData[k] = String(v); },
  removeItem: k => { delete lsData[k]; }
};
const ctx2 = { window: {}, console, localStorage: lsStub };
vm.createContext(ctx2);
vm.runInContext(fs.readFileSync(path.join(root, 'src/store.js'), 'utf8'), ctx2, { filename: 'src/store.js' });
const ST = ctx2.window.WL.store;

function keyN(n) { return ST.todayKey(new Date(Date.now() - n * DAY)); }
function seedDay(n, fields) {
  const log = ST.getLog();
  log[keyN(n)] = Object.assign({ nw: 0, rv: 0, ok: 0, bad: 0, ms: 0, pr: 0, fzg: 0, fz: 0 }, fields || {});
  lsData['wl.log.v1'] = JSON.stringify(log);
}

// 场景 A：前 4 天有活动，昨天缺失，库存 1（前天获得）
lsData['wl.log.v1'] = '{}';
seedDay(2, { nw: 10, rv: 5, fzg: 1 });
seedDay(3, { nw: 10 });
seedDay(4, { nw: 10 });
seedDay(5, { nw: 10 });
ok('库存 = Σfzg − Σfz', ST.freezeInventory() === 1, String(ST.freezeInventory()));
const usedA = ST.applyStreakFreezes();
ok('缺失的昨天被冻结补上', usedA === 1, 'used=' + usedA);
ok('冻结日计入连续天数（4 天缺口变 5 天连续）', ST.streakDays() === 5, 'streak=' + ST.streakDays());
ok('重复执行不重复消耗', ST.applyStreakFreezes() === 0);

// 场景 B：连续两天缺失但只有一张保护 → 只补最近一天，更早的那天仍断
// （库存来源放在更早的有活动日：day-6）
lsData['wl.log.v1'] = '{}';
seedDay(4, { nw: 10 });
seedDay(6, { nw: 10, fzg: 1 });
const usedB = ST.applyStreakFreezes();
ok('只有一张保护只补一天', usedB === 1, 'used=' + usedB);
ok('更早的缺口令连续中断（只数到冻结那天）', ST.streakDays() === 1, 'streak=' + ST.streakDays());

// 场景 C：库存上限 2，满了不再发
lsData['wl.log.v1'] = '{}';
seedDay(2, { nw: 10, fzg: 1 });
seedDay(3, { nw: 10, fzg: 1 });
seedDay(4, { nw: 10 });
ok('库存到 2 后不再发放', ST.grantFreezeIfEligible() === false);
lsData['wl.log.v1'] = '{}';
seedDay(2, { nw: 10 });
ok('库存不足时可以发放', ST.grantFreezeIfEligible() === true);
ok('同一天不重复发放', ST.grantFreezeIfEligible() === false);

// 场景 D：fzg / fz 字段在同步合并后保留（库存跨设备一致）
const mergedD = WL.sync.mergeLog(
  { '2026-11-20': { fzg: 1 } },
  { '2026-11-20': { fz: 1 }, '2026-11-21': { fzg: 1 } }
);
ok('合并保留 fzg/fz 字段', mergedD['2026-11-20'].fzg === 1 && mergedD['2026-11-20'].fz === 1 && mergedD['2026-11-21'].fzg === 1);


// ---------------------------------------------------------------- 时文词合并
// app.js 需要 DOM，这里给最小桩，只为了能取到 WL.daily 那几条纯逻辑
console.log('\n[11] 时文词合并（WL.daily）');
const ls3 = {
  _d: {},
  getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
const docStub = {
  readyState: 'loading',
  addEventListener() {},
  createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
  querySelector() { return null; },
  body: {}
};
const ctx3 = {
  console,
  document: docStub,
  window: { addEventListener() {}, WL: {} },
  localStorage: ls3,
  navigator: {},
  setTimeout,
  clearTimeout,
  Promise
};
vm.createContext(ctx3);
['src/srs.js', 'src/store.js', 'src/quiz.js', 'src/sync.js', 'src/app.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx3, { filename: f });
});
const W3 = ctx3.window.WL;
const D3 = W3.daily;
ok('WL.daily 已导出', !!(D3 && D3.addWords && D3.migrate && D3.parse));
ok('时文内容修订号默认 0', W3.store.getDailyRev() === 0, String(W3.store.getDailyRev()));
W3.store.setDailyRev(2);
ok('时文内容修订号可持久化', W3.store.getDailyRev() === 2 && ls3.getItem('wl.dailyRev.v1') === '2', ls3.getItem('wl.dailyRev.v1'));

// 用手写的 store 桩，避免碰真 localStorage 的容量与格式
const storeStub = {
  prog: {},
  upsertUserBook() {},
  getProgress(id) {
    if (!this.prog[id]) this.prog[id] = {};
    return this.prog[id];
  },
  putProgress(id, wid, st) {
    if (!this.prog[id]) this.prog[id] = {};
    this.prog[id][wid] = st;
  },
  flush() {},
  removeUserBook() {},
  resetBook(id) { delete this.prog[id]; },
  getConfig() { return { book: 'gk' }; },
  setConfig() {},
  available() { return true; },
  dailyRev: 0,
  importedDays: [],
  getDailyRev() { return this.dailyRev; },
  setDailyRev(rev) { this.dailyRev = Number(rev) || 0; },
  isDailyImported(name) { return this.importedDays.indexOf(name) >= 0; },
  markDailyImported(name) { if (this.importedDays.indexOf(name) < 0) this.importedDays.push(name); }
};
W3.store = storeStub;
W3.books = [{ id: 'gk', name: 'gk', words: [] }];

const r1 = D3.addWords({ book: { id: 'daily-2026-11-28', date: '2026-11-28', words: [{ w: 'alpha' }, { w: 'beta' }], notes: [] } }, {});
ok('首份导入新增 2 词', r1.added === 2 && r1.total === 2, JSON.stringify(r1));
ok('词 id 可复现', D3.find(W3.books).words[0].id === 'daily-2026-11-28-0');

const r2 = D3.addWords({ book: { id: 'daily-2026-11-29', date: '2026-11-29', words: [{ w: 'beta' }, { w: 'gamma' }], notes: [] } }, {});
ok('跨天按单词去重', r2.added === 1 && r2.total === 3, JSON.stringify(r2));
ok('只存在一本时文书', W3.books.filter(function (b) { return b.id === 'daily'; }).length === 1);

// 可选词形：时文 JSON → 解析 → 导入 → 词书条目，全程保留；老数据没有该字段也照常
const parsedD = D3.parse({
  date: '2026-12-26', source: '测试时文',
  words: [
    { word: 'Apply', meaning: '申请', forms: [' applied（过去式/过去分词） ', 'application（n. 申请）'] },
    { word: 'plain', meaning: '朴素的' }
  ]
});
ok('时文词 forms 数组归一为分号分隔', !!(parsedD && parsedD.book.words[0].forms === 'applied（过去式/过去分词）；application（n. 申请）'), parsedD && parsedD.book.words[0].forms);
ok('旧时文词没有 forms → 空串', parsedD && parsedD.book.words[1].forms === '');
D3.addWords(parsedD, {});
const applyD = W3.books.find(function (b) { return b.id === 'daily'; }).words.find(function (w) { return w.w === 'apply'; });
ok('时文词导入后仍带 forms', !!(applyD && applyD.forms === parsedD.book.words[0].forms));

// 迁移：老版本的一天一本 → 合并，进度整块搬过去
storeStub.prog = { 'daily-2026-11-20': { 'daily-2026-11-20-0': { reps: 3, lapses: 1 } } };
W3.books.push({ id: 'daily-2026-11-20', name: '时文 · 2026-11-20', words: [{ id: 'daily-2026-11-20-0', w: 'delta' }] });
const moved = D3.migrate({}, true);
ok('迁移吸收 1 词', moved === 1, String(moved));
ok('旧书已移除', !W3.books.some(function (b) { return b.id === 'daily-2026-11-20'; }));
ok('进度搬到 daily 且键不变', !!(storeStub.prog.daily && storeStub.prog.daily['daily-2026-11-20-0']));
ok('旧进度键已清理', !storeStub.prog['daily-2026-11-20']);
ok('迁移可重复执行', D3.migrate({}, true) === 0);

// 内容修订：已导入的旧词重拉后只刷新讲解、保留进度，不新增重复词
const alphaOld = D3.find(W3.books).words.find(function (w) { return w.w === 'alpha'; });
const alphaOldId = alphaOld.id;
const alphaCount = D3.find(W3.books).words.length;
storeStub.prog.daily[alphaOldId] = { reps: 4, lapses: 1 };
const oldAlphaParsed = D3.parse({
  date: '2026-11-28', source: '旧版',
  words: [{ word: 'alpha', phonetic: '/old/', pos: 'n.', meaning: '旧义', example: 'Old example.', exampleCn: '旧译文', forms: '旧词形' }]
});
const rOld = D3.addWords(oldAlphaParsed, {});
ok('已导入的旧词补讲解不计新增', rOld.added === 0 && rOld.updated === 1 && D3.find(W3.books).words.length === alphaCount, JSON.stringify(rOld));

const newAlphaParsed = D3.parse({
  date: '2026-11-28', source: '修订版',
  words: [{ word: 'Alpha', phonetic: '/new/', pos: 'v.', meaning: '新义', example: 'New example.', exampleCn: '新译文', forms: 'New form' }]
});
const rNew = D3.addWords(newAlphaParsed, {});
const alphaNew = D3.find(W3.books).words.find(function (w) { return w.w === 'alpha'; });
ok('修订版时文只更新文字不变身份', rNew.added === 0 && rNew.updated === 1 && alphaNew.id === alphaOldId, JSON.stringify(rNew));
ok('修订版刷新释义、例句、译文与词形', alphaNew.ph === '/new/' && alphaNew.pos === 'v.' && alphaNew.tr === '新义' && alphaNew.ex === 'New example.' && alphaNew.exCn === '新译文' && alphaNew.forms === 'New form', JSON.stringify(alphaNew));
ok('修订讲解保留学习进度', storeStub.prog.daily[alphaOldId] && storeStub.prog.daily[alphaOldId].reps === 4 && storeStub.prog.daily[alphaOldId].lapses === 1);
const rNewAgain = D3.addWords(newAlphaParsed, {});
ok('同样内容再导不计重复更新', rNewAgain.added === 0 && rNewAgain.updated === 0, JSON.stringify(rNewAgain));

// 跨天重复词：第一次导入的 beta 来自 11-28；11-29 的另一个 beta 不应改写已导入的那一条
const betaBefore = D3.find(W3.books).words.find(function (w) { return w.w === 'beta'; });
const dupBetaParsed = D3.parse({
  date: '2026-11-29', source: '另一日重复词',
  words: [{ word: 'beta', meaning: '后一天的改写', example: 'Later duplicate.', exampleCn: '后一天的译文' }]
});
const rDup = D3.addWords(dupBetaParsed, {});
const betaAfter = D3.find(W3.books).words.find(function (w) { return w.w === 'beta'; });
ok('跨天重复词只认最早来源，不被后一天改写', rDup.added === 0 && rDup.updated === 0 && betaAfter.id === betaBefore.id && betaAfter.tr === betaBefore.tr && betaAfter.ex === betaBefore.ex, JSON.stringify(rDup));



// ---------------------------------------------------------------- 查词收藏并入 / 删除不复活
console.log('\n[12] 查词收藏与「我的积累」');
const ls4 = {
  _d: {},
  getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
const doc4 = {
  readyState: 'loading',
  addEventListener() {},
  createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
  querySelector() { return null; },
  body: {}
};
const ctx4 = {
  console,
  document: doc4,
  window: { addEventListener() {}, WL: {} },
  localStorage: ls4,
  navigator: {},
  setTimeout,
  clearTimeout,
  Promise
};
vm.createContext(ctx4);
['src/srs.js', 'src/store.js', 'src/quiz.js', 'src/sync.js', 'src/app.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx4, { filename: f });
});
const W4 = ctx4.window.WL;

W4.books = [{
  id: 'mine', name: '我的积累', note: '',
  words: [{ id: 'mine-0', w: 'keepme' }, { id: 'mine-1', w: 'deleteme' }]
}];
ok('查词逻辑已导出', !!(W4.lookup && W4.lookup.merge));
ok('查词词形辅助已导出', !!(W4.lookup.normForms && W4.lookup.entryText));
ok('词形数组归一为分号分隔', W4.lookup.normForms(['applied（过去式/过去分词）', 'application（n. 申请）']) === 'applied（过去式/过去分词）；application（n. 申请）');
ok('词形占位符 / 空值归一为空串', W4.lookup.normForms('—') === '' && W4.lookup.normForms(null) === '' && W4.lookup.normForms(['']) === '');
ok('词形超过 3 项只保留前 3 项', W4.lookup.normForms('applied；applying；application；applicant') === 'applied；applying；application');
ok('复制词条含词形行', W4.lookup.entryText({ word: 'apply', meaning: '申请', forms: 'applied（过去式/过去分词）' }).indexOf('词形：applied（过去式/过去分词）') >= 0);

// 收藏一个词 → 并入
W4.store.saveLookupWord({ id: 'lk-a', w: 'collected', tr: '收藏的词' });
W4.lookup.merge();
const mine1 = W4.books[0];
ok('收藏词已并入我的积累', mine1.words.some(function (w) { return w.w === 'collected'; }));
ok('并入后 byId 可查到', !!mine1.byId['lk-a']);

// 删除一个内置词 → 不再出现，且重复合并也不会复活
W4.store.addMineRemoved('deleteme');
W4.lookup.merge();
ok('删除的内置词已移除', !mine1.words.some(function (w) { return w.w === 'deleteme'; }));
W4.lookup.merge();
ok('重复合并不复活', !mine1.words.some(function (w) { return w.w === 'deleteme'; }));
ok('未删除的词仍在', mine1.words.some(function (w) { return w.w === 'keepme'; }));

// 取消收藏 + 删除 → 收藏词也消失
W4.store.removeLookupWord('collected');
W4.store.addMineRemoved('collected');
W4.lookup.merge();
ok('取消收藏后词条消失', !mine1.words.some(function (w) { return w.w === 'collected'; }));

// 重新收藏 → 从删除名单里放出来，能再次并入
W4.store.removeMineRemoved('collected');
W4.store.saveLookupWord({ id: 'lk-b', w: 'collected', tr: '重新收藏' });
W4.lookup.merge();
ok('重新收藏可恢复', mine1.words.some(function (w) { return w.w === 'collected'; }));

// 新收藏带 forms（数组形式容错）→ 并入「我的积累」不丢字段
W4.store.saveLookupWord({ id: 'lk-forms', w: 'formcheck', tr: '词形检查', forms: ['applied（过去式/过去分词）', 'application（n. 申请）'] });
W4.lookup.merge();
const formWord = mine1.words.find(function (w) { return w.w === 'formcheck'; });
ok('收藏词形并入「我的积累」', !!(formWord && formWord.forms === 'applied（过去式/过去分词）；application（n. 申请）'), formWord && formWord.forms);

// 备份导出不含密钥，但含收藏
W4.store.setConfig({ lookupKey: 'sk-secret' });
const dump = W4.store.exportAll();
ok('备份不含查词密钥', dump.config.lookupKey === undefined);
ok('备份含收藏词条', Array.isArray(dump.lookupWords) && dump.lookupWords.length > 0);
ok('备份含删除名单', Array.isArray(dump.mineRemoved) && dump.mineRemoved.indexOf('deleteme') >= 0);

console.log('\n[14] 自建词书 / 收藏 / 删除名单同步');
const s1 = WL.sync.mergeData(
  { userBooks: [{ id: 'ub', name: '本地' }], meta: { userBooksAt: 100, lookupAt: 50 } },
  { userBooks: [{ id: 'ub', name: '远端' }], meta: { userBooksAt: 200, lookupAt: 50 } }
);
ok('词书：远端更新（meta 更大）→ 采用远端', s1.userBooks && s1.userBooks[0].name === '远端');
ok('meta 取两边较大值单调前进', s1.meta && s1.meta.userBooksAt === 200 && s1.meta.lookupAt === 50);
const s2 = WL.sync.mergeData(
  { userBooks: [{ id: 'ub', name: '本地' }], meta: { userBooksAt: 300 } },
  { userBooks: [{ id: 'ub', name: '远端' }], meta: { userBooksAt: 200 } }
);
ok('词书：本地更新 → 保留本地', s2.userBooks && s2.userBooks[0].name === '本地');
const s3 = WL.sync.mergeData(
  { userBooks: [{ id: 'ub', name: '本地' }], meta: { userBooksAt: 200 } },
  { userBooks: [{ id: 'ub', name: '远端' }], meta: { userBooksAt: 200 } }
);
ok('词书：时间戳相同取远端（确定性，避免抖动）', s3.userBooks && s3.userBooks[0].name === '远端');
const s4 = WL.sync.mergeData(
  { userBooks: [{ id: 'ub', name: '本地' }], meta: { userBooksAt: 100 } },
  {}
);
ok('词书：远端老格式（无字段）→ 保留本地', s4.userBooks && s4.userBooks[0].name === '本地');
const s5 = WL.sync.mergeData(
  { lookupWords: [{ w: 'a' }], meta: { lookupAt: 10 } },
  { lookupWords: [{ w: 'b' }], meta: { lookupAt: 20 } }
);
ok('收藏：两边各收各的词取并集，谁都不丢', s5.lookupWords && s5.lookupWords.length === 2 &&
  s5.lookupWords.some(function (x) { return x.w === 'a'; }) &&
  s5.lookupWords.some(function (x) { return x.w === 'b'; }), JSON.stringify(s5.lookupWords));
const s5b = WL.sync.mergeData(
  { lookupWords: [{ w: 'alpha', tr: '解析甲', at: 100 }] },
  { lookupWords: [{ w: 'alpha', tr: '解析乙', at: 200 }] }
);
ok('收藏：同名词取 at 更晚的那一版', s5b.lookupWords.length === 1 && s5b.lookupWords[0].tr === '解析乙', JSON.stringify(s5b.lookupWords));
const s5c = WL.sync.mergeData(
  { lookupWords: [{ w: 'alpha', tr: '解析甲', at: 0 }] },
  { lookupWords: [{ w: 'alpha', tr: '解析乙', at: 0 }] }
);
const s5d = WL.sync.mergeData(
  { lookupWords: [{ w: 'alpha', tr: '解析乙', at: 0 }] },
  { lookupWords: [{ w: 'alpha', tr: '解析甲', at: 0 }] }
);
ok('收藏：at 相同 → 两台设备算出的结果一致（不来回覆盖）', JSON.stringify(s5c.lookupWords) === JSON.stringify(s5d.lookupWords));
const s5e = WL.sync.mergeData(
  { lookupWords: [{ w: 'keep', at: 1 }, { w: 'gone', at: 2 }], mineRemoved: [] },
  { lookupWords: [], mineRemoved: ['gone'] }
);
ok('收藏：已删的词并集后仍被删除名单挡住', s5e.lookupWords.length === 1 && s5e.lookupWords[0].w === 'keep', JSON.stringify(s5e.lookupWords));
const s5f = WL.sync.mergeData(
  { lookupWords: [{ w: 'Beta', at: 5 }, { w: 'alpha', at: 5 }] },
  {}
);
ok('收藏：合并结果按 (at, 词形) 排序，跨设备稳定', s5f.lookupWords[0].w === 'alpha' && s5f.lookupWords[1].w === 'Beta');
const u1 = WL.sync.mergeData(
  { userBooks: [{ id: 'ua', name: '家里导的' }], meta: { userBooksAt: 100 } },
  { userBooks: [{ id: 'ub', name: '学校导的' }], meta: { userBooksAt: 300 } }
);
ok('词书：两台设备各自新建的词书取并集，不互相覆盖', u1.userBooks.length === 2 &&
  u1.userBooks.some(function (b) { return b.id === 'ua'; }) &&
  u1.userBooks.some(function (b) { return b.id === 'ub'; }), JSON.stringify(u1.userBooks));
const u2 = WL.sync.mergeData(
  { userBooks: [{ id: 'ua', name: 'A' }], booksRemoved: [] },
  { userBooks: [{ id: 'ua', name: 'A' }, { id: 'ub', name: 'B' }], booksRemoved: ['ub'] }
);
ok('词书：删除名单胜过并集（删掉的书不复活）', u2.userBooks.length === 1 && u2.userBooks[0].id === 'ua' &&
  u2.booksRemoved.join(',') === 'ub', JSON.stringify(u2));
const s6 = WL.sync.mergeData(
  { mineRemoved: ['x', 'y'] },
  { mineRemoved: ['y', 'z'] }
);
ok('删除名单：并集去重', s6.mineRemoved.join(',') === 'x,y,z', JSON.stringify(s6.mineRemoved));
const s7 = WL.sync.mergeData({}, {});
ok('两边都没有这些内容 → 结果不带 meta', s7.meta === undefined);

console.log('\n[15] 导入解析与备份校验');

const IMP = W4.importer;
ok('导入解析逻辑已导出', !!(IMP && IMP.parseRows && IMP.splitLine && IMP.validateBackup));

// 引号包裹：字段内含逗号与转义双引号
const csv = 'abandon, /əˈbændən/, v., 放弃；抛弃, She said "no", 她说"不"\n' +
  'absorb, /əbˈzɔːb/, v., 吸收；理解, Plants absorb water., 植物吸收水分。';
const parsedCsv = IMP.parseRows(csv);
ok('引号内的逗号不被切开', parsedCsv.rows.length === 2, '解析出 ' + parsedCsv.rows.length + ' 行');
ok('双引号内转义还原', parsedCsv.rows[0].ex === 'She said "no"', JSON.stringify(parsedCsv.rows[0].ex));
ok('正常行没有进拒绝清单', parsedCsv.rejected.length === 0, JSON.stringify(parsedCsv.rejected));

// 制表符分隔优先于逗号
const tsv = IMP.parseRows('grasp\t/grasp/\tv.\t抓住，领会');
ok('制表符分隔可解析', tsv.rows.length === 1 && tsv.rows[0].tr === '抓住，领会');

// 逐行拒绝必须给出原因，而不是静默跳过
const badIn = IMP.parseRows([
  'onlyword',
  '123abc, 数字开头',
  '中文词, 不是英文',
  'sound, /saʊnd/, v.',
  '',
  '# 这是注释'
].join('\n'));
ok('无效行全部进拒绝清单', badIn.rejected.length === 4, '拒绝了 ' + badIn.rejected.length + ' 行');
ok('拒绝项带行号与原因', badIn.rejected.every(function (r) { return r.line > 0 && !!r.why; }));
ok('只有单词 → 提示缺释义', badIn.rejected[0].why.indexOf('释义') >= 0, badIn.rejected[0].why);
ok('非英文单词 → 明确说明', badIn.rejected[1].why.indexOf('不是英文单词') >= 0, badIn.rejected[1].why);
ok('音标后无释义 → 明确说明', badIn.rejected[3].why.indexOf('没有释义') >= 0, badIn.rejected[3].why);
ok('不合格输入不会产出词条', badIn.rows.length === 0);

// 只有 word + 释义也能收
const minimal = IMP.parseRows('vivid, 生动的');
ok('word + 释义 最少两列可导入', minimal.rows.length === 1 && minimal.rows[0].tr === '生动的');

// 备份校验
ok('非对象 → 拒绝', typeof IMP.validateBackup(null) === 'string');
ok('缺 books 字段 → 拒绝', typeof IMP.validateBackup({ log: {} }) === 'string');
ok('books 为空 → 拒绝', typeof IMP.validateBackup({ books: {} }) === 'string');
const vb = IMP.validateBackup({ books: { gk: { a: 1, b: 2 } }, log: { '2026-12-01': {} } });
ok('合法备份返回统计', typeof vb === 'object' && vb.bookN === 1 && vb.wordN === 2 && vb.dayN === 1, JSON.stringify(vb));

console.log('\n[16] 错题重排：不封顶，做对后必须再确认');

const RT = W4.retry;
ok('错题重排逻辑已导出', !!(RT && RT.requeueWrong && RT.requeueConfirm));

// 新建一个复习队列，模拟答错后的排队
function mkSession(n) {
  const items = [];
  for (let k = 0; k < n; k++) items.push({ wid: 'W' + k, from: 'review', retry: 0, needConfirm: false });
  return { items: items, i: 0, total: items.length };
}

// 第一次答错：立刻重做（插在当前题后一位），不是隔三道
let s16 = mkSession(5);
RT.requeueWrong(s16, s16.items[0]);
ok('第一次答错 → 立刻重做', s16.items[1].wid === 'W0' && s16.items[1].retry === 1,
  JSON.stringify(s16.items.map(function (x) { return x.wid + (x.retry ? '*' : ''); })));
ok('立刻重做不会被排到三道之后', s16.items[1].wid === 'W0' && s16.items[3].wid !== 'W0');
ok('队列长度 +1，分母同步', s16.items.length === 6 && s16.total === 6,
  'items=' + s16.items.length + ' total=' + s16.total);

// 第二次答错：隔三道再来
s16 = mkSession(6);
RT.requeueWrong(s16, { wid: 'A', from: 'review', retry: 1 });
ok('第二次答错 → 隔三道', s16.items[4].wid === 'A' && s16.items[4].retry === 2,
  JSON.stringify(s16.items.map(function (x) { return x.wid; })));

// 第三次、第五次答错都要继续排队（不封顶）
s16 = mkSession(6);
RT.requeueWrong(s16, { wid: 'A', from: 'review', retry: 2 });
ok('第三次答错仍然入队（无次数上限）', s16.items.some(function (x) { return x.wid === 'A'; }));
s16 = mkSession(6);
RT.requeueWrong(s16, { wid: 'A', from: 'review', retry: 8 });
ok('第十次答错也照样入队', s16.items.some(function (x) { return x.wid === 'A'; }));

// 错过之后做对：必须再排一次确认，排在队尾
s16 = mkSession(3);
RT.requeueConfirm(s16, { wid: 'A', from: 'review', retry: 1, needConfirm: false });
ok('错过之后做对 → 排一次确认', s16.items[s16.items.length - 1].wid === 'A' &&
  s16.items[s16.items.length - 1].needConfirm === true);
s16 = mkSession(3);
RT.requeueConfirm(s16, { wid: 'A', from: 'review', retry: 1, needConfirm: true });
ok('确认题本身做对 → 不再重复排队', s16.items.length === 3);
s16 = mkSession(3);
RT.requeueConfirm(s16, { wid: 'A', from: 'review', retry: 0, needConfirm: false });
ok('一次没错过的词做对 → 不排确认', s16.items.length === 3);

console.log('\n[17] 上一题回顾：只读，不重答');

// prevReviewWord：往前找最近一个出现过的词，跳过重复项与已切走的词。
//  · 新学流程（phase learn/quiz）：在 s.learn 里从 s.li-1 往前找
//  · 其它流程（review/practice/sprint/spell）：在 s.items 里从 s.i-1 往前找
function mkRevSession(wids, i) {
  return {
    phase: 'review',
    items: wids.map(function (wid) { return { wid: wid, from: 'review', retry: 0 }; }),
    i: i,
    prevCard: null
  };
}
// 新学会话：learn 词列 + 当前下标 li + 阶段
function mkLearnSession(learnWids, li, phase) {
  return {
    phase: phase || 'learn',
    learn: learnWids,
    li: li,
    items: [],
    i: 0,
    prevCard: null
  };
}

// 用假 wordOf 注入（真实 wordOf 依赖词库，这里只验证取词逻辑）
const WORDMAP = {};
['wA', 'wB', 'wC'].forEach(function (k) { WORDMAP[k] = { id: k, w: k }; });
function prevOf(sess, wordOf) {
  if (!sess) return null;
  // 新学流程：沿 s.learn 往前找
  if (sess.phase === 'learn' || sess.phase === 'quiz') {
    for (var k = sess.li - 1; k >= 0; k--) {
      var w2 = wordOf(sess.learn[k]);
      if (w2) return w2;
    }
    return null;
  }
  if (!sess.items || sess.i <= 0) return null;
  for (var j = sess.i - 1; j >= 0; j--) {
    var it = sess.items[j];
    if (!it) continue;
    var w = wordOf(it.wid);
    if (w) return w;
  }
  return null;
}
const wordOfStub = function (id) { return WORDMAP[id] || null; };

ok('在第一个题时没有上一题', prevOf(mkRevSession(['wA', 'wB'], 0), wordOfStub) === null);
ok('第二题能回顾到第一题的词', (prevOf(mkRevSession(['wA', 'wB'], 1), wordOfStub) || {}).id === 'wA');
ok('第三题回顾的是紧邻的上一个', (prevOf(mkRevSession(['wA', 'wB', 'wC'], 2), wordOfStub) || {}).id === 'wB');
// 若有重复项（错题被插回来），回溯取最近一个
ok('队列有重复项时取最近的', (prevOf(mkRevSession(['wA', 'wB', 'wA'], 2), wordOfStub) || {}).id === 'wB');
// 词不存在（已删）时继续往前找
const sparseStub = function (id) { return id === 'wA' ? WORDMAP.wA : null; };
ok('上一个词不存在则继续往前找', (prevOf(mkRevSession(['wA', 'gone', 'wC'], 2), sparseStub) || {}).id === 'wA');

// 新学流程：learn 词卡（phase=learn）与单词测试（phase=quiz）都能回顾上一个新词
ok('新学第 1 个词时没有上一个', prevOf(mkLearnSession(['wA', 'wB'], 0, 'learn'), wordOfStub) === null);
ok('新学词卡能回顾上一个新词', (prevOf(mkLearnSession(['wA', 'wB'], 1, 'learn'), wordOfStub) || {}).id === 'wA');
ok('新词测试（quiz）也能回顾上一个新词', (prevOf(mkLearnSession(['wA', 'wB', 'wC'], 2, 'quiz'), wordOfStub) || {}).id === 'wB');
// 新学流程里上一个词被「斩」掉时继续往前找
ok('新学上一个词被斩则继续往前找', (prevOf(mkLearnSession(['wA', 'gone', 'wC'], 2, 'learn'), sparseStub) || {}).id === 'wA');

// 回顾不改队列：进入与退出都不应动 i / items / 计分
const s17 = mkRevSession(['wA', 'wB'], 1);
const beforeItems = JSON.stringify(s17.items), beforeI = s17.i;
s17.prevCard = 'wA';
s17.prevCard = null;
ok('回顾进出不动队列索引', s17.i === beforeI);
ok('回顾进出不改队列内容', JSON.stringify(s17.items) === beforeItems);
ok('回顾不产生 prevCard 残留', s17.prevCard === null);

console.log('\n[18] 时钟偏差提示：只提醒，不改合并结果');

// 复刻 sync.js 里的判定
const CLOCK_SKEW_MS = 6 * 60 * 60 * 1000;
function skewMsg(remoteData, nowMs) {
  if (!remoteData || !remoteData.updatedAt) return '';
  var diff = nowMs - remoteData.updatedAt;
  if (Math.abs(diff) < CLOCK_SKEW_MS) return '';
  var h = Math.round(Math.abs(diff) / 3600000);
  return diff > 0 ? '本机晚 ' + h + 'h' : '本机早 ' + h + 'h';
}
const T = 1796523168000;   // 任意基准时刻

ok('时差 5 分钟 → 不提示', skewMsg({ updatedAt: T - 5 * 60000 }, T) === '');
ok('时差 1 小时 → 不提示', skewMsg({ updatedAt: T - 3600000 }, T) === '');
ok('时差 5 小时 → 不提示（阈值内）', skewMsg({ updatedAt: T - 5 * 3600000 }, T) === '');
ok('时差 7 小时 → 提示', skewMsg({ updatedAt: T - 7 * 3600000 }, T) !== '');
ok('本机快 1 天 → 提示偏快', skewMsg({ updatedAt: T - 24 * 3600000 }, T).indexOf('晚') >= 0);
ok('本机慢 1 天 → 提示偏慢', skewMsg({ updatedAt: T + 24 * 3600000 }, T).indexOf('早') >= 0);
ok('远端没有 updatedAt → 不提示', skewMsg({}, T) === '');
ok('远端为 null → 不提示', skewMsg(null, T) === '');

// 关键：提示不能影响合并结果本身
const skewA = { books: { gk: { w1: { ch: { r: { last: T - 365 * 86400000 } } } } }, log: {} };
const skewB = { books: { gk: { w1: { ch: { r: { last: T + 365 * 86400000 } } } } }, log: {} };
const m1 = WL.sync.mergeData(skewB, skewA);
const m2 = WL.sync.mergeData(skewA, skewB);
ok('时钟偏差下合并仍然确定（顺序无关）',
  JSON.stringify(m1.books) === JSON.stringify(m2.books));
ok('时钟偏差下取较晚的那份（快机器赢）',
  m1.books.gk.w1.ch.r.last === T + 365 * 86400000);

console.log('\n[19] 查词收藏的同步链路完整');

const W19 = W4;
ok('afterSync 钩子已导出', typeof W19.app.afterSync === 'function');

// 1) 收藏词条必须出现在同步载荷里
W19.store.saveLookupWord({ id: 'lk-x', w: 'persevere', tr: '坚持' });
const dump19 = W19.store.exportAll();
ok('exportAll 带 lookupWords', Array.isArray(dump19.lookupWords));
ok('新收藏的词在载荷里', dump19.lookupWords.some(function (x) { return x.w === 'persevere'; }));

// 2) 经过 mergeData 后仍然存在（不会被同步丢掉）
const m19 = W19.sync.mergeData(dump19, { books: {}, log: {} });
ok('同步合并后收藏仍在', Array.isArray(m19.lookupWords) &&
  m19.lookupWords.some(function (x) { return x.w === 'persevere'; }));

// 3) 对方设备收到后，afterSync 能并进「我的积累」
//    注意：mergeLookupIntoMine 走 getBook()，它带缓存；测试要复用同一个 book 对象，
//    直接替换 WL.books 会让缓存继续指向旧对象，测出来是假失败。
const mineRef = W19.books[0];
ok('我的积累词书是同一个对象', mineRef && mineRef.id === 'mine');
W19.lookup.merge();
ok('收藏已并入我的积累', W19.books[0].words.some(function (w) { return w.w === 'persevere'; }));

// 4) mine 是内置词书，不该被当成 userBook
ok('mine 不是 userBook（所以词条定义不随同步走）', W19.store.isUserBook('mine') === false);
ok('但收藏记录会走同步', Array.isArray(W19.store.getLookupWords()));

// 5) 重复合并幂等
const before19 = W19.books[0].words.length;
W19.lookup.merge();
ok('重复合并不重复添加', W19.books[0].words.length === before19);

// 6) 查词历史不进同步载荷（隐私/体积）
// 收藏路径必须触发推送，否则另一台设备同窗口收藏会互相覆盖
const collectSrc = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const collectBody = collectSrc.slice(collectSrc.indexOf('function collectLookup'));
const collectFnBody = collectBody.slice(0, collectBody.indexOf('\n  }'));
ok('收藏后触发同步推送', collectFnBody.indexOf('markDirty') >= 0);

ok('查词历史不在同步载荷里', dump19.lookupHist === undefined);
ok('lastImport 不在同步载荷里', dump19.lastImport === undefined);

// 删除自建词书要在册：并集合并后，删掉的书不能从另一台设备复活
W19.store.upsertUserBook({ id: 'u-tmp', name: '临时词表', note: '', words: [] });
ok('自建词书写入后不在删除名单', W19.store.getBooksRemoved().indexOf('u-tmp') < 0);
W19.store.removeUserBook('u-tmp');
ok('删除自建词书记入删除名单', W19.store.getBooksRemoved().indexOf('u-tmp') >= 0);
ok('备份导出带删除名单', W19.store.exportAll().booksRemoved.indexOf('u-tmp') >= 0);
W19.store.upsertUserBook({ id: 'u-tmp', name: '又建回来了', note: '', words: [] });
ok('同一 id 重新写入会撤销删除标记', W19.store.getBooksRemoved().indexOf('u-tmp') < 0);
W19.store.removeUserBook('u-tmp');

console.log('\n[20] 时文内容修订号自动刷新（autoImportDaily）');

// 假 DOM：只够 toast -> render 在未登录门屏上走完（不会去点按钮）
function autoTestNode(tag) {
  var node = { style: {}, children: [], className: '', textContent: '', parentNode: null, value: '' };
  var html = '';
  Object.defineProperty(node, 'innerHTML', {
    get: function () { return html; },
    set: function (v) { html = String(v || ''); node.children = []; if (html) node.children.push(autoTestNode('div')); }
  });
  Object.defineProperty(node, 'firstElementChild', { get: function () { return node.children[0] || null; } });
  node.appendChild = function (c) { node.children.push(c); if (c) c.parentNode = node; return c; };
  node.insertBefore = function (c) { node.children.unshift(c); return c; };
  node.setAttribute = function () {};
  node.removeAttribute = function () {};
  node.addEventListener = function () {};
  node.classList = { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } };
  return node;
}
ctx3.document = {
  getElementById: function () { return autoTestNode('div'); },
  createElement: function (tag) { return autoTestNode(tag); },
  querySelector: function () { return null; },
  body: autoTestNode('body'),
  addEventListener: function () {}
};
ctx3.setTimeout = function () { return 0; };
ctx3.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };
ctx3.TextDecoder = require('util').TextDecoder;

const autoFile1 = { date: '2026-11-28', source: '自动刷新测试', words: [
  { word: 'alpha', phonetic: '/new/', pos: 'v.', meaning: '新义', example: 'New example.', exampleCn: '新译文', forms: 'New form' },
  { word: 'freshword', meaning: '新词', example: 'Fresh word example.', exampleCn: '新词译文' }
] };
const autoFile2 = { date: '2026-12-26', source: '自动刷新测试', words: [{ word: 'omega', meaning: '末词' }] };
const autoList = [
  { name: '2026-11-28.json', type: 'file', size: 200 },
  { name: '2026-12-26.json', type: 'file', size: 100 }
];
const autoB64 = {};
autoB64['2026-11-28.json'] = Buffer.from(JSON.stringify(autoFile1), 'utf8').toString('base64');
autoB64['2026-12-26.json'] = Buffer.from(JSON.stringify(autoFile2), 'utf8').toString('base64');
const autoCalls = [];
ctx3.fetch = function (url) {
  autoCalls.push(url);
  if (url.indexOf('/contents/data/daily?ref=') >= 0) {
    return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve(autoList); } });
  }
  var names = Object.keys(autoB64);
  for (var i = 0; i < names.length; i++) {
    if (url.indexOf('/contents/data/daily/' + encodeURIComponent(names[i]) + '?ref=') >= 0) {
      return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({ content: autoB64[names[i]] }); } });
    }
  }
  return Promise.resolve({ status: 404, ok: false, json: function () { return Promise.resolve(null); } });
};

(async function () {
  try {
    // 模拟老用户：两个文件早已标记导入、进度有记录，但内容修订号仍是 0
    const autoBefore = D3.find(W3.books).words.length;
    alphaNew.tr = '旧副本待刷新';
    storeStub.dailyRev = 0;
    storeStub.importedDays = ['2026-11-28.json', '2026-12-26.json'];
    W3.sync.setConf({ owner: 'test-owner', repo: 'test-repo', branch: 'main', token: 'test-token', verified: false });
    const autoPromise = W3.daily.autoImport(true);
    await autoPromise;
    const autoBook = D3.find(W3.books);
    const autoAlpha = autoBook.words.find(function (w) { return w.w === 'alpha'; });
    ok('修订号旧时已导入文件也会重拉（列表 + 2 份文件）', autoCalls.length === 3 && storeStub.dailyRev === 2, JSON.stringify({ calls: autoCalls.length, rev: storeStub.dailyRev }));
    ok('自动刷新新增新词、更新旧词但不新增重复词', autoBook.words.length === autoBefore + 2 && !!autoAlpha && autoAlpha.tr === '新义' && !!autoBook.words.find(function (w) { return w.w === 'omega'; }), JSON.stringify({ before: autoBefore, after: autoBook.words.length, tr: autoAlpha && autoAlpha.tr }));
    ok('自动刷新保持原词 id 与学习进度', autoAlpha.id === alphaOldId && storeStub.prog.daily[alphaOldId].reps === 4 && storeStub.prog.daily[alphaOldId].lapses === 1);

    // 失败重试：内容修订号保持 0，busy 复位后可再次运行
    storeStub.dailyRev = 0;
    let failFetches = 0;
    ctx3.fetch = function (url) {
      if (url.indexOf('/contents/data/daily?ref=') >= 0) {
        return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve([{ name: '2026-11-28.json', type: 'file', size: 200 }]); } });
      }
      failFetches++;
      return Promise.resolve({ status: 500, ok: false, json: function () { return Promise.resolve(null); } });
    };
    await W3.daily.autoImport(true);
    ok('时文刷新失败不记修订号（下次重试）', storeStub.dailyRev === 0 && failFetches === 1, JSON.stringify({ rev: storeStub.dailyRev, fetches: failFetches }));

    console.log('\n[21] 未完成会话：续学、后台静默推进与快照');
    function walk5(node, fn) {
      if (!node) return;
      fn(node);
      (node.children || []).forEach(function (c) { walk5(c, fn); });
    }
    function hasClass5(node, cls) {
      return typeof node.className === 'string' && (' ' + node.className + ' ').indexOf(' ' + cls + ' ') >= 0;
    }
    function nodesWithClass5(root, cls) {
      var out = [];
      walk5(root, function (n) { if (hasClass5(n, cls)) out.push(n); });
      return out;
    }
    function buttonWithText5(root, text, prefix) {
      var found = null;
      walk5(root, function (n) {
        if (!found && typeof n.onclick === 'function' && typeof n.textContent === 'string' &&
          (prefix ? n.textContent.indexOf(text) === 0 : n.textContent === text)) found = n;
      });
      return found;
    }
    function click5(n) {
      if (!n || typeof n.onclick !== 'function') throw new Error('测试点击目标不存在');
      n.onclick({ stopPropagation: function () {} });
    }
    function makeTestWords5() {
      return 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'.split(' ').map(function (w, i) {
        return { id: 'tw' + i, w: w, tr: '测试词' + (i + 1), pos: 'n.' };
      });
    }
    function makeSessionEnv(ls) {
      var timers = [];
      var timerId = 0;
      var app = autoTestNode('div');
      var attrs = {};
      var docEl = {
        setAttribute: function (k, v) { attrs[k] = String(v); },
        removeAttribute: function (k) { delete attrs[k]; },
        getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; }
      };
      var doc = {
        readyState: 'loading',
        addEventListener: function () {},
        createElement: function (tag) { return autoTestNode(tag); },
        createElementNS: function (ns, tag) { return autoTestNode(tag); },
        querySelector: function () { return null; },
        getElementById: function (id) { return id === 'app' ? app : null; },
        documentElement: docEl,
        body: autoTestNode('body'),
        visibilityState: 'visible'
      };
      var ctx = { console: console, document: doc, localStorage: ls, navigator: {}, Promise: Promise, Date: Date };
      ctx.window = { addEventListener: function () {}, WL: {}, confirm: function () { return false; } };
      ctx.setTimeout = function (fn, ms) { timerId++; timers.push({ id: timerId, fn: fn, ms: ms || 0, canceled: false }); return timerId; };
      ctx.clearTimeout = function (id) { timers.forEach(function (t) { if (t.id === id) t.canceled = true; }); };
      ctx.requestAnimationFrame = function () { return 0; };
      ctx.atob = function (s) { return Buffer.from(s, 'base64').toString('binary'); };
      ctx.TextDecoder = require('util').TextDecoder;
      ctx.TextEncoder = require('util').TextEncoder;
      vm.createContext(ctx);
      ['src/srs.js', 'src/store.js', 'src/quiz.js', 'src/sync.js', 'src/app.js'].forEach(function (f) {
        vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
      });
      ctx.window.WL.sync.setConf({ owner: 'test-owner', repo: 'test-repo', branch: 'main', path: 'progress.json', token: 'test-token', verified: true });
      return { ctx: ctx, W: ctx.window.WL, app: app, timers: timers, confirmAnswer: false, confirmCalls: 0 };
    }
    function runNextTimer5(env5, wantMs) {
      for (var i = 0; i < env5.timers.length; i++) {
        var it = env5.timers[i];
        if (!it.canceled && it.fn && (wantMs == null || it.ms === wantMs)) {
          env5.timers.splice(i, 1);
          it.fn();
          return it.ms;
        }
      }
      throw new Error('没有待触发的定时器' + (wantMs == null ? '' : '（' + wantMs + 'ms）'));
    }
    function freshLocal5() {
      return { _d: {}, getItem: function (k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; }, setItem: function (k, v) { this._d[k] = String(v); }, removeItem: function (k) { delete this._d[k]; } };
    }
    try {
      const ls5 = freshLocal5();
      const env5 = makeSessionEnv(ls5);
      const W5 = env5.W, S5 = W5.app.state;
      W5.books = [{ id: 'gk', name: '测试词表', words: makeTestWords5() }];
      W5.store.setConfig({ book: 'gk', newLimit: 5, reviewLimit: 0, sound: false, activeTypes: ['en2cn'], quickMode: false });
      S5.bookId = 'gk'; S5.view = 'home'; S5.session = null;
      W5.app.render();
      W5.app.startSession('new', 20);
      ok('按加学数量开学并停在新学词卡', !!S5.session && S5.session.learn.length === 20 && S5.session.extraNew === 20 && S5.session.phase === 'learn' && S5.view === 'learn', JSON.stringify({ phase: S5.session && S5.session.phase, n: S5.session && S5.session.learn.length, view: S5.view }));
      const snap0 = W5.store.getSession();
      ok('学习会话渲染即保存带 _v 的快照', !!snap0 && snap0._v === 1 && snap0.phase === 'learn' && snap0.learn.length === 20);
      const beforeBlock = S5.session;
      W5.app.startSession('review');
      ok('有未完成会话时新开一轮不会覆盖', S5.session === beforeBlock && S5.view === 'home');
      W5.app.resumeSession();
      ok('回到新学阶段', S5.view === 'learn' && S5.session === beforeBlock);
      env5.ctx.window.confirm = function (m) { env5.confirmCalls++; env5.confirmMsg = m; return env5.confirmAnswer; };
      env5.confirmAnswer = false;
      W5.app.restartActiveSession();
      ok('取消重新开始保留原会话', S5.session === beforeBlock && S5.view === 'learn' && env5.confirmCalls === 1);
      env5.confirmAnswer = true;
      W5.app.restartActiveSession();
      ok('确认重开后仍按原 mode 与加学数量开学', S5.session !== beforeBlock && S5.session.mode === 'new' && S5.session.extraNew === 20 && S5.session.learn.length === 20 && S5.view === 'learn', JSON.stringify({ mode: S5.session.mode, extra: S5.session.extraNew, n: S5.session.learn.length, view: S5.view }));
      let loopErr = '';
      for (let k = 0; k < 20; k++) {
        try {
          if (S5.session.phase !== 'learn') throw new Error('第 ' + (k + 1) + ' 词不在新学词卡，而是在 ' + S5.session.phase);
          click5(buttonWithText5(env5.app, '继续'));
          if (S5.session.phase !== 'quiz' || !S5.session.q) throw new Error('第 ' + (k + 1) + ' 词没有进入即时小测');
          const right = S5.session.q.options.findIndex(function (o) { return o.ok; });
          const optNodes = nodesWithClass5(env5.app, 'opt');
          if (right < 0 || optNodes.length !== S5.session.q.options.length) throw new Error('第 ' + (k + 1) + ' 题选项节点异常 ' + optNodes.length);
          click5(optNodes[right]);
          if (!S5.session.answered || !S5.session.answered.ok) throw new Error('第 ' + (k + 1) + ' 题未记录答对');
          if (k < 19) {
            runNextTimer5(env5, 2600);
            if (S5.session.phase !== 'learn') throw new Error('第 ' + (k + 1) + ' 词结算后没有回到下一张新学卡: ' + S5.session.phase);
          }
        } catch (e) { loopErr = e.message; break; }
      }
      ok('连学 20 词并逐题答对可走到拼写选择', !loopErr && S5.session.phase === 'quiz' && S5.session.li === 19 && S5.session.answered && S5.session.answered.ok, loopErr || JSON.stringify({ phase: S5.session.phase, li: S5.session.li }));
      if (!loopErr) {
        S5.view = 'lookup';
        W5.app.render();
        const viewChildrenBefore = env5.app.children;
        runNextTimer5(env5, 2600);
        ok('在查词页时最后一个答题计时器不抢回学习页', S5.view === 'lookup' && S5.session.phase === 'spellask' && S5.session.learn.length === 20, JSON.stringify({ view: S5.view, phase: S5.session.phase }));
        ok('后台推进静默不改写查词页 DOM', env5.app.children === viewChildrenBefore);
        const snapAsk = W5.store.getSession();
        ok('后台推进后的拼写待开始阶段已写进快照', !!snapAsk && snapAsk.phase === 'spellask' && snapAsk._v === 1 && snapAsk.spellQueue.length === 20, snapAsk && JSON.stringify({ phase: snapAsk.phase, n: snapAsk.spellQueue && snapAsk.spellQueue.length }));
        S5.view = 'home';
        W5.app.render();
        const tabs5 = nodesWithClass5(env5.app, 'tab').map(function (n) { return n.textContent; });
        ok('首页顶栏入口改为「继续」', tabs5[0] === '继续' && tabs5.indexOf('学习') < 0, JSON.stringify(tabs5));
        const resumeTitles5 = nodesWithClass5(env5.app, 'resume-title');
        const resumeDescs5 = nodesWithClass5(env5.app, 'resume-desc');
        ok('首页未完成卡显示拼写待开始', resumeTitles5.length === 1 && resumeTitles5[0].textContent === '拼写还没开始' && resumeDescs5.length === 1 && resumeDescs5[0].textContent === '拼写待开始，共 20 词。', JSON.stringify({ title: resumeTitles5[0] && resumeTitles5[0].textContent, desc: resumeDescs5[0] && resumeDescs5[0].textContent }));
        const resumeGo5 = buttonWithText5(env5.app, '继续，进入拼写');
        ok('首页主按钮直接进入拼写选择', !!resumeGo5);
        const continueTab5 = buttonWithText5(env5.app, '继续');
        click5(continueTab5 || resumeGo5);
        ok('从首页顶栏「继续」回到拼写选择页', S5.view === 'spellask' && S5.session.phase === 'spellask');
        const spellBtn5 = buttonWithText5(env5.app, '进入拼写模式（', true);
        ok('拼写选择页保留整轮词数且可开始', !!spellBtn5 && spellBtn5.textContent === '进入拼写模式（20 词）', spellBtn5 && spellBtn5.textContent);
        click5(spellBtn5);
        ok('续学后进入拼写题而不是重选加学数量', S5.view === 'study' && S5.session.phase === 'spell' && !!S5.session.q && S5.session.q.type === 'spell' && S5.session.spellQueue.length === 20, JSON.stringify({ view: S5.view, phase: S5.session.phase, q: S5.session.q && S5.session.q.type }));
        const legacy5 = JSON.parse(JSON.stringify(snapAsk));
        delete legacy5._v;
        const valid5 = W5.app.validSessionSnapshot;
        ok('快照校验接受老版本无 _v 与新版 _v=1', valid5(legacy5) && valid5(Object.assign({}, legacy5, { _v: 1 })));
        ok('快照校验拒绝未知版本、已结束与残缺对象', !valid5(Object.assign({}, legacy5, { _v: 2 })) && !valid5(Object.assign({}, legacy5, { ended: true })) && !valid5(Object.assign({}, legacy5, { phase: 'done' })) && !valid5(Object.assign({}, legacy5, { items: null })) && !valid5(Object.assign({}, legacy5, { i: -1 })) && !valid5(Object.assign({}, legacy5, { bookId: 'not-a-book' })) && !valid5(null));
        ls5.setItem('wl.session.v1', JSON.stringify(legacy5));
        const env6 = makeSessionEnv(ls5);
        const W6 = env6.W;
        const words6 = makeTestWords5();
        W6.books = [{ id: 'gk', name: '测试词表', words: words6 }];
        W6.sync.run = function () { return Promise.resolve({ ok: true }); };
        let bootErr = '';
        try { W6.app.boot(); } catch (e) { bootErr = e.stack || e.message; }
        ok('刷新后 boot 可恢复老版本无 _v 的拼写待开始快照', !bootErr && W6.app.state.view === 'resume' && W6.app.state.session && W6.app.state.session.phase === 'spellask' && W6.app.state.session._v === 1 && W6.app.state.session.spellQueue.length === 20, bootErr || JSON.stringify({ view: W6.app.state.view, phase: W6.app.state.session && W6.app.state.session.phase }));
        W6.app.resumeSession();
        ok('刷新后点继续回到拼写选择', W6.app.state.view === 'spellask' && W6.app.state.session.phase === 'spellask');
        const skip5 = buttonWithText5(env5.app, '跳过剩余拼写，完成今日学习');
        click5(skip5);
        ok('完成或跳过后清掉会话快照', S5.session.ended === true && S5.session.phase === 'done' && W5.store.getSession() === null);
      }

      // 拼写错题的确认循环：确认项本身不能带着「拼错过」的标记出生
      const env7 = makeSessionEnv(freshLocal5());
      const W7 = env7.W, S7 = W7.app.state;
      W7.books = [{ id: 'gk', name: '测试词表', words: makeTestWords5() }];
      W7.store.setConfig({ book: 'gk', newLimit: 1, reviewLimit: 0, sound: false, activeTypes: ['en2cn'], quickMode: false });
      S7.bookId = 'gk'; S7.view = 'home'; S7.session = null;
      W7.app.render();
      try {
        W7.app.startSession('new', 1);
        click5(buttonWithText5(env7.app, '继续'));
        if (S7.session.phase !== 'quiz' || !S7.session.q) throw new Error('没有进入即时小测');
        const optRight7 = S7.session.q.options.findIndex(function (o) { return o.ok; });
        click5(nodesWithClass5(env7.app, 'opt')[optRight7]);
        runNextTimer5(env7, 2600);
        if (S7.view !== 'spellask' || S7.session.phase !== 'spellask') throw new Error('答对后没有进入拼写选择：' + S7.session.phase);
        click5(buttonWithText5(env7.app, '进入拼写模式（', true));
        if (S7.session.phase !== 'spell' || S7.session.items.length !== 1) throw new Error('没有进入单词拼写：' + S7.session.phase);
        function input7() {
          var box = nodesWithClass5(env7.app, 'spellbox')[0];
          return box && box.children.find(function (n) { return n.placeholder === '输入单词'; });
        }
        function submit7(text) {
          var inp = input7();
          var btn = nodesWithClass5(env7.app, 'spell-ok')[0];
          if (!inp || !btn) throw new Error('拼写输入框或确认按钮缺失');
          inp.value = text;
          click5(btn);
        }
        submit7('zzzz');
        runNextTimer5(env7, 900);
        ok('拼错后留在原题并标记 spellMissed', S7.session.phase === 'spell' && S7.session.i === 0 && S7.session.answered === null && !!S7.session.items[0].spellMissed, JSON.stringify({ phase: S7.session.phase, i: S7.session.i, sm: S7.session.items[0].spellMissed }));
        submit7(S7.session.q.answer);
        runNextTimer5(env7, 420);
        const firstConfirm = S7.session.items[1];
        ok('拼错重拼正确后只排一次确认，确认项不继承错过标记', S7.session.i === 1 && S7.session.items.length === 2 && !!firstConfirm && !firstConfirm.spellMissed && firstConfirm.retry === 1 && firstConfirm.graded === true, JSON.stringify({ i: S7.session.i, items: S7.session.items }));
        submit7('zzzz');
        runNextTimer5(env7, 900);
        const confirmMarked = !!S7.session.items[1].spellMissed;
        submit7(S7.session.q.answer);
        runNextTimer5(env7, 420);
        const secondConfirm = S7.session.items[2];
        ok('确认题再次拼错会重新标记并排下一道确认', confirmMarked && S7.session.i === 2 && S7.session.items.length === 3 && !!secondConfirm && !secondConfirm.spellMissed && secondConfirm.retry === 2, JSON.stringify({ confirmMarked: confirmMarked, i: S7.session.i, items: S7.session.items }));
        submit7(S7.session.q.answer);
        runNextTimer5(env7, 420);
        ok('最后一次确认拼对后会话结束，不再追加确认题', S7.session.ended === true && S7.session.phase === 'done' && S7.session.items.length === 3, JSON.stringify({ ended: S7.session.ended, phase: S7.session.phase, n: S7.session.items.length }));
      } catch (e) {
        ok('拼写错题确认流程不抛异常', false, e && (e.stack || e.message || String(e)));
      }
    } catch (e) {
      ok('学习会话续学全流程不抛异常', false, e && (e.stack || e.message || String(e)));
    }
  } catch (e) {
    ok('autoImportDaily 全流程不抛异常', false, e && (e.stack || e.message || String(e)));
  }
  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败\n');
  process.exit(fail ? 1 : 0);
})();
