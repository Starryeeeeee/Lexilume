window.WL = window.WL || {};
(function (WL) {
  'use strict';

  var K = {
    config: 'wl.config.v1',
    progress: 'wl.progress.v1.',   // + bookId
    log: 'wl.log.v1',
    streak: 'wl.streak.v1',
    books: 'wl.books.v1',          // 用户自建词书（内置词书在代码里，不存这里）
    session: 'wl.session.v1',      // 未完成会话的快照（断点续学）
    daily: 'wl.daily.v1',          // 已导入的时文词表文件名
    dailyRev: 'wl.dailyRev.v1',    // 已刷新到的时文词内容修订号
    lookup: 'wl.lookup.v1',        // 查词收藏的词条（并入「我的积累」词书）
    mineDel: 'wl.mineDel.v1',      // 「我的积累」里被删掉的词（内置词删了不能复活）
    booksDel: 'wl.booksDel.v1',    // 被删掉的自建词书 id（并集同步时不能复活）
    meta: 'wl.meta.v1',           // 本地改动时间戳（userBooksAt / lookupAt，跨设备合并用）
    lastImport: 'wl.lastImport.v1',// 最近一次导入批次（用于撤销）
    lookupHist: 'wl.lookup.hist.v1'// 查词历史（本机留存，上限 50 条，不参与同步）
  };

  var DEFAULT_CONFIG = {
    cfgVersion: 3,
    book: 'gk',
    newLimit: 20,
    reviewLimit: 60,
    sound: true,
    shuffleNew: false,
    activeTypes: ['en2cn', 'cn2en'],
    quickMode: false,  // 轻量短时模式：本次只做复习，有新词就少放几个
    lookupKey: ''   // 查词用的 Agnes API Key（只存本机，不上云、不进仓库）
  };

  // 每日配额的低 / 常规两档（低档只压新学，复习上限不动，避免到期词积压）
  var QUOTA_PRESETS = { low: { newLimit: 10, reviewLimit: 40 }, normal: { newLimit: 20, reviewLimit: 60 } };

  var cache = {};
  var dirty = {};

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      console.error('存储写入失败', e);
      return false;
    }
  }

  function getConfig() {
    if (!cache.config) {
      var c = Object.assign({}, DEFAULT_CONFIG, readJSON(K.config, {}));
      if ((c.cfgVersion || 1) < 3) {
        // v3：启用「看义选词」，与基底题型构成默认题型组
        c.cfgVersion = 3;
        c.activeTypes = ['en2cn', 'cn2en'];
        writeJSON(K.config, c);
      }
      if (!c.activeTypes || !c.activeTypes.length) c.activeTypes = ['en2cn'];
      if (c.activeTypes.indexOf('en2cn') < 0) c.activeTypes.unshift('en2cn');
      cache.config = c;
    }
    return cache.config;
  }

  function setConfig(patch) {
    var c = getConfig();
    Object.assign(c, patch);
    // 记录真实改动的时刻：跨设备同步时配置按 cfgStamp「谁新用谁」合并
    // （lookupKey 是本机专属，不参与合并，改动它不刷新时间戳）
    var real = Object.keys(patch).some(function (k) { return k !== 'lookupKey' && k !== 'cfgStamp'; });
    if (real) c.cfgStamp = Date.now();
    cache.config = c;
    writeJSON(K.config, c);
    return c;
  }

  function getProgress(bookId) {
    if (!cache[bookId]) {
      cache[bookId] = readJSON(K.progress + bookId, {});
    }
    return cache[bookId];
  }

  function putProgress(bookId, wordId, state) {
    var p = getProgress(bookId);
    p[wordId] = state;
    dirty[bookId] = true;
  }

  function flush() {
    for (var bookId in dirty) {
      writeJSON(K.progress + bookId, cache[bookId]);
    }
    dirty = {};
  }

  function getLog() {
    return readJSON(K.log, {});
  }

  function todayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function bumpLog(field, n) {
    var log = getLog();
    var k = todayKey();
    if (!log[k]) log[k] = { nw: 0, rv: 0, ok: 0, bad: 0, ms: 0, pr: 0, fzg: 0, fz: 0 };
    log[k][field] = (log[k][field] || 0) + (n == null ? 1 : n);
    writeJSON(K.log, log);
    return log[k];
  }

  function getToday() {
    var log = getLog();
    return log[todayKey()] || { nw: 0, rv: 0, ok: 0, bad: 0, ms: 0 };
  }

  function streakDays() {
    var log = getLog();
    var n = 0;
    var d = new Date();
    for (var i = 0; i < 400; i++) {
      var k = todayKey(d);
      var rec = log[k];
      // 被连胜保护冻结的天也算作连续（那天是靠保护撑过去的）
      if (rec && ((rec.nw + rec.rv + (rec.pr || 0)) > 0 || rec.fz)) {
        n++;
      } else if (i > 0) {
        break;
      }
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  /* ---------- 连胜保护 ----------
     日志字段：fzg=当天获得一枚，fz=当天的连续天数靠一枚保护撑过去。
     库存 = Σfzg − Σfz，随日志同步，两台机器按天取 max 合并，天然一致。
     上限 2 枚（Duolingo 同款上限）；每完成当日目标（新学配额 + 清空到期）得一枚。 */

  var FREEZE_CAP = 2;

  function freezeInventory(log) {
    log = log || getLog();
    var n = 0;
    Object.keys(log).forEach(function (k) {
      n += (log[k].fzg || 0) - (log[k].fz || 0);
    });
    return n;
  }

  // 当日目标完成后调用；每天最多发一枚，库存封顶
  function grantFreezeIfEligible() {
    var log = getLog();
    var k = todayKey();
    var rec = log[k];
    if (rec && rec.fzg) return false;
    if (freezeInventory(log) >= FREEZE_CAP) return false;
    if (!log[k]) log[k] = { nw: 0, rv: 0, ok: 0, bad: 0, ms: 0, pr: 0, fzg: 0, fz: 0 };
    log[k].fzg = 1;
    writeJSON(K.log, log);
    return true;
  }

  // 补卡：从昨天向前，把缺失的连续天用库存逐一冻结，库存用尽即 streak 真正断掉
  // 返回本次消耗的张数
  function applyStreakFreezes() {
    var log = getLog();
    var inv = freezeInventory(log);
    if (inv <= 0) return 0;
    var used = 0;
    var d = new Date();
    d.setDate(d.getDate() - 1);
    for (var i = 0; i < 60; i++) {
      var k = todayKey(d);
      var rec = log[k];
      if (rec && ((rec.nw + rec.rv + (rec.pr || 0)) > 0)) break;   // 活动日：连续成立到这里
      if (rec && rec.fz) { d.setDate(d.getDate() - 1); continue; } // 已冻结的天：继续往前查
      if (inv <= 0) break;                                          // 缺失天且无库存：真断了
      log[k] = { nw: 0, rv: 0, ok: 0, bad: 0, ms: 0, pr: 0, fzg: 0, fz: 1 };
      inv--;
      used++;
      d.setDate(d.getDate() - 1);
    }
    if (used) writeJSON(K.log, log);
    return used;
  }

  function exportAll() {
    var cfg = Object.assign({}, getConfig());
    delete cfg.lookupKey;  // 密钥不进备份文件，避免明文落盘
    var out = { v: 1, exportedAt: Date.now(), config: cfg, books: {}, log: getLog(), userBooks: getUserBooks() };
    (WL.books || []).forEach(function (b) {
      out.books[b.id] = getProgress(b.id);
    });
    // 查词收藏与「我的积累」删除名单也要带走，否则恢复后收藏的词会消失
    out.lookupWords = getLookupWords();
    out.mineRemoved = getMineRemoved();
    out.booksRemoved = getBooksRemoved();
    out.meta = readMeta();   // 改动时间戳随载荷走，跨设备合并词书/收藏用
    return out;
  }

  function importAll(data) {
    if (!data || !data.books) throw new Error('文件格式不对');
    if (data.config) {
      // 合并而非整份覆盖：同步/备份载荷里不含 lookupKey（源头已剥），
      // 直接 writeJSON 会把本机密钥从文件里抹掉
      var cur = readJSON(K.config, {});
      Object.keys(data.config).forEach(function (k) {
        if (k === 'lookupKey') return;   // 双保险：哪怕文件里混进了密钥也不落盘
        cur[k] = data.config[k];
      });
      writeJSON(K.config, cur);
    }
    if (data.userBooks && Array.isArray(data.userBooks)) writeUserBooks(data.userBooks);
    if (Array.isArray(data.lookupWords)) writeJSON(K.lookup, data.lookupWords);
    if (Array.isArray(data.mineRemoved)) writeJSON(K.mineDel, data.mineRemoved);
    if (Array.isArray(data.booksRemoved)) writeJSON(K.booksDel, data.booksRemoved);
    // 时间戳：同步载荷带 meta → 取两边较大值（不刷 now，避免把刚采纳的远端内容标成「本机最新」）；
    // 备份恢复不带 meta → 内容刚被本地替换，刷成 now，让下次同步以本地为准
    if (data.meta && (data.meta.userBooksAt || data.meta.lookupAt)) {
      var m = readMeta();
      m.userBooksAt = Math.max(m.userBooksAt || 0, data.meta.userBooksAt || 0);
      m.lookupAt = Math.max(m.lookupAt || 0, data.meta.lookupAt || 0);
      writeJSON(K.meta, m);
    } else {
      if (data.userBooks && Array.isArray(data.userBooks)) touchMeta('userBooks');
      if (Array.isArray(data.lookupWords)) touchMeta('lookup');
    }
    Object.keys(data.books).forEach(function (id) {
      writeJSON(K.progress + id, data.books[id]);
      cache[id] = null;
    });
    if (data.log) writeJSON(K.log, data.log);
    cache = {};
    dirty = {};
  }

  function resetBook(bookId) {
    localStorage.removeItem(K.progress + bookId);
    cache[bookId] = null;
  }

  function resetAll() {
    Object.keys(K).forEach(function (k) {
      if (k === 'progress') {
        Object.keys(localStorage).forEach(function (key) {
          if (key.indexOf(K.progress) === 0) localStorage.removeItem(key);
        });
      } else {
        localStorage.removeItem(K[k]);
      }
    });
    cache = {};
    dirty = {};
  }

  /* 用户自建词书的持久化：导入、重命名、删除时调用；内置词书不走这里 */
  function getUserBooks() {
    return readJSON(K.books, []);
  }

  function writeUserBooks(list) {
    writeJSON(K.books, list);
  }

  /* 本地改动时间戳：跨设备合并自建词书/查词收藏时「谁新用谁」的依据 */
  function readMeta() {
    return readJSON(K.meta, {});
  }

  function touchMeta(name) {
    var m = readMeta();
    m[name + 'At'] = Date.now();
    writeJSON(K.meta, m);
  }

  function saveUserBooks(list) {
    writeUserBooks(list);
    touchMeta('userBooks');
  }

  function upsertUserBook(book) {
    var list = getUserBooks().filter(function (b) { return b.id !== book.id; });
    list.push(book);
    removeBooksRemoved(book.id);   // 同一 id 重新写入，撤销之前的删除标记
    saveUserBooks(list);
  }

  // 删除词书同时记进删除名单：同步按并集合并后，删掉的书不会从另一台设备复活
  function removeUserBook(bookId) {
    saveUserBooks(getUserBooks().filter(function (b) { return b.id !== bookId; }));
    addBooksRemoved(bookId);
  }

  function isUserBook(bookId) {
    return getUserBooks().some(function (b) { return b.id === bookId; });
  }

  /* 未完成会话的快照：每次渲染时保存，重启后可断点续学 */
  function saveSession(snapshot) {
    writeJSON(K.session, snapshot);
  }

  function getSession() {
    return readJSON(K.session, null);
  }

  function removeSession() {
    try { localStorage.removeItem(K.session); } catch (e) { /* 忽略 */ }
  }

  /* 时文词表导入记录：文件名维度的去重 */
  function getDailyImported() {
    return readJSON(K.daily, []);
  }

  function isDailyImported(name) {
    return getDailyImported().indexOf(name) >= 0;
  }

  function markDailyImported(name) {
    var list = getDailyImported();
    if (list.indexOf(name) < 0) {
      list.push(name);
      writeJSON(K.daily, list);
    }
  }

  /* 时文词内容修订号：老用户本地词条是已导入的旧副本，升级后需要重拉一次修订版内容 */
  function getDailyRev() {
    var n = readJSON(K.dailyRev, 0);
    return Number(n) || 0;
  }

  function setDailyRev(rev) {
    writeJSON(K.dailyRev, Number(rev) || 0);
  }

  /* 查词收藏：把讲解里整理的词条存下来，启动时并入「我的积累」词书 */
  function getLookupWords() {
    return readJSON(K.lookup, []);
  }

  function saveLookupWord(word) {
    var list = getLookupWords();
    // 按小写去重；重收同一个词时保留最新一版讲解
    var key = (word.w || '').toLowerCase();
    list = list.filter(function (x) { return (x.w || '').toLowerCase() !== key; });
    // at：这次收藏/改讲解的时间。跨设备按词并集时用它决定同名词取哪一版
    var entry = Object.assign({}, word);
    entry.at = Date.now();
    list.push(entry);
    writeJSON(K.lookup, list);
    touchMeta('lookup');
    return list;
  }

  function removeLookupWord(wordText) {
    var key = (wordText || '').toLowerCase();
    saveLookupWords(getLookupWords().filter(function (x) {
      return (x.w || '').toLowerCase() !== key;
    }));
    touchMeta('lookup');
  }

  function saveLookupWords(list) {
    writeJSON(K.lookup, list);
  }

  function hasLookupWord(wordText) {
    var key = (wordText || '').toLowerCase();
    return getLookupWords().some(function (x) { return (x.w || '').toLowerCase() === key; });
  }

  /* 「我的积累」删除名单：内置词也要记住删过，否则刷新会复活 */
  function getMineRemoved() {
    return readJSON(K.mineDel, []);
  }

  function saveMineRemoved(list) {
    writeJSON(K.mineDel, list);
  }

  function addMineRemoved(wordText) {
    var key = (wordText || '').toLowerCase();
    if (!key) return;
    var list = getMineRemoved();
    if (list.indexOf(key) < 0) {
      list.push(key);
      saveMineRemoved(list);
    }
  }

  function removeMineRemoved(wordText) {
    var key = (wordText || '').toLowerCase();
    saveMineRemoved(getMineRemoved().filter(function (x) { return x !== key; }));
  }

  /* 自建词书删除名单：并集同步下，删掉的词书靠这里不复生 */
  function getBooksRemoved() {
    return readJSON(K.booksDel, []);
  }

  function saveBooksRemoved(list) {
    writeJSON(K.booksDel, list);
  }

  function addBooksRemoved(bookId) {
    if (!bookId) return;
    var list = getBooksRemoved();
    if (list.indexOf(bookId) < 0) {
      list.push(bookId);
      saveBooksRemoved(list);
    }
  }

  function removeBooksRemoved(bookId) {
    if (!bookId) return;
    saveBooksRemoved(getBooksRemoved().filter(function (x) { return x !== bookId; }));
  }


  /* 导入批次撤销：记住最近一次导入写进去的词 id，误导入后一键移除 */
  function saveLastImport(batch) {
    writeJSON(K.lastImport, batch);
  }

  function getLastImport() {
    return readJSON(K.lastImport, null);
  }

  function clearLastImport() {
    try { localStorage.removeItem(K.lastImport); } catch (e) { /* 忽略 */ }
  }

  /* 查词历史：刷新不丢，上限 50 条，只存本机（不进同步、不进备份） */
  var HIST_MAX = 50;

  function getLookupHistory() {
    return readJSON(K.lookupHist, []);
  }

  function pushLookupHistory(word, result) {
    var key = String(word || '').toLowerCase();
    if (!key) return [];
    var list = getLookupHistory().filter(function (h) { return h.w !== key; });
    list.unshift({
      w: key,
      at: Date.now(),
      tr: (result && result.meaning) || '',
      ph: (result && result.phonetic) || '',
      pos: (result && result.pos) || ''
    });
    list = list.slice(0, HIST_MAX);
    writeJSON(K.lookupHist, list);
    return list;
  }

  function clearLookupHistory() {
    try { localStorage.removeItem(K.lookupHist); } catch (e) { /* 忽略 */ }
  }

  function usage() {
    var total = 0;
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('wl.') === 0) total += (localStorage.getItem(k) || '').length;
      });
    } catch (e) { return -1; }
    return total;
  }

  var availCache = null;

  // 真正写一次再读回来，比只判断 localStorage 是否存在可靠
  function available() {
    if (availCache !== null) return availCache;
    try {
      var k = '__wl_probe__';
      localStorage.setItem(k, '1');
      availCache = localStorage.getItem(k) === '1';
      localStorage.removeItem(k);
    } catch (e) {
      availCache = false;
    }
    return availCache;
  }

  function origin() {
    try { return location.origin || location.protocol; } catch (e) { return '未知'; }
  }

  WL.store = {
    QUOTA_PRESETS: QUOTA_PRESETS,
    getConfig: getConfig,
    setConfig: setConfig,
    getProgress: getProgress,
    putProgress: putProgress,
    flush: flush,
    bumpLog: bumpLog,
    getLog: getLog,
    getToday: getToday,
    todayKey: todayKey,
    streakDays: streakDays,
    freezeInventory: freezeInventory,
    grantFreezeIfEligible: grantFreezeIfEligible,
    applyStreakFreezes: applyStreakFreezes,
    exportAll: exportAll,
    importAll: importAll,
    resetBook: resetBook,
    resetAll: resetAll,
    getUserBooks: getUserBooks,
    saveUserBooks: saveUserBooks,
    upsertUserBook: upsertUserBook,
    removeUserBook: removeUserBook,
    isUserBook: isUserBook,
    saveSession: saveSession,
    getSession: getSession,
    removeSession: removeSession,
    getDailyImported: getDailyImported,
    isDailyImported: isDailyImported,
    markDailyImported: markDailyImported,
    getDailyRev: getDailyRev,
    setDailyRev: setDailyRev,
    getLookupWords: getLookupWords,
    saveLookupWord: saveLookupWord,
    removeLookupWord: removeLookupWord,
    saveLookupWords: saveLookupWords,
    hasLookupWord: hasLookupWord,
    getMineRemoved: getMineRemoved,
    addMineRemoved: addMineRemoved,
    removeMineRemoved: removeMineRemoved,
    getBooksRemoved: getBooksRemoved,
    addBooksRemoved: addBooksRemoved,
    removeBooksRemoved: removeBooksRemoved,
    saveLastImport: saveLastImport,
    getLastImport: getLastImport,
    clearLastImport: clearLastImport,
    getLookupHistory: getLookupHistory,
    pushLookupHistory: pushLookupHistory,
    clearLookupHistory: clearLookupHistory,
    usage: usage,
    available: available,
    origin: origin
  };
})(window.WL);
