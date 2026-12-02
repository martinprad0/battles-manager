// Show server for the event laptop: one process that runs
//   http://127.0.0.1:8100/        the manager (editor), with an "En vivo" tab
//   ws://127.0.0.1:8100/ws        the show channel (editor -> screen)
//   http://127.0.0.1:8101/live?show   the screen (calicapitalfest build), for OBS
//   http://127.0.0.1:8101/media/… files of calicapitalfest/show/media (images, videos)
// Tournaments are kept locally and synced with Firestore (./sync.js).
//
// Scenes are files: calicapitalfest/show/scenes/<id>.json (template, content,
// background, logo; see show/SCENES.md there), with show/teams.json and the
// run of show in show/rundown.json. The folder is watched: a file changed by
// hand (or by an agent) is on every screen and editor a moment later. The
// editor saves through the channel into the same files.
//
// The show state is small (scene on air, black, battle turn, run-of-show
// cue), saved to disk on every change. Every client gets all of it when it
// connects and after every change, so a client that reconnects is always
// right, and commands set values (scene = "art-12-focus") rather than toggle.
//
//   node show/server.js     (after `vite build`; see show/README.md)
//
// Env: SHOW_PORT (8100), SHOW_SCREEN_PORT (8101), SHOW_DATA
// (~/.local/share/calicapitalfest-show), SHOW_SCREEN_DIR (the calicapitalfest
// build), SHOW_DIR (calicapitalfest/show: scenes, teams, rundown, media),
// SHOW_CREDENTIALS (service-account JSON; none = local only).

import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createReadStream, createWriteStream, readFileSync, watch } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createStore } from "./sync.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SHOW_PORT) || 8100;
const SCREEN_PORT = Number(process.env.SHOW_SCREEN_PORT) || 8101;
const DATA = process.env.SHOW_DATA || path.join(os.homedir(), ".local/share/calicapitalfest-show");
const SCREEN_DIR = process.env.SHOW_SCREEN_DIR || path.resolve(here, "../../calicapitalfest/build");
const SHOW_DIR = process.env.SHOW_DIR || path.resolve(here, "../../calicapitalfest/show");
const CREDENTIALS = process.env.SHOW_CREDENTIALS ?? path.join(os.homedir(), ".config/calicapitalfest-show/service-account.json");
const HOST = "127.0.0.1";
const log = (...a) => console.log(new Date().toLocaleTimeString("es-CO", { hour12: false }), ...a);

// ---- show state ----
const SHOW_FILE = path.join(DATA, "show.json");
await mkdir(DATA, { recursive: true });
let show = { rev: 0, scene: "art-02-inicio", turn: 0, black: false, cue: -1 };
try {
	const { rev, scene, turn, black, cue } = JSON.parse(await readFile(SHOW_FILE, "utf8"));
	show = { rev: rev ?? 0, scene: scene ?? show.scene, turn: turn ?? 0, black: !!black, cue: cue ?? -1 };
} catch {}

let savingShow = false, showAgain = false;
async function saveShow() {
	if (savingShow) return void (showAgain = true);
	savingShow = true;
	try {
		await writeFile(`${SHOW_FILE}.tmp`, JSON.stringify(show));
		await rename(`${SHOW_FILE}.tmp`, SHOW_FILE);
	} catch (e) {
		log("[show] save:", e.message);
	}
	savingShow = false;
	if (showAgain) (showAgain = false), saveShow();
}

const isStr = (v) => typeof v === "string" && v.length < 200;
/** applies an editor's change; unknown or malformed fields are ignored */
function patchShow(p) {
	if (!p || typeof p !== "object") return false;
	const next = { ...show };
	if (isStr(p.scene) && p.scene !== show.scene) {
		next.scene = p.scene;
		next.turn = 0; // a new battle starts in its own order
	}
	if (Number.isInteger(p.turn) && p.turn >= 0) next.turn = p.turn;
	if (Number.isInteger(p.cue) && p.cue >= -1) next.cue = p.cue;
	if (typeof p.black === "boolean") next.black = p.black;
	next.rev = show.rev + 1;
	show = next;
	saveShow();
	return true;
}

