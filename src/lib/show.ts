// Show channel on the event laptop (show/server.js): what the screen shows,
// changed from the "En vivo" tab, plus the scene files, teams and run of
// show. Only connects when /api/me says this is the show laptop; on the public server
// nothing here runs.
//
// The server sends the whole show state and the whole library on connect
// and after every change, so after a reconnect everything is right again by
// itself. Changes are sent as values ("scene = art-12-focus"), never toggles.
import { get, writable } from "svelte/store";
import { gameId, refresh } from "$lib/global";

/** what's on air */
export type Show = { rev: number; scene: string; turn: number; black: boolean; cue: number };
export type Team = { id: string; name: string; school?: string; city?: string; category: string };
export type Scene = {
	id: string;
	name: string;
	code?: string;
	group?: string;
	/** place in its group in the editor's list (dragged); none: by code */
	order?: number;
	template: string;
	bg: string;
	speed?: number;
	logo?: string;
	content: Record<string, unknown>;
	/** parts moved on the preview: offset vw / vh, scale, rotation */
	place?: Record<string, { x?: number; y?: number; s?: number; r?: number }>;
	/** free text / pictures */
	layers?: { id: string; kind: "text" | "image"; text?: string; src?: string; size?: number; color?: string; font?: "display" | "body" }[];
};
export type Cue = { time?: string; scene: string; cue?: string };
export type Library = { scenes: Scene[]; teams: Team[]; rundown: Cue[]; media: string[]; errors: string[] };
export type Field = { key: string; label: string; type: string; options?: string[]; hint?: string };
/** what the screen can draw (sent by it): templates and their fields, backgrounds, logos, sponsors */
export type Caps = {
	templates: Record<string, { label: string; hint: string; fields: Field[] }>;
	bgStyles: string[];
	logos: { id: string; label: string }[];
	sponsors: string[];
};
export type SyncStatus = { online: boolean; error: string; pending: number; lastRemote: number };

export const showMode = writable(false);
export const show = writable<Show | null>(null);
export const library = writable<Library>({ scenes: [], teams: [], rundown: [], media: [], errors: [] });
export const caps = writable<Caps | null>(null);
/** tournaments the screen can show: id -> name / status */
export const showGames = writable<{ id: string; name: string; status: string }[]>([]);
export const screens = writable(0);
/** screens running an older build of the page than the one on disk */
export const oldScreens = writable(0);
export const linked = writable(false);
export const sync = writable<SyncStatus | null>(null);
export const lastError = writable("");

let ws: WebSocket | null = null;
const out = (m: unknown) => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true);

/** screens (and previews) reload the page, to get the newest build */
export const reloadScreens = () => out({ t: "reloadScreens" });
export function set(patch: Partial<Show>) {
	const s = get(show);
	if (s) show.set({ ...s, ...patch });
	out({ t: "set", patch });
}
/** writes show/scenes/<id>.json (the screen updates if it's on air) */
export const saveScene = (s: Scene) => out({ t: "saveScene", id: s.id, scene: s });
/** moves the file to show/scenes/.trash */
export const deleteScene = (id: string) => out({ t: "deleteScene", id });
export const saveTeams = (teams: Team[]) => out({ t: "saveTeams", teams });
export const saveRundown = (rundown: Cue[]) => out({ t: "saveRundown", rundown });

/** a picture or video from the computer into show/media; resolves to its file name there */
export async function uploadMedia(f: File): Promise<string> {
    const r = await fetch(`/upload?name=${encodeURIComponent(f.name || "imagen.png")}`, { method: "POST", body: f, headers: { "x-show-upload": "1" } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.name) throw new Error(d.error || `HTTP ${r.status}`);
    return d.name;
}
export const isMedia = (f: File) => /^(image|video)\//.test(f.type) || /\.(png|jpe?g|webp|gif|svg|avif|mp4|webm|mov)$/i.test(f.name);

/** the group without its order number ("3 Kpop DC" -> "Kpop DC") */
export const groupLabel = (g: string) => g.replace(/^\d+\s+/, "");
/** the editor's scene list: groups by their number, scenes by `order`, then code */
export function sceneGroups(scenes: Scene[]): [string, Scene[]][] {
    const list = [...scenes].sort(
        (a, b) =>
            (a.group || "~").localeCompare(b.group || "~", "es", { numeric: true }) ||
            (a.order ?? 1e9) - (b.order ?? 1e9) ||
            (a.code ?? "~").localeCompare(b.code ?? "~", "es", { numeric: true }) ||
            a.name.localeCompare(b.name, "es")
    );
    const out = new Map<string, Scene[]>();
    for (const s of list) out.set(s.group || "", [...(out.get(s.group || "") ?? []), s]);
    return [...out];
}

const games = new Map<string, { id: string; name: string; status: string }>();
function putGame(id: string, doc: { name?: string; status?: string } | null) {
	games.set(id, { id, name: doc?.name || id, status: doc?.status ?? "draft" });
}
const sortedGames = () => [...games.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));

function connect() {
	let last = Date.now();
	let delay = 250;
	// browsers slow down WebSocket retries after failures: check the server
	// answers a plain request first
	const open = () =>
		fetch("/ping", { cache: "no-store" }).then(connectWs, () => {
			setTimeout(open, delay);
			delay = Math.min(2000, delay * 2);
		});
	const connectWs = () => {
		const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
		ws = s;
		s.onopen = () => {
			delay = 250;
			last = Date.now();
			linked.set(true);
			s.send(JSON.stringify({ t: "hello", role: "editor" }));
		};
		s.onmessage = (e) => {
			last = Date.now();
			const m = JSON.parse(e.data);
			if (m.t === "show") show.set(m.show);
			else if (m.t === "library") library.set({ scenes: m.scenes, teams: m.teams, rundown: m.rundown, media: m.media, errors: m.errors ?? [] });
			else if (m.t === "caps") caps.set(m.caps?.templates ? m.caps : null);
			else if (m.t === "screens") (screens.set(m.n), oldScreens.set(m.old ?? 0));
			else if (m.t === "sync") sync.set(m.sync);
			else if (m.t === "error") lastError.set(m.message);
			else if (m.t === "games") {
				games.clear();
				for (const g of m.games) putGame(g.id, g.doc);
				showGames.set(sortedGames());
			} else if (m.t === "game") {
				putGame(m.id, m.doc);
				showGames.set(sortedGames());
				if (m.id === get(gameId)) refresh();
			}
		};
		s.onclose = () => {
			if (ws !== s) return;
			ws = null;
			linked.set(false);
			setTimeout(open, delay);
			delay = Math.min(2000, delay * 2);
		};
	};
	open();
	// the server writes at least once a second: silence means a dead link
	setInterval(() => {
		if (ws && Date.now() - last > 3000) {
			const s = ws;
			ws = null;
			linked.set(false);
			s.close();
			setTimeout(open, 0);
		}
	}, 1000);
}

if (typeof window !== "undefined")
	fetch("/api/me")
		.then((r) => (r.ok ? r.json() : null))
		.then((d) => {
			if (!d?.show) return;
			showMode.set(true);
			connect();
		})
		.catch(() => {});
