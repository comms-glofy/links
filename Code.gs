/**
 * Glofy · Links — backend (Google Apps Script, bound to the "Glofy Links - Insights" Google Sheet)
 *
 * One web app, five actions (POST, body = JSON as text/plain):
 *   track    public  — records a page view or a click from glofy.co/links
 *   login    admin   — checks the admin password
 *   content  admin   — reads content.json straight from GitHub (no cache)
 *   publish  admin   — commits a new content.json to GitHub (the page rebuilds itself)
 *   stats    admin   — returns aggregated insights for 7 / 30 / 90 days
 *
 * Script properties (Project Settings → Script properties):
 *   GITHUB_TOKEN    fine-grained token, Contents: Read and write on comms-glofy/links only
 *   ADMIN_PASSWORD  shared password for the Comms team
 *   Optional: GITHUB_OWNER (comms-glofy), GITHUB_REPO (links), GITHUB_BRANCH (main),
 *             TIMEZONE (America/Argentina/Buenos_Aires)
 *
 * No cookies, no IPs, no personal data: visitors are counted with an anonymous random id.
 */

const EVENTS = 'events';
const PUBLISH_LOG = 'publish_log';
const HEAD = ['timestamp', 'type', 'target', 'visitor', 'session', 'utm_source', 'utm_medium', 'utm_campaign', 'referrer', 'in_app', 'device', 'lang'];

function cfg_() {
  const p = PropertiesService.getScriptProperties();
  return {
    token: p.getProperty('GITHUB_TOKEN'),
    password: p.getProperty('ADMIN_PASSWORD'),
    owner: p.getProperty('GITHUB_OWNER') || 'comms-glofy',
    repo: p.getProperty('GITHUB_REPO') || 'links',
    branch: p.getProperty('GITHUB_BRANCH') || 'main',
    tz: p.getProperty('TIMEZONE') || 'America/Argentina/Buenos_Aires',
  };
}

/** Run once from the editor: creates the sheets and checks the configuration. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  [[EVENTS, HEAD], [PUBLISH_LOG, ['timestamp', 'author', 'commit']]].forEach(([name, head]) => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); }
  });
  const c = cfg_();
  Logger.log('GITHUB_TOKEN: ' + (c.token ? 'ok' : 'MISSING'));
  Logger.log('ADMIN_PASSWORD: ' + (c.password ? 'ok' : 'MISSING'));
  if (c.token) Logger.log('GitHub read test: ' + (readContent_().sha ? 'ok' : 'failed'));
}

function doGet() { return out_({ ok: true, service: 'glofy-links' }); }

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad_request' }); }
  try {
    if (d.action === 'track') return out_(track_(d));
    const a = auth_(d);
    if (!a.ok) return out_(a);
    if (d.action === 'login') return out_({ ok: true });
    if (d.action === 'content') return out_(Object.assign({ ok: true }, readContent_()));
    if (d.action === 'publish') return out_(publish_(d));
    if (d.action === 'stats') return out_(stats_(d));
    return out_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clip_(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').slice(0, n || 80); }

/* ---------------- Tracking ---------------- */
function track_(d) {
  if (d.type !== 'view' && d.type !== 'click') return { ok: false };
  const target = clip_(d.target, 40).toLowerCase();
  if (target && !/^[a-z0-9-]+$/.test(target)) return { ok: false };
  const sid = clip_(d.sid, 24);
  const cache = CacheService.getScriptCache();
  const k = 'r_' + sid, n = Number(cache.get(k) || 0);
  if (n > 150) return { ok: false, error: 'rate' };              // one session cannot flood the sheet
  cache.put(k, String(n + 1), 21600);
  const sh = SpreadsheetApp.getActive().getSheetByName(EVENTS);
  sh.appendRow([new Date(), d.type, target, clip_(d.vid, 24), sid, clip_(d.src).toLowerCase(), clip_(d.med).toLowerCase(),
    clip_(d.cmp).toLowerCase(), clip_(d.ref, 60).toLowerCase(), clip_(d.app, 20), clip_(d.dev, 10), clip_(d.lang, 5)]);
  return { ok: true };
}

