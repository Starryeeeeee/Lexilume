// 完形高频：由 tools/comp-src.json 生成 data/books.js 里的 COMP（完形高频）数组
// 用法：node tools/build-comp.js     （内嵌音标由词库已有音标拼出 + 下表人工补）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..') + path.sep;
const TMP = __dirname + path.sep;

// 1) 词库音标字典（books.js + books-generated.js）
const sb = { window: {} };
vm.createContext(sb);
vm.runInContext(fs.readFileSync(ROOT + 'data/books.js', 'utf8'), sb);
vm.runInContext(fs.readFileSync(ROOT + 'data/books-generated.js', 'utf8'), sb);
const dict = {};
sb.window.WL.books.forEach(b => b.words.forEach(w => {
  if (!w.ph) return;
  const k = w.w.toLowerCase().trim();
  if (dict[k]) return;
  dict[k] = w.ph;
}));

// 单词语音标（人工给定）
const SINGLE_IPA = {
  'fulfill': '/fʊlˈfɪl/', 'donate': '/dəʊˈneɪt/', 'hinder': '/ˈhɪndə/',
  'cooperation': '/kəʊˌɒpəˈreɪʃn/', 'favor': '/ˈfeɪvə/',
  'astonished': '/əˈstɒnɪʃt/', 'confused': '/kənˈfjuːzd/', 'depressed': '/dɪˈprest/',
  'determined': '/dɪˈtɜːmɪnd/', 'disappointed': '/ˌdɪsəˈpɔɪntɪd/', 'discouraged': '/dɪsˈkʌrɪdʒd/',
  'embarrassed': '/ɪmˈbærəst/', 'envious': '/ˈenviəs/', 'exhausted': '/ɪɡˈzɔːstɪd/',
  'frightened': '/ˈfraɪtnd/', 'frustrated': '/frʌˈstreɪtɪd/', 'inspired': '/ɪnˈspaɪəd/',
  'alarming': '/əˈlɑːmɪŋ/', 'annoying': '/əˈnɔɪɪŋ/', 'demanding': '/dɪˈmɑːndɪŋ/',
  'nonetheless': '/ˌnʌnðəˈles/', 'seminar': '/ˈsemɪnɑː/', 'algorithm': '/ˈælɡərɪðəm/',
  'renewable': '/rɪˈnjuːəbl/', 'sustainable': '/səˈsteɪnəbl/', 'ecosystem': '/ˈiːkəʊsɪstəm/',
  'diversity': '/daɪˈvɜːsəti/', 'globalization': '/ˌɡləʊbəlaɪˈzeɪʃn/', 'pandemic': '/pænˈdemɪk/',
  'vaccine': '/ˈvæksiːn/', 'entrepreneur': '/ˌɒntrəprəˈnɜː/', 'bankruptcy': '/ˈbæŋkrʌptsi/',
  'cyberspace': '/ˈsaɪbəspeɪs/', 'AI': '/ˌeɪ ˈaɪ/', 'VR': '/ˌviː ˈɑː/',
  'programming': '/ˈprəʊɡræmɪŋ/', 'heritage': '/ˈherɪtɪdʒ/', 'aesthetic': '/iːsˈθetɪk/',
  'symbolism': '/ˈsɪmbəlɪzəm/', 'corruption': '/kəˈrʌpʃn/', 'diplomacy': '/dɪˈpləʊməsi/',
  'biodiversity': '/ˌbaɪəʊdaɪˈvɜːsəti/', 'sustainability': '/səˌsteɪnəˈbɪləti/'
};
// 短语里词库缺的料（人工补）
const TOKEN_IPA = {
  'according': '/əˈkɔːdɪŋ/', 'attack': '/əˈtæk/', 'cultural': '/ˈkʌltʃərəl/', 'emissions': '/ɪˈmɪʃnz/',
  'extent': '/ɪkˈstent/', 'favor': '/ˈfeɪvə/', 'follows': '/ˈfɒləʊz/', 'from': '/frɒm/',
  'heritage': '/ˈherɪtɪdʒ/', 'honor': '/ˈɒnə/', 'is': '/ɪz/', 'owing': '/ˈəʊɪŋ/',
  'resources': '/rɪˈzɔːsɪz/', 'rights': '/raɪts/', 'sooner': '/ˈsuːnə/', 'speaking': '/ˈspiːkɪŋ/',
  'terms': '/tɜːmz/', 'thanks': '/θæŋks/', "what's": '/wɒts/', 'words': '/wɜːdz/'
};

function bare(ph) {
  // 取第一个斜线区间：'/ʌp/' -> 'ʌp'；异常值原样去掉首尾斜线
  const m = String(ph).match(/\/([^\/]+)\//);
  return m ? m[1].trim() : String(ph).replace(/^\/|\/$/g, '').trim();
}

function phrasePh(phrase) {
  const toks = phrase.toLowerCase().replace(/\/|\.\.\./g, ' ').split(/\s+/).filter(Boolean);
  const parts = [];
  for (const t of toks) {
    let p = TOKEN_IPA[t] || (dict[t] ? dict[t] : '');
    if (!p) return { ph: '', miss: t };
    parts.push(bare(p));
  }
  return { ph: '/' + parts.join(' ') + '/', miss: null };
}

// 2) 清单与人工词条
const authored = JSON.parse(fs.readFileSync(TMP + 'comp-src.json', 'utf8'));
const order = authored.map(function (r) { return { w: r[0] }; });
console.log('清单', order.length, '人工条目', authored.length);

const byExact = {};
authored.forEach(r => { byExact[r[0]] = r; });

const missing = [];
const extras = new Set(Object.keys(byExact));
const warns = [];
const rows = [];
order.forEach(o => {
  const r = byExact[o.w];
  if (!r) { missing.push(o.w); return; }
  extras.delete(o.w);
  let ph = '';
  if (!/\s/.test(o.w)) {
    ph = SINGLE_IPA[o.w] || (dict[o.w.toLowerCase()] ? bare(dict[o.w.toLowerCase()]) : '');
    if (!ph) warns.push('单词缺音标: ' + o.w);
    else ph = '/' + ph.replace(/^\/|\/$/g, '') + '/';
  } else {
    const got = phrasePh(o.w);
    if (!got.ph) warns.push('短语音标拼不出: ' + o.w + '（缺 ' + got.miss + '）');
    ph = got.ph;
  }
  rows.push([o.w, ph, r[1], r[2], r[3], r[4]]);
});
if (missing.length) console.log('人工条目缺:', missing.length, missing.join(' | '));
if (extras.size) console.log('多余人工条目:', [...extras].join(' | '));
if (warns.length) console.log('音标警告:\n ' + warns.join('\n '));

function q(s) {
  return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}
const body = rows.map(r => '    [' + r.map(q).join(', ') + ']').join(',\n');

let src = fs.readFileSync(ROOT + 'data/books.js', 'utf8');
const eol = /\r\n/.test(src) ? '\r\n' : '\n';
const a0 = src.indexOf('  var COMP = [');
const mark = src.indexOf('  // __COMP_END__', a0);
const closeIdx = src.lastIndexOf('  ];', mark);
if (a0 < 0 || mark < 0 || closeIdx < a0) throw new Error('找不到 COMP 标记');
const out = '  var COMP = [' + eol + body.replace(/\n/g, eol) + eol + '  ];';
src = src.slice(0, a0) + out + src.slice(closeIdx + 5);
fs.writeFileSync(ROOT + 'data/books.js', src);
console.log('已写入 data/books.js，条目', rows.length, '换行', JSON.stringify(eol));