// ---- clients ----
/** @type {Set<import("ws").WebSocket & { role?: string, alive?: boolean }>} */
const clients = new Set();
// what the screen offers (scenes, backgrounds, teams), sent by it; kept on
// disk so the editor has its buttons before the screen (OBS) is open
const CAPS_FILE = path.join(DATA, "caps.json");
let caps = null;
try {
	caps = JSON.parse(await readFile(CAPS_FILE, "utf8"));
} catch {}
const send = (ws, m) => ws.readyState === 1 && ws.send(typeof m === "string" ? m : JSON.stringify(m));
const toAll = (m) => {
	const s = JSON.stringify(m);
	for (const c of clients) send(c, s);
};
const screens = () => [...clients].filter((c) => c.role === "screen").length;
const toEditors = (m) => {
	const s = JSON.stringify(m);
	for (const c of clients) if (c.role === "editor") send(c, s);
};
/** the build in SCREEN_DIR; a screen whose page says another one is old (needs a reload) */
const buildVersion = () => {
	try {
		return JSON.parse(readFileSync(path.join(SCREEN_DIR, "_app/version.json"), "utf8")).version ?? "";
	} catch {
		return "";
	}
};
const presence = () => {
	const v = buildVersion();
	const old = [...clients].filter((c) => c.role === "screen" && c.version !== v).length;
	toEditors({ t: "screens", n: screens(), old });
};
// a new build of the screen: tell the editor which screens are now old
let lastBuild = buildVersion();
setInterval(() => {
	const v = buildVersion();
	if (v !== lastBuild) (lastBuild = v), presence();
}, 3000).unref();

// ---- library: scene files, teams, run of show, media ----
const SCENES = path.join(SHOW_DIR, "scenes");
const MEDIA = path.join(SHOW_DIR, "media");
const TEAMS = path.join(SHOW_DIR, "teams.json");
const RUNDOWN = path.join(SHOW_DIR, "rundown.json");
await mkdir(SCENES, { recursive: true });
await mkdir(MEDIA, { recursive: true });
const SCENE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
let library = { scenes: [], teams: [], rundown: [], media: [], errors: [] };
const readJson = async (f, errors) => {
	try {
		return JSON.parse(await readFile(f, "utf8"));
	} catch (e) {
		if (e.code !== "ENOENT") errors.push(`${path.basename(f)}: ${e.message}`);
		return null;
	}
};
async function loadLibrary() {
	const errors = [];
	const scenes = [];
	for (const n of (await readdir(SCENES)).filter((n) => n.endsWith(".json")).sort()) {
		const d = await readJson(path.join(SCENES, n), errors);
		const id = n.slice(0, -5);
		if (!d) continue;
		if (!SCENE_ID.test(id) || typeof d.template !== "string") {
			errors.push(`${n}: falta "template" o el nombre no es válido`);
			continue;
		}
		scenes.push({ ...d, id, name: d.name || id, content: d.content ?? {} });
	}
	const teams = (await readJson(TEAMS, errors)) ?? [];
	const rundown = (await readJson(RUNDOWN, errors)) ?? [];
	const media = (await readdir(MEDIA).catch(() => [])).filter((n) => !n.startsWith(".")).sort();
	return { scenes, teams: Array.isArray(teams) ? teams : [], rundown: Array.isArray(rundown) ? rundown : [], media, errors };
}
let reloadTimer;
function reload() {
	clearTimeout(reloadTimer);
	reloadTimer = setTimeout(async () => {
		const next = await loadLibrary();
		if (JSON.stringify(next) === JSON.stringify(library)) return;
		library = next;
		for (const e of next.errors) log("[library]", e);
		toAll({ t: "library", ...library });
	}, 120);
}
library = await loadLibrary();
log(`[library] ${library.scenes.length} scenes, ${library.teams.length} teams, ${library.rundown.length} cues · ${SHOW_DIR}`);
for (const d of [SHOW_DIR, SCENES, MEDIA]) watch(d, () => reload()).on("error", (e) => log("[library] watch:", e.message));

