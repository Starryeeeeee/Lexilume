window.WL = window.WL || {};
(function (WL) {
  'use strict';

  var KEY = 'wl.sync.v1';
  var API = 'https://api.github.com';
  var PUSH_DELAY = 25000;

  var conf = null;
  var busy = false;
  var timer = null;
  var lastResult = null;

  function load() {
    if (conf) return conf;
    try {
      conf = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch (e) {
      conf = {};
    }
    conf.owner = conf.owner || 'Starryeeeeee';
    conf.repo = conf.repo || 'Lexilume';
    conf.branch = conf.branch || 'main';
    conf.path = conf.path || 'progress.json';
    return conf;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(conf)); } catch (e) { /* 忽略 */ }
  }

  function get() { return load(); }

  function setConf(patch) {
    var c = load();
    Object.keys(patch).forEach(function (k) { c[k] = patch[k]; });
    c.lastError = '';
    c.clockWarn = '';
    save();
    return c;
  }

  function configured() {
    var c = load();
    return !!(c.token && c.owner && c.repo);
  }

  function state() {
    var c = load();
    return {
      configured: configured(),
      busy: busy,
      owner: c.owner,
      repo: c.repo,
      branch: c.branch,
      path: c.path,
      hasToken: !!c.token,
      lastSync: c.lastSync || 0,
      lastError: c.lastError || '',
      verified: !!c.verified,
      pending: !!timer,
      clockWarn: c.clockWarn || '',
      result: lastResult
    };
  }

  // 同步数据体积估算（progress.json 写入前的字节数），用于上限预警
  function payloadSize() {
    try {
      var ex = WL.store.exportAll();
      return JSON.stringify({
        v: 3, updatedAt: 0, books: ex.books, log: ex.log,
        config: ex.config, userBooks: ex.userBooks, lookupWords: ex.lookupWords,
        mineRemoved: ex.mineRemoved, booksRemoved: ex.booksRemoved
      }).length;
    } catch (e) { return 0; }
  }

  /* ---------- base64（按 UTF-8 走，避免中文乱码） ---------- */

  function b64enc(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64dec(s) {
    var bin = atob(String(s).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- 合并 ---------- */

  function stamp(st) {
    if (!st || !st.ch) return 0;
    var r = st.ch.r ? (st.ch.r.last || 0) : 0;
    var p = st.ch.p ? (st.ch.p.last || 0) : 0;
    return r > p ? r : p;
  }

  // 每个词取最后一次复习更晚的那份，两边的进度都不会丢
  function mergeProgress(a, b) {
    var out = {};
    var seen = {};
    a = a || {}; b = b || {};
    Object.keys(a).forEach(function (k) { seen[k] = 1; });
    Object.keys(b).forEach(function (k) { seen[k] = 1; });
    Object.keys(seen).forEach(function (k) {
      var x = a[k], y = b[k];
      if (!x) { out[k] = y; return; }
      if (!y) { out[k] = x; return; }
      out[k] = stamp(x) >= stamp(y) ? x : y;
    });
    return out;
  }

  // 日志按天取各字段较大值，避免同一份数据来回同步被重复累加
  function mergeLog(a, b) {
    var out = {};
    var seen = {};
    a = a || {}; b = b || {};
    Object.keys(a).forEach(function (k) { seen[k] = 1; });
    Object.keys(b).forEach(function (k) { seen[k] = 1; });
    Object.keys(seen).forEach(function (k) {
      var x = a[k] || {}, y = b[k] || {};
      out[k] = {
        nw: Math.max(x.nw || 0, y.nw || 0),
        rv: Math.max(x.rv || 0, y.rv || 0),
        ok: Math.max(x.ok || 0, y.ok || 0),
        bad: Math.max(x.bad || 0, y.bad || 0),
        ms: Math.max(x.ms || 0, y.ms || 0),
        pr: Math.max(x.pr || 0, y.pr || 0),
        fzg: Math.max(x.fzg || 0, y.fzg || 0),
        fz: Math.max(x.fz || 0, y.fz || 0)
      };
    });
    return out;
  }

  function mergeData(local, remote) {
    var books = {};
    var ids = {};
    var lb = (local && local.books) || {};
    var rb = (remote && remote.books) || {};
    Object.keys(lb).forEach(function (k) { ids[k] = 1; });
    Object.keys(rb).forEach(function (k) { ids[k] = 1; });
    Object.keys(ids).forEach(function (id) {
      books[id] = mergeProgress(lb[id], rb[id]);
    });
    var out = { books: books, log: mergeLog(local && local.log, remote && remote.log) };
    // 配置（复习上限等）同样跨设备同步：按 cfgStamp 谁新用谁。
    // 老文件没有 config 字段时保持本地不动；合并结果永不带 lookupKey。
    var lc = (local && local.config) || null;
    var rc = (remote && remote.config) || null;
    if (lc || rc) {
      var cfg = ((rc && (rc.cfgStamp || 0)) >= (lc && lc.cfgStamp || 0)) ? rc : lc;
      // 只在真的拿到对象时再删，否则 lc 为空会抛「Cannot convert undefined to object」
      if (cfg) {
        delete cfg.lookupKey;
        out.config = cfg;
      }
    }
    // 自建词书 / 查词收藏：按条目并集，不再「整表谁新谁赢」——否则两台设备
    // 各自新建词表、各自收藏/导入的词会互相覆盖，只剩一边。
    var removedWords = unionMine((local && local.mineRemoved) || [], (remote && remote.mineRemoved) || []);
    var removedBooks = unionMine((local && local.booksRemoved) || [], (remote && remote.booksRemoved) || []);
    out.userBooks = mergeUserBooks(local, remote, removedBooks);
    out.lookupWords = mergeLookupWords(local, remote, removedWords);
    // 「我的积累」删除名单：并集（去重）——删除只累积，两边删过的词都不复活
    out.mineRemoved = removedWords;
    // 自建词书的删除名单：并集，删过的书不会被并集复活
    if (removedBooks.length) out.booksRemoved = removedBooks;
    // 时间戳取两边较大值单调前进，避免来回推送
    var meta = { userBooksAt: 0, lookupAt: 0 };
    [local && local.meta, remote && remote.meta].forEach(function (mm) {
      if (mm) {
        meta.userBooksAt = Math.max(meta.userBooksAt, mm.userBooksAt || 0);
        meta.lookupAt = Math.max(meta.lookupAt, mm.lookupAt || 0);
      }
    });
    if (meta.userBooksAt || meta.lookupAt) out.meta = meta;
    return out;
  }

  // 自建词书：按 id 并集。两边都有同一本时，才按 meta.userBooksAt 判哪边的版本新；
  // 平手取远端（结果确定，两台设备算出同一份，不会来回提交）。
  // 顺序按 id 排序，保证合并结果与输入顺序无关，稳定可比较。
  function mergeUserBooks(local, remote, removedIds) {
    var lv = (local && local.userBooks) || [];
    var rv = (remote && remote.userBooks) || [];
    if (!Array.isArray(lv)) lv = [];
    if (!Array.isArray(rv)) rv = [];
    var ls = (local && local.meta && local.meta.userBooksAt) || 0;
    var rs = (remote && remote.meta && remote.meta.userBooksAt) || 0;
    var preferRemote = rs >= ls;
    var map = {};
    var drop = {};
    (removedIds || []).forEach(function (id) { drop[id] = 1; });
    lv.forEach(function (b) { if (b && b.id && !drop[b.id]) map[b.id] = b; });
    rv.forEach(function (b) {
      if (!b || !b.id || drop[b.id]) return;
      if (!map[b.id] || preferRemote) map[b.id] = b;
    });
    return Object.keys(map).sort().map(function (id) { return map[id]; });
  }

  // 查词收藏（= 「我的积累」里的收藏词条）：按小写词形并集。
  // 同一个词两边都有时取 `at`（收藏时间）更晚的一份讲解；`at` 相同按内容字典序取小者，
  // 保证两台设备各自合并都得到同一份结果（否则会互相覆盖、来回提交）。
  // 结果按 (at, 词形) 升序排，已收藏列表反向展示即「新收的在上」。
  function mergeLookupWords(local, remote, removedWords) {
    var lv = (local && local.lookupWords) || [];
    var rv = (remote && remote.lookupWords) || [];
    if (!Array.isArray(lv)) lv = [];
    if (!Array.isArray(rv)) rv = [];
    var drop = {};
    (removedWords || []).forEach(function (w) { drop[String(w).toLowerCase()] = 1; });
    var map = {};
    function take(e) {
      if (!e || !e.w) return;
      var k = String(e.w).toLowerCase();
      if (drop[k]) return;
      var cur = map[k];
      if (!cur) { map[k] = e; return; }
      var at = Number(e.at) || 0;
      var ct = Number(cur.at) || 0;
      if (at > ct) { map[k] = e; return; }
      if (at < ct) return;
      // 时间相同：字符串小的胜出，结果与先来后到无关
      if (JSON.stringify(e) < JSON.stringify(cur)) map[k] = e;
    }
    lv.forEach(take);
    rv.forEach(take);
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      var d = (Number(a.at) || 0) - (Number(b.at) || 0);
      if (d) return d;
      return String(a.w).toLowerCase() < String(b.w).toLowerCase() ? -1 : 1;
    });
  }

  function unionMine(a, b) {
    var seen = {}, out = [];
    a.concat(b).forEach(function (w) {
      if (w && !seen[w]) { seen[w] = 1; out.push(w); }
    });
    return out;
  }

  /* ---------- 网络 ---------- */

  // 仅用于比较：键排序后序列化，键序差异不当作内容变化
  function stableStringify(x) {
    if (x === null || typeof x !== 'object') return JSON.stringify(x);
    if (Array.isArray(x)) return '[' + x.map(stableStringify).join(',') + ']';
    var ks = Object.keys(x).sort();
    return '{' + ks.map(function (k) {
      return JSON.stringify(k) + ':' + stableStringify(x[k]);
    }).join(',') + '}';
  }

  function headers() {
    var c = load();
    return {
      'Authorization': 'Bearer ' + c.token,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };
  }

  function fileUrl() {
    var c = load();
    return API + '/repos/' + c.owner + '/' + c.repo + '/contents/' + c.path;
  }

  function httpError(res, what) {
    if (res.status === 401) return new Error('token 无效或已过期');
    if (res.status === 403) return new Error('没有权限，或请求太频繁');
    if (res.status === 404) return new Error(what + '：仓库或路径不存在');
    if (res.status === 409) return new Error('冲突，请重试');
    return new Error(what + '失败（HTTP ' + res.status + '）');
  }

  async function fetchRemote() {
    var c = load();
    var res = await fetch(fileUrl() + '?ref=' + encodeURIComponent(c.branch) + '&t=' + Date.now(), {
      headers: headers(),
      cache: 'no-store'
    });
    if (res.status === 404) return { sha: null, data: null };
    if (!res.ok) throw httpError(res, '读取');
    var j = await res.json();
    if (!j.content) return { sha: j.sha, data: null };
    var text = b64dec(j.content);
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    return { sha: j.sha, data: data };
  }

  async function putRemote(payload, sha) {
    var c = load();
    var body = {
      message: 'sync ' + new Date().toISOString().slice(0, 16).replace('T', ' '),
      content: b64enc(payload),
      branch: c.branch
    };
    if (sha) body.sha = sha;
    var res = await fetch(fileUrl(), {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(body)
    });
    if (!res.ok) throw httpError(res, '写入');
    return res.json();
  }

  /* ---------- 时钟偏差提示 ---------- */

  // 远端文件的 updatedAt 是「写出这份数据的机器的时间」。
  // 本机现在与它相差过大，说明至少有一台机器的时钟不准。
  // 阈值取 6 小时：正常时区/夏令时差异不会超过这个数，手动调错时间才会。
  var CLOCK_SKEW_MS = 6 * 60 * 60 * 1000;

  function clockSkewMsg(remoteData) {
    if (!remoteData || !remoteData.updatedAt) return '';
    var diff = Date.now() - remoteData.updatedAt;
    if (Math.abs(diff) < CLOCK_SKEW_MS) return '';
    var h = Math.round(Math.abs(diff) / 3600000);
    return diff > 0
      ? '本机时间比同步记录晚约 ' + h + ' 小时，建议校准系统时间'
      : '本机时间比同步记录早约 ' + h + ' 小时，建议校准系统时间';
  }

  // 同步成功的统一收尾：刷新状态并检查时钟
  function markSyncOk(remoteData) {
    var c = load();
    c.lastSync = Date.now();
    c.lastError = '';
    c.verified = true;
    c.clockWarn = clockSkewMsg(remoteData);
    save();
    return c;
  }

  /* ---------- 对外 ---------- */

  async function run(silent) {
    if (!configured()) {
      lastResult = { ok: false, msg: '还没填 token' };
      return lastResult;
    }
    if (busy) return lastResult || { ok: false, msg: '正在同步中' };
    busy = true;
    try {
      var remote = await fetchRemote();
      var local = WL.store.exportAll();
      var merged = mergeData(local, remote.data);

      WL.store.importAll({
        v: 3, books: merged.books, log: merged.log, config: merged.config,
        userBooks: merged.userBooks, lookupWords: merged.lookupWords,
        mineRemoved: merged.mineRemoved, booksRemoved: merged.booksRemoved, meta: merged.meta
      });

      // 内容与远端一致就不再提交，避免每次打开页面都多一个空 commit
      if (remote.data && stableStringify(remote.data) === stableStringify(merged)) {
        // 内容没变化恰恰是时钟不准的常见表现：远端文件一直停在旧的 updatedAt 上，
        // 所以这条路径也要检查，不能只在真正提交后才检查。
        markSyncOk(remote.data);
        lastResult = { ok: true, msg: '已同步（内容无变化）' };
        return lastResult;
      }

      var payload = JSON.stringify({
        v: 3,
        updatedAt: Date.now(),
        books: merged.books,
        log: merged.log,
        config: merged.config,
        userBooks: merged.userBooks,
        lookupWords: merged.lookupWords,
        mineRemoved: merged.mineRemoved,
        booksRemoved: merged.booksRemoved,
        meta: merged.meta
      });
      try {
        await putRemote(payload, remote.sha);
      } catch (e) {
        // 别人刚写过，重拉一次再合并提交
        if (/冲突/.test(e.message)) {
          var again = await fetchRemote();
          var merged2 = mergeData(WL.store.exportAll(), again.data);
          WL.store.importAll({
            v: 3, books: merged2.books, log: merged2.log, config: merged2.config,
            userBooks: merged2.userBooks, lookupWords: merged2.lookupWords,
            mineRemoved: merged2.mineRemoved, booksRemoved: merged2.booksRemoved, meta: merged2.meta
          });
          if (again.data && stableStringify(again.data) !== stableStringify(merged2)) {
            await putRemote(JSON.stringify({
              v: 3, updatedAt: Date.now(),
              books: merged2.books, log: merged2.log, config: merged2.config,
              userBooks: merged2.userBooks, lookupWords: merged2.lookupWords,
              mineRemoved: merged2.mineRemoved, booksRemoved: merged2.booksRemoved, meta: merged2.meta
            }), again.sha);
          }
        } else {
          throw e;
        }
      }

      markSyncOk(remote.data);
      lastResult = { ok: true, msg: '已同步' };
      return lastResult;
    } catch (e) {
      var c2 = load();
      c2.lastError = e.message || '未知错误';
      // 令牌类错误撤销已验证状态；网络类错误不动它，离线时已登录用户不被锁出
      if (/token 无效|没有权限/.test(c2.lastError)) c2.verified = false;
      save();
      lastResult = { ok: false, msg: c2.lastError };
      return lastResult;
    } finally {
      busy = false;
      // 同步是双向的：拉下来的收藏词条与删除名单要立刻反映到「我的积累」，
      // 不能等下次刷新。挂在 finally 里，所有调用路径（开机/定时/手动）都覆盖到。
      if (lastResult && lastResult.ok && WL.app && WL.app.afterSync) {
        try { WL.app.afterSync(); } catch (e2) { /* 合并失败不影响同步结果 */ }
      }
      if (!silent && WL.app && WL.app.render) WL.app.render();
    }
  }

  // 答题后攒一会儿再推，避免每答一题就提交一次
  function markDirty() {
    if (!configured()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      run(true).then(function () {
        if (WL.app && WL.app.state && WL.app.state.view !== 'study') WL.app.render();
      });
    }, PUSH_DELAY);
  }

  function flushNow() {
    if (timer) { clearTimeout(timer); timer = null; }
    return run(true);
  }

  function pullOnBoot() {
    if (!configured()) return;
    run(true).then(function (r) {
      if (r.ok && WL.app && WL.app.render) WL.app.render();
    });
  }

  function clear() {
    conf = { owner: 'Starryeeeeee', repo: 'Lexilume', branch: 'main', path: 'progress.json' };
    try { localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ }
    lastResult = null;
  }

  WL.sync = {
    get: get,
    setConf: setConf,
    configured: configured,
    state: state,
    payloadSize: payloadSize,
    run: run,
    markDirty: markDirty,
    flushNow: flushNow,
    pullOnBoot: pullOnBoot,
    clear: clear,
    mergeData: mergeData,
    mergeProgress: mergeProgress,
    mergeLog: mergeLog
  };
})(window.WL);