/* ---------------- Auth ---------------- */
function auth_(d) {
  const c = cfg_();
  if (!c.password) return { ok: false, error: 'ADMIN_PASSWORD is not set in Script properties' };
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= 8) return { ok: false, error: 'locked', message: 'Too many attempts. Try again in 10 minutes.' };
  if (String(d.password || '') !== c.password) {
    cache.put('fails', String(fails + 1), 600);
    return { ok: false, error: 'wrong_password' };
  }
  return { ok: true };
}

/* ---------------- GitHub ---------------- */
function gh_(method, path, body) {
  const c = cfg_();
  if (!c.token) throw new Error('GITHUB_TOKEN is not set in Script properties');
  const res = UrlFetchApp.fetch('https://api.github.com/repos/' + c.owner + '/' + c.repo + path, {
    method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    payload: body ? JSON.stringify(body) : undefined,
  });
  const code = res.getResponseCode();
  const json = JSON.parse(res.getContentText() || '{}');
  if (code === 401) throw new Error('The GitHub token expired or was revoked. Create a new one and update GITHUB_TOKEN.');
  if (code === 409) throw new Error('conflict');
  if (code >= 300) throw new Error('GitHub ' + code + ': ' + (json.message || ''));
  return json;
}

function readContent_() {
  const c = cfg_();
  const f = gh_('get', '/contents/content.json?ref=' + encodeURIComponent(c.branch));
  const text = Utilities.newBlob(Utilities.base64Decode(f.content.replace(/\n/g, ''))).getDataAsString('UTF-8');
  return { content: JSON.parse(text), sha: f.sha };
}

const URL_RE = /^https:\/\/[^\s<>"']+$/i;
function validate_(c) {
  const errs = [];
  const need = (v, label, max) => { if (!v || !String(v).trim()) errs.push(label + ' is empty'); else if (String(v).length > max) errs.push(label + ' is too long'); };
  const url = (v, label) => { if (!URL_RE.test(String(v || ''))) errs.push(label + ' must be a full https:// link'); };
  if (!c || typeof c !== 'object') return ['Invalid content'];
  need(c.profile && c.profile.title, 'Headline', 90);
  need(c.profile && c.profile.intro, 'Intro', 360);
  (c.links || []).forEach((l, i) => { need(l.title, 'Link ' + (i + 1) + ' title', 60); url(l.url, 'Link "' + (l.title || i + 1) + '"');
    (l.options || []).forEach((o) => url(o.url, 'Option "' + (o.label || '') + '"')); });
  if (c.askAi) { need(c.askAi.prompt, 'AI question', 1400); (c.askAi.assistants || []).forEach((a) => url(a.url, 'Assistant "' + (a.name || '') + '"')); }
  (c.social || []).forEach((s) => url(s.url, 'Social "' + (s.name || '') + '"'));
  if (c.clutch && c.clutch.show !== false) url(c.clutch.url, 'Clutch link');
  if (JSON.stringify(c).length > 100000) errs.push('Content is too large');
  return errs;
}

function publish_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const c = cfg_();
    const content = d.content;
    const errs = validate_(content);
    if (errs.length) return { ok: false, error: 'invalid', details: errs };
    const now = readContent_();
    if (d.sha && d.sha !== now.sha) return { ok: false, error: 'conflict', message: 'Someone published a newer version. Reload to see it before publishing.' };
    const author = clip_(d.author || 'Comms', 40);
    content.updatedAt = new Date().toISOString();
    content.updatedBy = author;
    const text = JSON.stringify(content, null, 2) + '\n';
    const r = gh_('put', '/contents/content.json', {
      message: 'Update links — ' + author,
      content: Utilities.base64Encode(text, Utilities.Charset.UTF_8),
      sha: now.sha, branch: c.branch,
    });
    const log = SpreadsheetApp.getActive().getSheetByName(PUBLISH_LOG);
    if (log) log.appendRow([new Date(), author, r.commit && r.commit.html_url]);
    return { ok: true, sha: r.content.sha, commit: r.commit && r.commit.html_url, updatedAt: content.updatedAt };
  } finally { lock.releaseLock(); }
}