async function writeAtomic(f, v) {
	await writeFile(`${f}.tmp`, typeof v === "string" ? v : `${JSON.stringify(v, null, "\t")}\n`);
	await rename(`${f}.tmp`, f);
}
/** editor messages that change the library; the watcher sends the result to everyone */
async function libraryMessage(m) {
	if (m.t === "saveScene" && SCENE_ID.test(m.id ?? "") && m.scene && typeof m.scene.template === "string") {
		const { id: _id, ...scene } = m.scene;
		await writeAtomic(path.join(SCENES, `${m.id}.json`), scene);
	} else if (m.t === "deleteScene" && SCENE_ID.test(m.id ?? "")) {
		// kept in scenes/.trash, never really deleted
		await mkdir(path.join(SCENES, ".trash"), { recursive: true });
		await rename(path.join(SCENES, `${m.id}.json`), path.join(SCENES, ".trash", `${m.id}-${Date.now()}.json`));
	} else if (m.t === "saveTeams" && Array.isArray(m.teams)) {
		await writeAtomic(TEAMS, m.teams.filter((t) => t && typeof t.id === "string" && typeof t.name === "string"));
	} else if (m.t === "saveRundown" && Array.isArray(m.rundown)) {
		await writeAtomic(RUNDOWN, m.rundown);
	} else return;
	reload();
}


const store = await createStore({
	dir: path.join(DATA, "games"),
	credentials: CREDENTIALS || null,
	log,
	onChange: (id, doc) => toAll({ t: "game", id, doc }),
	onStatus: (s) => toEditors({ t: "sync", sync: s })
});
// the manager's API (src/lib/server/store.ts) uses this store when it's here
globalThis.__showStore = store;

process.env.DEV_EMAIL ||= "show@laptop";
delete process.env.ACCESS_AUD;
process.env.ORIGIN ||= `http://${HOST}:${PORT}`;
const { handler } = await import(path.resolve(here, "../build/handler.js"));

/** POST /upload?name=<file name>: a picture or video from the editor (file
 *  picker or drag and drop) goes into show/media. A name already taken gets
 *  "-2", "-3", ... so nothing is overwritten. Answers {name}. */
const UPLOAD_MAX = 512 * 1024 * 1024;
const UPLOAD_EXT = /\.(png|jpe?g|webp|gif|svg|avif|mp4|webm|mov)$/i;
async function upload(req, res) {
	const fail = (code, message) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify({ error: message }));
	// a custom header: other web sites can't send it without a CORS preflight (never answered)
	if (req.headers["x-show-upload"] !== "1") return fail(403, "forbidden");
	const raw = new URL(req.url, "http://x").searchParams.get("name") ?? "";
	const ext = (path.extname(raw).toLowerCase() || "").replace(".jpeg", ".jpg");
	if (!UPLOAD_EXT.test(ext)) return fail(415, "Solo imágenes o videos (png, jpg, webp, gif, svg, avif, mp4, webm, mov)");
	if (Number(req.headers["content-length"] ?? 0) > UPLOAD_MAX) return fail(413, "Archivo muy grande (máx. 512 MB)");
	const stem =
		path
			.basename(raw, path.extname(raw))
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.replace(/[^A-Za-z0-9_-]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 60) || "imagen";
	let name = `${stem}${ext}`;
	for (let k = 2; await file(path.join(MEDIA, name)); k++) name = `${stem}-${k}${ext}`;
	const tmp = path.join(MEDIA, `.upload-${Date.now()}-${name}`);
	let size = 0;
	const out = createWriteStream(tmp);
	req.on("data", (c) => {
		size += c.length;
		if (size > UPLOAD_MAX) req.destroy(new Error("too big"));
	});
	req.pipe(out);
	try {
		await new Promise((ok, ko) => (out.on("finish", ok), out.on("error", ko), req.on("error", ko)));
		if (!size) throw new Error("archivo vacío");
		await rename(tmp, path.join(MEDIA, name));
	} catch (e) {
		await unlink(tmp).catch(() => {});
		return fail(400, e.message);
	}
	log(`[media] uploaded ${name} (${Math.round(size / 1024)} KB)`);
	reload();
	res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ name }));
}

// /ping: clients check the server is up with a plain request before opening
// the WebSocket (browsers slow down WebSocket retries after failures)
const server = http.createServer((req, res) =>
	req.url === "/ping"
		? res.writeHead(204, { "access-control-allow-origin": "*", "cache-control": "no-store" }).end()
		: req.method === "POST" && req.url?.startsWith("/upload?")
			? upload(req, res).catch((e) => (log("[media] upload:", e.message), res.headersSent || res.writeHead(500).end()))
			: handler(req, res)
);
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
	if (new URL(req.url, "http://x").pathname !== "/ws") return socket.destroy();
	wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

