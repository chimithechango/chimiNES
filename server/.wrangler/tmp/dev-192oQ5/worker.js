var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
import { DurableObject } from "cloudflare:workers";
var RA_HOST = "https://retroachievements.org/dorequest.php";
var RA_USER_AGENT = "chimiNES/2.0 (JSNES) rcheevos/12.0";
var RA_ALLOWED = /* @__PURE__ */ new Set(["login2", "gameid", "patch", "startsession", "awardachievement", "ping", "achievementsets"]);
var USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
var HASH_RE = /^[0-9a-f]{40}$/;
var ROOM_RE = /^[A-HJ-NP-Z2-9]{6}$/;
var MAX_ROM = 4 * 1024 * 1024;
var MAX_ROMS = 400;
var MAX_TOTAL = 400 * 1024 * 1024;
var MAX_META = 1536 * 1024;
var MAX_AVATAR = 256 * 1024;
var CHUNK = 1024 * 1024;
var SESSION_TTL = 365 * 86400 * 1e3;
var PBKDF2_ITER = 1e5;
var HttpError = class extends Error {
  static {
    __name(this, "HttpError");
  }
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
};
var bad = /* @__PURE__ */ __name((msg, status = 400) => {
  throw new HttpError(status, msg);
}, "bad");
var enc = new TextEncoder();
var hex = /* @__PURE__ */ __name((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""), "hex");
var b64 = /* @__PURE__ */ __name((buf) => {
  let s = "";
  const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
}, "b64");
var unb64 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), "unb64");
var randomHex = /* @__PURE__ */ __name((n) => hex(crypto.getRandomValues(new Uint8Array(n))), "randomHex");
var sha256 = /* @__PURE__ */ __name(async (s) => hex(await crypto.subtle.digest("SHA-256", typeof s === "string" ? enc.encode(s) : s)), "sha256");
async function pbkdf2(password, saltB64, iterations = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations }, key, 256);
  return b64(bits);
}
__name(pbkdf2, "pbkdf2");
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
__name(safeEqual, "safeEqual");
var str = /* @__PURE__ */ __name((v, max) => typeof v === "string" ? v.trim().slice(0, max) : "", "str");
function cleanAvatar(v) {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^data:image\/(webp|jpeg|png|gif);base64,[A-Za-z0-9+/=]+$/.test(v)) bad("The profile picture must be an image.");
  if (v.length > MAX_AVATAR) bad("That profile picture is too large.");
  return v;
}
__name(cleanAvatar, "cleanAvatar");
var cleanColor = /* @__PURE__ */ __name((v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null, "cleanColor");
function checkPassword(p) {
  if (typeof p !== "string" || p.length < 6) bad("Passwords need at least 6 characters.");
  if (p.length > 200) bad("That password is too long.");
}
__name(checkPassword, "checkPassword");
function mergeAchievements(a, b) {
  const out = { chimi: { ...a && a.chimi }, ra: { ...a && a.ra } };
  for (const [id, ts] of Object.entries(b && b.chimi || {})) {
    if (typeof id !== "string" || id.length > 64 || !Number.isFinite(ts)) continue;
    out.chimi[id] = out.chimi[id] ? Math.min(out.chimi[id], ts) : ts;
  }
  for (const [id, rec] of Object.entries(b && b.ra || {})) {
    if (!/^\d{1,10}$/.test(id) || !rec || typeof rec !== "object" || !Number.isFinite(rec.unlockedAt)) continue;
    const clean = {
      unlockedAt: rec.unlockedAt,
      gameId: Number(rec.gameId) || 0,
      game: str(rec.game, 120),
      title: str(rec.title, 120),
      description: str(rec.description, 300),
      points: Number(rec.points) || 0,
      badge: str(rec.badge, 300)
    };
    const old = out.ra[id];
    out.ra[id] = old ? { ...clean, unlockedAt: Math.min(old.unlockedAt, clean.unlockedAt) } : clean;
  }
  return out;
}
__name(mergeAchievements, "mergeAchievements");
function mergeStats(a, b) {
  const out = { games: { ...a && a.games || {} } };
  for (const [k, g] of Object.entries(b && b.games || {})) {
    if (typeof k !== "string" || k.length > 200 || !g || typeof g !== "object") continue;
    const o = out.games[k] || {};
    out.games[k] = {
      title: str(g.title, 120) || o.title || "",
      playMs: Math.max(Number(o.playMs) || 0, Number(g.playMs) || 0),
      launches: Math.max(Number(o.launches) || 0, Number(g.launches) || 0),
      lastPlayed: Math.max(Number(o.lastPlayed) || 0, Number(g.lastPlayed) || 0)
    };
  }
  if (Object.keys(out.games).length > 2e3) bad("Too many games in play stats.");
  return out;
}
__name(mergeStats, "mergeStats");
var RPC_METHODS = /* @__PURE__ */ new Set(["register", "login", "logout", "getMe", "updateProfile", "setPassword", "deleteAccount", "getSync", "putAchievements", "putStats", "putRom", "putRomMeta", "getRom", "deleteRom", "publicProfile"]);
var UserStore = class extends DurableObject {
  static {
    __name(this, "UserStore");
  }
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS sessions (h TEXT PRIMARY KEY, created INTEGER, used INTEGER);
      CREATE TABLE IF NOT EXISTS roms (hash TEXT PRIMARY KEY, name TEXT, size INTEGER, meta TEXT, added INTEGER, updated INTEGER);
      CREATE TABLE IF NOT EXISTS chunks (hash TEXT, idx INTEGER, data BLOB, PRIMARY KEY (hash, idx));`);
  }
  // Single RPC entry point: Durable Object RPC keeps an error's message but not its
  // status, so expected errors come back as values and become HTTP errors in the Worker.
  async rpc(method, ...args) {
    if (!RPC_METHODS.has(method)) return { __error: "Not found.", status: 404 };
    try {
      return await this[method](...args);
    } catch (e) {
      if (e instanceof HttpError) return { __error: e.message, status: e.status };
      throw e;
    }
  }
  get(k, d = null) {
    const r = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
    return r ? JSON.parse(r.v) : d;
  }
  put(k, v) {
    this.sql.exec("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", k, JSON.stringify(v));
  }
  account() {
    return this.get("account");
  }
  async newSession() {
    const secret = randomHex(32), now = Date.now();
    this.sql.exec("INSERT INTO sessions (h, created, used) VALUES (?, ?, ?)", await sha256(secret), now, now);
    this.sql.exec("DELETE FROM sessions WHERE used < ?", now - SESSION_TTL);
    return secret;
  }
  async requireSession(secret) {
    const acc = this.account();
    if (!acc || typeof secret !== "string" || !/^[0-9a-f]{64}$/.test(secret)) bad("Please sign in again.", 401);
    const h = await sha256(secret), now = Date.now();
    const row = this.sql.exec("SELECT used FROM sessions WHERE h = ?", h).toArray()[0];
    if (!row || row.used < now - SESSION_TTL) bad("Please sign in again.", 401);
    if (now - row.used > 36e5) this.sql.exec("UPDATE sessions SET used = ? WHERE h = ?", now, h);
    return acc;
  }
  profile(acc = this.account()) {
    const ach = this.get("achievements", { chimi: {}, ra: {} });
    const ra = Object.values(ach.ra || {});
    return {
      username: acc.username,
      displayName: acc.displayName,
      avatar: acc.avatar || null,
      bio: acc.bio || "",
      color: acc.color || null,
      createdAt: acc.createdAt,
      achievements: Object.keys(ach.chimi || {}).length + ra.length,
      raPoints: ra.reduce((s, r) => s + (r.points || 0), 0)
    };
  }
  usage() {
    const r = this.sql.exec("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM roms").toArray()[0];
    return { roms: r.n, bytes: r.bytes };
  }
  me(acc) {
    return { profile: this.profile(acc), hasPassword: !!acc.hash, usage: this.usage() };
  }
  async register(input) {
    if (this.account()) bad("That username is taken.", 409);
    const username = str(input.username, 20);
    if (!USERNAME_RE.test(username)) bad("Usernames are 3\u201320 letters, numbers or underscores.");
    const acc = {
      username,
      displayName: str(input.displayName, 40) || username,
      avatar: cleanAvatar(input.avatar),
      bio: str(input.bio, 300),
      color: cleanColor(input.color),
      createdAt: Date.now(),
      salt: null,
      hash: null
    };
    if (input.password) {
      checkPassword(input.password);
      acc.salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      acc.hash = await pbkdf2(input.password, acc.salt);
    }
    this.put("account", acc);
    return { secret: await this.newSession(), ...this.me(acc) };
  }
  async login(password) {
    const acc = this.account();
    if (!acc) bad("Wrong username or password.", 401);
    if (!acc.hash) bad("This account has no password yet, so it can only be used in the browser that created it. Set a password there first.", 403);
    const now = Date.now(), lock = this.get("lock", { fails: 0, since: 0 });
    if (lock.fails >= 8 && now - lock.since < 15 * 6e4) bad("Too many attempts. Try again in a few minutes.", 429);
    if (typeof password !== "string" || !safeEqual(await pbkdf2(password, acc.salt), acc.hash)) {
      this.put("lock", { fails: now - lock.since > 15 * 6e4 ? 1 : lock.fails + 1, since: now - lock.since > 15 * 6e4 ? now : lock.since });
      bad("Wrong username or password.", 401);
    }
    this.put("lock", { fails: 0, since: 0 });
    return { secret: await this.newSession(), ...this.me(acc) };
  }
  async logout(secret) {
    this.sql.exec("DELETE FROM sessions WHERE h = ?", await sha256(String(secret)));
    return { ok: true };
  }
  async getMe(secret) {
    return this.me(await this.requireSession(secret));
  }
  async updateProfile(secret, patch) {
    const acc = await this.requireSession(secret);
    if ("displayName" in patch) acc.displayName = str(patch.displayName, 40) || acc.username;
    if ("avatar" in patch) acc.avatar = cleanAvatar(patch.avatar);
    if ("bio" in patch) acc.bio = str(patch.bio, 300);
    if ("color" in patch) acc.color = cleanColor(patch.color);
    this.put("account", acc);
    return this.me(acc);
  }
  async setPassword(secret, { current, password }) {
    const acc = await this.requireSession(secret);
    if (acc.hash && (typeof current !== "string" || !safeEqual(await pbkdf2(current, acc.salt), acc.hash))) bad("Your current password is wrong.", 403);
    if (password === "" || password == null) {
      bad("Accounts with a password keep it. You can change it, but not remove it.");
    }
    checkPassword(password);
    acc.salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    acc.hash = await pbkdf2(password, acc.salt);
    this.put("account", acc);
    const keep = await sha256(secret);
    this.sql.exec("DELETE FROM sessions WHERE h != ?", keep);
    return this.me(acc);
  }
  async deleteAccount(secret, password) {
    const acc = await this.requireSession(secret);
    if (acc.hash && (typeof password !== "string" || !safeEqual(await pbkdf2(password, acc.salt), acc.hash))) bad("Your password is wrong.", 403);
    this.ctx.storage.transactionSync(() => {
      for (const t of ["kv", "sessions", "roms", "chunks"]) this.sql.exec("DELETE FROM " + t);
    });
    return { ok: true };
  }
  async getSync(secret) {
    await this.requireSession(secret);
    const roms = this.sql.exec("SELECT hash, name, size, meta, added, updated FROM roms ORDER BY added").toArray().map((r) => ({ hash: r.hash, name: r.name, size: r.size, meta: r.meta ? JSON.parse(r.meta) : {}, added: r.added, updated: r.updated }));
    return { achievements: this.get("achievements", { chimi: {}, ra: {} }), stats: this.get("stats", { games: {} }), roms, usage: this.usage() };
  }
  async putAchievements(secret, incoming) {
    await this.requireSession(secret);
    const merged = mergeAchievements(this.get("achievements", { chimi: {}, ra: {} }), incoming);
    if (JSON.stringify(merged).length > 2e6) bad("Too many achievements to store.");
    this.put("achievements", merged);
    return merged;
  }
  async putStats(secret, incoming) {
    await this.requireSession(secret);
    const merged = mergeStats(this.get("stats", { games: {} }), incoming);
    this.put("stats", merged);
    return merged;
  }
  async putRom(secret, hash, name, bytes, meta) {
    await this.requireSession(secret);
    if (!HASH_RE.test(hash)) bad("Bad ROM id.");
    name = str(name, 200);
    if (!name || !/\.nes$/i.test(name)) bad("ROM names must end in .nes.");
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 16 || bytes.byteLength > MAX_ROM) bad("That ROM is empty or too large.");
    if (hex(await crypto.subtle.digest("SHA-1", bytes)) !== hash) bad("The ROM was damaged in transit. Try again.");
    const metaJson = JSON.stringify(meta && typeof meta === "object" ? meta : {});
    if (metaJson.length > MAX_META) bad("The game details (cover art) are too large.");
    const exists = this.sql.exec("SELECT size FROM roms WHERE hash = ?", hash).toArray()[0];
    const now = Date.now();
    if (exists) {
      this.sql.exec("UPDATE roms SET name = ?, meta = ?, updated = ? WHERE hash = ?", name, metaJson, now, hash);
      return { ok: true, existed: true };
    }
    const u = this.usage();
    if (u.roms >= MAX_ROMS) bad("Your backup is full (" + MAX_ROMS + " games).", 413);
    if (u.bytes + bytes.byteLength > MAX_TOTAL) bad("Your backup is full.", 413);
    this.ctx.storage.transactionSync(() => {
      for (let i = 0, idx = 0; i < bytes.byteLength; i += CHUNK, idx++) this.sql.exec("INSERT OR REPLACE INTO chunks (hash, idx, data) VALUES (?, ?, ?)", hash, idx, bytes.slice(i, i + CHUNK));
      this.sql.exec("INSERT INTO roms (hash, name, size, meta, added, updated) VALUES (?, ?, ?, ?, ?, ?)", hash, name, bytes.byteLength, metaJson, now, now);
    });
    return { ok: true, existed: false };
  }
  async putRomMeta(secret, hash, meta) {
    await this.requireSession(secret);
    const metaJson = JSON.stringify(meta && typeof meta === "object" ? meta : {});
    if (metaJson.length > MAX_META) bad("The game details (cover art) are too large.");
    const r = this.sql.exec("UPDATE roms SET meta = ?, updated = ? WHERE hash = ?", metaJson, Date.now(), hash);
    if (!r.rowsWritten) bad("That game isn\u2019t in your backup.", 404);
    return { ok: true };
  }
  async getRom(secret, hash) {
    await this.requireSession(secret);
    const rom = this.sql.exec("SELECT size FROM roms WHERE hash = ?", hash).toArray()[0];
    if (!rom) bad("That game isn\u2019t in your backup.", 404);
    const out = new Uint8Array(rom.size);
    let off = 0;
    for (const c of this.sql.exec("SELECT data FROM chunks WHERE hash = ? ORDER BY idx", hash)) {
      const d = new Uint8Array(c.data);
      out.set(d, off);
      off += d.length;
    }
    return out.buffer;
  }
  async deleteRom(secret, hash) {
    await this.requireSession(secret);
    this.sql.exec("DELETE FROM chunks WHERE hash = ?", hash);
    this.sql.exec("DELETE FROM roms WHERE hash = ?", hash);
    return { ok: true };
  }
  async publicProfile() {
    const acc = this.account();
    if (!acc) bad("No such player.", 404);
    return this.profile(acc);
  }
};
var Lobby = class extends DurableObject {
  static {
    __name(this, "Lobby");
  }
  async update(room) {
    const rooms = await this.ctx.storage.get("rooms") || {};
    rooms[room.code] = { ...room, seen: Date.now() };
    await this.ctx.storage.put("rooms", rooms);
  }
  async remove(code) {
    const rooms = await this.ctx.storage.get("rooms") || {};
    if (rooms[code]) {
      delete rooms[code];
      await this.ctx.storage.put("rooms", rooms);
    }
  }
  async list() {
    const rooms = await this.ctx.storage.get("rooms") || {}, now = Date.now();
    let changed = false;
    for (const [k, r] of Object.entries(rooms)) if (now - r.seen > 10 * 6e4) {
      delete rooms[k];
      changed = true;
    }
    if (changed) await this.ctx.storage.put("rooms", rooms);
    return Object.values(rooms).filter((r) => r.public).sort((a, b) => b.created - a.created).slice(0, 100);
  }
};
var MAX_PEERS = 8;
var NetplayRoom = class extends DurableObject {
  static {
    __name(this, "NetplayRoom");
  }
  peers() {
    return this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()).filter(Boolean).map(({ id, name, user, color, role, slot }) => ({ id, name, user, color, role, slot }));
  }
  send(ws, msg) {
    try {
      ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
    } catch (_) {
    }
  }
  broadcast(msg, exceptId) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.id !== exceptId) this.send(ws, s);
    }
  }
  async info() {
    return await this.ctx.storage.get("info") || null;
  }
  async publish() {
    const info = await this.info();
    if (!info) return;
    const peers = this.peers();
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"));
    await lobby.update({ code: info.code, name: info.name, game: info.game, public: !!info.public, host: info.hostName, players: peers.filter((p) => p.slot).length, watchers: peers.filter((p) => !p.slot).length, playing: !!info.playing, created: info.created });
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const code = url.searchParams.get("code");
    const wantHost = url.searchParams.get("host") === "1";
    let info = await this.info();
    const existing = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()).filter(Boolean);
    if (wantHost && info && existing.length) return new Response("Room code in use", { status: 409 });
    if (!wantHost && !info) return new Response("No room with that code", { status: 404 });
    if (existing.length >= MAX_PEERS) return new Response("Room is full", { status: 403 });
    const name = (url.searchParams.get("name") || "Player").trim().slice(0, 32) || "Player";
    const user = USERNAME_RE.test(url.searchParams.get("user") || "") ? url.searchParams.get("user") : null;
    const color = cleanColor(url.searchParams.get("color"));
    const id = randomHex(6);
    let role = "guest", slot = 0;
    if (wantHost) {
      role = "host";
      slot = 1;
      info = { code, name: (url.searchParams.get("room") || name + "\u2019s room").slice(0, 48), game: (url.searchParams.get("game") || "").slice(0, 120), public: url.searchParams.get("public") === "1", hostId: id, hostName: name, created: Date.now(), playing: false };
      await this.ctx.storage.put("info", info);
    } else if (!existing.some((p) => p.slot === 2) && url.searchParams.get("watch") !== "1") slot = 2;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id, name, user, color, role, slot });
    this.send(pair[1], { t: "welcome", you: id, slot, role, room: info, peers: this.peers() });
    this.broadcast({ t: "peers", peers: this.peers(), joined: id }, id);
    await this.publish();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async webSocketMessage(ws, data) {
    const me = ws.deserializeAttachment();
    if (!me) return;
    if (typeof data !== "string" || data.length > 1024 * 1024) return;
    let msg;
    try {
      msg = JSON.parse(data);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg.t !== "string") return;
    if (msg.t === "ping") {
      this.send(ws, { t: "pong", ts: msg.ts });
      return;
    }
    if (msg.t === "meta") {
      if (me.role !== "host") return;
      const info = await this.info();
      if (!info) return;
      if (typeof msg.name === "string") info.name = msg.name.trim().slice(0, 48) || info.name;
      if (typeof msg.game === "string") info.game = msg.game.slice(0, 120);
      if (typeof msg.public === "boolean") info.public = msg.public;
      if (typeof msg.playing === "boolean") info.playing = msg.playing;
      await this.ctx.storage.put("info", info);
      this.broadcast({ t: "room", room: info });
      await this.publish();
      return;
    }
    if (msg.t === "kick" || msg.t === "slot") {
      if (me.role !== "host") return;
      for (const other of this.ctx.getWebSockets()) {
        const a = other.deserializeAttachment();
        if (!a || a.id !== msg.id || a.role === "host") continue;
        if (msg.t === "kick") {
          this.send(other, { t: "kicked" });
          other.close(4e3, "Removed by host");
        } else {
          const want = msg.slot === 2 ? 2 : 0;
          if (want === 2) for (const o2 of this.ctx.getWebSockets()) {
            const b = o2.deserializeAttachment();
            if (b && b.slot === 2 && b.id !== a.id) {
              b.slot = 0;
              o2.serializeAttachment(b);
            }
          }
          a.slot = want;
          other.serializeAttachment(a);
        }
      }
      this.broadcast({ t: "peers", peers: this.peers() });
      await this.publish();
      return;
    }
    msg.from = me.id;
    msg.fromSlot = me.slot;
    const out = JSON.stringify(msg);
    for (const other of this.ctx.getWebSockets()) {
      const a = other.deserializeAttachment();
      if (!a || a.id === me.id || msg.to && a.id !== msg.to) continue;
      this.send(other, out);
    }
  }
  async leave(ws) {
    const me = ws.deserializeAttachment();
    if (!me) return;
    ws.serializeAttachment(null);
    const info = await this.info();
    if (me.role === "host") {
      this.broadcast({ t: "closed", reason: "The host left the room." });
      for (const other of this.ctx.getWebSockets()) try {
        other.close(4001, "Host left");
      } catch (_) {
      }
      await this.ctx.storage.deleteAll();
      if (info) await this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby")).remove(info.code);
      return;
    }
    this.broadcast({ t: "peers", peers: this.peers(), left: me.id });
    await this.publish();
  }
  async webSocketClose(ws) {
    await this.leave(ws);
  }
  async webSocketError(ws) {
    await this.leave(ws);
  }
};
function corsFor(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean) : null;
  const ok = !allowed || origin && allowed.includes(origin);
  return {
    ok,
    headers: {
      "Access-Control-Allow-Origin": allowed ? ok ? origin : "null" : "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Rom-Name, X-Rom-Meta",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    }
  };
}
__name(corsFor, "corsFor");
function parseToken(request) {
  const m = /^Bearer ([A-Za-z0-9_]{3,20}):([0-9a-f]{64})$/.exec(request.headers.get("Authorization") || "");
  if (!m) bad("Please sign in again.", 401);
  return { username: m[1], secret: m[2] };
}
__name(parseToken, "parseToken");
function userStub(env, username) {
  const stub = env.USERS.get(env.USERS.idFromName(username.toLowerCase()));
  return new Proxy({}, { get: /* @__PURE__ */ __name((_, method) => async (...args) => {
    const r = await stub.rpc(method, ...args);
    if (r && typeof r === "object" && typeof r.__error === "string") throw new HttpError(r.status || 400, r.__error);
    return r;
  }, "get") });
}
__name(userStub, "userStub");
async function readJson(request, max = 4 * 1024 * 1024) {
  const text = await request.text();
  if (text.length > max) bad("Request too large.", 413);
  try {
    return JSON.parse(text || "{}");
  } catch (_) {
    bad("Bad request body.");
  }
}
__name(readJson, "readJson");
function roomCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(6));
  return [...r].map((x) => A[x % A.length]).join("");
}
__name(roomCode, "roomCode");
async function route(request, env, url) {
  const p = url.pathname, m = request.method;
  const json = /* @__PURE__ */ __name((v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } }), "json");
  const withToken = /* @__PURE__ */ __name((r, username) => ({ token: username + ":" + r.secret, ...r, secret: void 0 }), "withToken");
  if (p === "/" || p === "/health") return json({ ok: true, service: "chimiNES server" });
  if (p === "/api/register" && m === "POST") {
    const body = await readJson(request);
    const username = str(body.username, 20);
    if (!USERNAME_RE.test(username)) bad("Usernames are 3\u201320 letters, numbers or underscores.");
    const r = await userStub(env, username).register({ ...body, username });
    return json(withToken(r, r.profile.username), 201);
  }
  if (p === "/api/login" && m === "POST") {
    const body = await readJson(request, 4096);
    const username = str(body.username, 20);
    if (!USERNAME_RE.test(username)) bad("Wrong username or password.", 401);
    const r = await userStub(env, username).login(body.password);
    return json(withToken(r, r.profile.username));
  }
  const um = /^\/api\/users\/([A-Za-z0-9_]{3,20})$/.exec(p);
  if (um && m === "GET") return json(await userStub(env, um[1]).publicProfile());
  if (p.startsWith("/api/")) {
    const { username, secret } = parseToken(request);
    const u = userStub(env, username);
    if (p === "/api/logout" && m === "POST") return json(await u.logout(secret));
    if (p === "/api/me" && m === "GET") return json(await u.getMe(secret));
    if (p === "/api/me" && m === "PATCH") return json(await u.updateProfile(secret, await readJson(request)));
    if (p === "/api/me/password" && m === "POST") return json(await u.setPassword(secret, await readJson(request, 4096)));
    if (p === "/api/me/delete" && m === "POST") return json(await u.deleteAccount(secret, (await readJson(request, 4096)).password));
    if (p === "/api/sync" && m === "GET") return json(await u.getSync(secret));
    if (p === "/api/sync/achievements" && m === "PUT") return json(await u.putAchievements(secret, await readJson(request)));
    if (p === "/api/sync/stats" && m === "PUT") return json(await u.putStats(secret, await readJson(request)));
    const rm = /^\/api\/roms\/([0-9a-f]{40})$/.exec(p);
    if (rm) {
      if (m === "GET") return new Response(await u.getRom(secret, rm[1]), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" } });
      if (m === "DELETE") return json(await u.deleteRom(secret, rm[1]));
      if (m === "PATCH") return json(await u.putRomMeta(secret, rm[1], await readJson(request, MAX_META + 1024)));
      if (m === "PUT") {
        const len = Number(request.headers.get("Content-Length") || 0);
        if (len > MAX_ROM) bad("That ROM is too large.", 413);
        const bytes = await request.arrayBuffer();
        let meta = {};
        try {
          meta = JSON.parse(decodeURIComponent(request.headers.get("X-Rom-Meta") || "%7B%7D"));
        } catch (_) {
        }
        return json(await u.putRom(secret, rm[1], decodeURIComponent(request.headers.get("X-Rom-Name") || ""), bytes, meta));
      }
    }
    bad("Not found.", 404);
  }
  if (p === "/ra" && m === "POST") {
    const body = await request.text();
    if (body.length > 64 * 1024) bad("Request too large.", 413);
    const params = new URLSearchParams(body);
    if (!RA_ALLOWED.has(params.get("r") || "")) bad("That RetroAchievements request isn\u2019t supported.");
    const upstream = await fetch(RA_HOST, { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": RA_USER_AGENT } });
    return new Response(upstream.body, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" } });
  }
  if (p === "/netplay/rooms" && m === "GET") return json({ rooms: await env.LOBBY.get(env.LOBBY.idFromName("lobby")).list() });
  if (p === "/netplay/rooms" && m === "POST") return json({ code: roomCode() });
  const wm = /^\/netplay\/ws\/([A-Za-z0-9]{6})$/.exec(p);
  if (wm && m === "GET") {
    const code = wm[1].toUpperCase();
    if (!ROOM_RE.test(code)) bad("Room codes are 6 letters and numbers.");
    const u2 = new URL(request.url);
    u2.searchParams.set("code", code);
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(new Request(u2, request));
  }
  bad("Not found.", 404);
}
__name(route, "route");
var worker_default = {
  async fetch(request, env) {
    const cors = corsFor(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors.headers });
    const err = /* @__PURE__ */ __name((status, msg) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...cors.headers, "Content-Type": "application/json" } }), "err");
    if (!cors.ok) return err(403, "Origin not allowed");
    const url = new URL(request.url);
    try {
      const res = await route(request, env, url);
      if (res.status === 101) return res;
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors.headers)) out.headers.set(k, v);
      return out;
    } catch (e) {
      if (e instanceof HttpError) return err(e.status, e.message);
      console.error(e);
      return err(500, "Server error. Please try again.");
    }
  }
};

// ../../../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-cwVSNb/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../root/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-cwVSNb/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Lobby,
  NetplayRoom,
  UserStore,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