/* ---------------- Insights ---------------- */
function sourceOf_(src, ref, app) {
  if (src) return src;
  if (app) return app.replace('-app', '');
  if (!ref) return 'direct';
  if (/instagram/.test(ref)) return 'instagram';
  if (/linkedin|lnkd\.in/.test(ref)) return 'linkedin';
  if (/facebook|fb\.me/.test(ref)) return 'facebook';
  if (/^t\.co$|twitter|x\.com/.test(ref)) return 'x';
  if (/google\./.test(ref)) return 'google';
  if (/chatgpt|openai|perplexity|claude|gemini|copilot/.test(ref)) return 'ai assistants';
  if (/glofy/.test(ref)) return 'glofy.co';
  return ref;
}

function stats_(d) {
  const c = cfg_();
  const days = [7, 30, 90].indexOf(Number(d.days)) >= 0 ? Number(d.days) : 30;
  const DAY = 86400000;
  const fmt = (t) => Utilities.formatDate(new Date(t), c.tz, 'yyyy-MM-dd');
  const today = fmt(Date.now());
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(fmt(Date.now() - i * DAY));
  const prevKeys = {};
  for (let i = 2 * days - 1; i >= days; i--) prevKeys[fmt(Date.now() - i * DAY)] = 1;
  const inCur = {}; keys.forEach((k) => (inCur[k] = 1));

  const blank = () => ({ views: 0, clicks: 0, visitors: {}, sessions: {}, clickSessions: {} });
  const cur = blank(), prev = blank();
  const daily = {}; keys.forEach((k) => (daily[k] = { v: 0, c: 0 }));
  const targets = {}, sources = {}, campaigns = {}, devices = {}, sessionSource = {};

  const sh = SpreadsheetApp.getActive().getSheetByName(EVENTS);
  const n = sh.getLastRow() - 1;
  const rows = n > 0 ? sh.getRange(2, 1, n, HEAD.length).getValues() : [];
  // views first, so clicks can inherit the source of their session
  rows.sort((a, b) => (a[1] === b[1] ? 0 : a[1] === 'view' ? -1 : 1));
  rows.forEach((r) => {
    const t = r[0] instanceof Date ? r[0] : new Date(r[0]);
    if (isNaN(t)) return;
    const k = fmt(t);
    const bucket = inCur[k] ? cur : prevKeys[k] ? prev : null;
    if (!bucket) return;
    const type = r[1], target = r[2], vid = r[3], sid = r[4];
    if (type === 'view') {
      bucket.views++; bucket.visitors[vid] = 1; bucket.sessions[sid] = 1;
      if (bucket === cur) {
        daily[k].v++;
        const s = sourceOf_(r[5], r[8], r[9]);
        sessionSource[sid] = { s: s, cmp: r[7] };
        sources[s] = (sources[s] || 0) + 1;
        if (r[7]) { campaigns[r[7]] = campaigns[r[7]] || { v: 0, c: 0, src: s }; campaigns[r[7]].v++; }
        devices[r[10] || 'unknown'] = (devices[r[10] || 'unknown'] || 0) + 1;
      }
    } else if (type === 'click') {
      bucket.clicks++; bucket.clickSessions[sid] = 1;
      if (bucket === cur) {
        daily[k].c++;
        targets[target] = (targets[target] || 0) + 1;
        const ss = sessionSource[sid];
        if (ss && ss.cmp && campaigns[ss.cmp]) campaigns[ss.cmp].c++;
      }
    }
  });

  const kpi = (b) => {
    const s = Object.keys(b.sessions).length;
    return { views: b.views, visitors: Object.keys(b.visitors).length, clicks: b.clicks, sessions: s,
      ctr: s ? Math.round((Object.keys(b.clickSessions).length / s) * 1000) / 10 : 0 };
  };
  const sorted = (o) => Object.keys(o).map((k) => [k, o[k]]).sort((a, b) => b[1] - a[1]);
  return {
    ok: true, days: days, from: keys[0], to: today, generatedAt: new Date().toISOString(),
    kpi: kpi(cur), prev: kpi(prev),
    daily: keys.map((k) => ({ d: k, v: daily[k].v, c: daily[k].c })),
    targets: sorted(targets), sources: sorted(sources), devices: sorted(devices),
    campaigns: Object.keys(campaigns).map((k) => ({ name: k, v: campaigns[k].v, c: campaigns[k].c, src: campaigns[k].src })).sort((a, b) => b.v - a.v).slice(0, 20),
    totalEvents: rows.length,
  };
}