wss.on("connection", (ws) => {
	clients.add(ws);
	ws.alive = true;
	ws.on("pong", () => (ws.alive = true));
	send(ws, { t: "show", show });
	send(ws, { t: "games", games: store.all() });
	send(ws, { t: "library", ...library });
	ws.on("message", (raw) => {
		let m;
		try {
			m = JSON.parse(String(raw));
		} catch {
			return;
		}
		ws.alive = true;
		if (m.t === "hello") {
			ws.role = m.role === "screen" ? "screen" : m.role === "preview" ? "preview" : "editor";
			ws.version = typeof m.version === "string" ? m.version : "";
			// the newest page (screen or preview) says what it can draw
			if (ws.role !== "editor" && m.caps?.templates && JSON.stringify(m.caps) !== JSON.stringify(caps)) {
				caps = m.caps;
				writeFile(CAPS_FILE, JSON.stringify(caps)).catch((e) => log("[show] caps:", e.message));
			}
			if (ws.role === "editor") {
				send(ws, { t: "caps", caps });
				send(ws, { t: "sync", sync: store.status() });
			} else toEditors({ t: "caps", caps });
			presence();
			log(`[ws] ${ws.role} connected (${screens()} screens)`);
		} else if (m.t === "reloadScreens" && ws.role === "editor") {
			// screens and previews load the newest build (old pages: see the editor's warning)
			log("[ws] reload screens");
			for (const c of clients) if (c.role !== "editor") send(c, { t: "reload" });
		} else if (m.t === "set" && ws.role === "editor") {
			if (patchShow(m.patch)) toAll({ t: "show", show });
		} else if (ws.role === "editor" && (m.t?.startsWith("save") || m.t === "deleteScene")) {
			libraryMessage(m).catch((e) => {
				log("[library]", m.t, e.message);
				send(ws, { t: "error", message: `${m.t}: ${e.message}` });
			});
		}
	});
	ws.on("close", () => {
		clients.delete(ws);
		if (ws.role === "screen") log(`[ws] screen left (${screens()} screens)`);
		presence();
	});
	ws.on("error", () => {});
});

// heartbeat: clients that stop answering are dropped; every client sees a
// message at least once a second, so it can tell a dead link in ~3 s
setInterval(() => {
	for (const c of clients) {
		if (!c.alive) {
			c.terminate();
			continue;
		}
		c.alive = false;
		c.ping();
		send(c, '{"t":"tick"}');
	}
}, 1000);

server.listen(PORT, HOST, () => log(`[show] editor http://${HOST}:${PORT}/  · data ${DATA}`));

// ---- the screen: static calicapitalfest build ----
const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".avif": "image/avif",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".ttf": "font/ttf",
	".mp4": "video/mp4",
	".webm": "video/webm",
	".txt": "text/plain"
};
async function file(p) {
	try {
		const s = await stat(p);
		return s.isFile() ? p : null;
	} catch {
		return null;
	}
}
http
	.createServer(async (req, res) => {
		const u = new URL(req.url, "http://x");
		if (u.pathname.startsWith("/media/")) {
			const f = path.join(MEDIA, path.normalize(decodeURIComponent(u.pathname.slice(7))).replace(/^(\.\.[/\\])+/, ""));
			if (!f.startsWith(MEDIA) || !(await file(f))) return res.writeHead(404).end();
			const ext = path.extname(f).toLowerCase();
			res.writeHead(200, { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "no-cache" });
			return createReadStream(f).on("error", () => res.end()).pipe(res);
		}
		const rel = path.normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, "");
		const base = path.join(SCREEN_DIR, rel);
		if (!base.startsWith(SCREEN_DIR)) return res.writeHead(403).end();
		const f =
			(await file(base)) ?? (await file(`${base}.html`)) ?? (await file(path.join(base, "index.html"))) ?? path.join(SCREEN_DIR, "404.html");
		const ext = path.extname(f);
		res.writeHead(200, {
			"content-type": TYPES[ext] ?? "application/octet-stream",
			"cache-control": rel.includes("/_app/immutable/") ? "public, max-age=31536000, immutable" : "no-cache"
		});
		createReadStream(f).on("error", () => res.end()).pipe(res);
	})
	.listen(SCREEN_PORT, HOST, () => log(`[show] screen http://${HOST}:${SCREEN_PORT}/live?show  · from ${SCREEN_DIR}`));
