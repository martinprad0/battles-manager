// Manager state: the open tournament plus load / save through this server's
// API (never Firestore directly, so no browser holds write access).
//
// Once a tournament is open, every change is saved by itself about a second
// later. Every 10 s the server is asked whether someone else saved; if so and
// nothing here is unsaved, their version is loaded.
import { get, writable } from "svelte/store";
import { emptyGame, parseGame, type Game, type GameMatch, type GameStatus } from "$lib/game";
import { normalizeMatches, existingLevels, heapMatches, type Snap } from "$lib/bracket";
import type { Player } from "$lib/types/Player";
import type { Match } from "$lib/types/Match";
import type { Message } from "$lib/types/Message";

export const players = writable<Player[]>([]);
export const matches = writable<Match[]>([]);
export const depth = writable(4);
export const messages = writable<Message[]>([]);

/** settings of the open tournament that aren't players or matches */
export const meta = writable({ name: "", status: "draft" as GameStatus, color: "#ff46d4", current: null as string | null });
/** bracket edit mode: battles wiggle and can be dragged, connected and disconnected */
export const moveMode = writable(false);
/** while a battle is dragged in move mode: what dropping it now would do */
export const snapHint = writable<{ id: string; snap: Snap } | null>(null);
/** battle whose settings window is open */
export const settingsFor = writable<string | null>(null);

/**
 * Shows `d` rounds. Rounds that exist are only shown or hidden; asking for
 * more than exist replaces the bracket with a new empty binary one (after
 * asking). Returns false if the operator said no.
 */
export function setDepth(d: number): boolean {
	if (d <= existingLevels(get(matches))) {
		depth.set(d);
		return true;
	}
	if (
		!confirm(
			`El cuadro tiene ${existingLevels(get(matches))} rondas. Pasar a Top ${2 ** d} reemplaza la configuración actual del torneo por un cuadro binario nuevo y vacío (se pierden las batallas, resultados y batallas extra). ¿Seguir?`
		)
	)
		return false;
	matches.set(heapMatches(d));
	meta.update((m) => ({ ...m, current: null }));
	depth.set(d);
	return true;
}

/** id of the open tournament ("" before one is opened) */
export const gameId = writable("");
/** bumped when a tournament is (re)loaded, so lists built from players reset */
export const loaded = writable(0);

export type SaveState =
	| { kind: "idle" }
	| { kind: "dirty" }
	| { kind: "saving" }
	| { kind: "saved"; at: number }
	| { kind: "conflict"; rev: number }
	| { kind: "error"; message: string };
export const saveState = writable<SaveState>({ kind: "idle" });
/** set when the opened tournament came from a 2025 collection (first save copies it) */
export const legacy = writable(false);

let rev = 0;
let lastSaved = "";
let saving: Promise<void> | null = null;

function snapshot(): Game {
	const m = get(meta);
	return {
		v: 2,
		name: m.name,
		depth: get(depth),
		status: m.status,
		color: m.color,
		current: m.current,
		players: get(players).map((p) => ({ id: p.id, name: p.name, info: { ...p.info } })),
		matches: get(matches).map((x) => {
			const m: GameMatch = {
				id: String(x.id),
				// the drag library's placeholder while a drag is in the air isn't data
				items: x.items
					.filter((i) => !(i as { isDndShadowItem?: boolean }).isDndShadowItem)
					.map((i) => ({ id: i.id, player_id: i.player_id })),
				winner: x.winner,
				next: x.next ?? null
			};
			// Firestore refuses undefined values: only fields that are set
			if (x.pos) m.pos = { x: x.pos.x, y: x.pos.y };
			if (x.side) m.side = x.side;
			if (x.label) m.label = x.label;
			if (x.lvl !== undefined && x.next === null) m.lvl = x.lvl;
			return m;
		})
	};
}

function apply(id: string, game: Game, newRev: number) {
	rev = newRev;
	gameId.set(id);
	meta.set({ name: game.name || id, status: game.status, color: game.color, current: game.current });
	players.set(game.players);
	matches.set(normalizeMatches(game.matches, game.depth));
	depth.set(game.depth);
	lastSaved = JSON.stringify(snapshot());
	loaded.update((n) => n + 1);
}

async function api(path: string, init?: RequestInit) {
	const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
	if (res.status === 403) throw new Error("Sesión vencida: recarga la página para volver a entrar");
	return res;
}

export type GameSummary = {
	id: string;
	name: string;
	status: string;
	legacy?: boolean;
	color?: string;
	depth?: number;
	players?: number;
	updatedAt?: number;
};

export async function listGames(): Promise<GameSummary[]> {
	const res = await api("/api/games");
	return res.ok ? res.json() : [];
}

/** Opens `id`; a new id starts an empty tournament (saved on the first change). */
export async function loadGame(id: string): Promise<"opened" | "new"> {
	id = id.trim();
	const res = await api(`/api/games/${encodeURIComponent(id)}`);
	if (res.status === 404) {
		legacy.set(false);
		apply(id, emptyGame(id), 0);
		saveState.set({ kind: "idle" });
		return "new";
	}
	if (!res.ok) throw new Error((await res.text()) || `Error ${res.status}`);
	const body = await res.json();
	const game = parseGame(body.game);
	if (!game) throw new Error("El torneo guardado no se pudo leer");
	legacy.set(!!body.legacy);
	apply(id, game, body.rev);
	saveState.set(body.legacy ? { kind: "dirty" } : { kind: "saved", at: game.updatedAt ?? Date.now() });
	return "opened";
}

/** Saves now. Resolves when this and any save already running are done. */
export async function pushGame(): Promise<void> {
	if (saving) await saving;
	const id = get(gameId);
	if (!id) return;
	const game = snapshot();
	const body = JSON.stringify(game);
	if (body === lastSaved && !get(legacy)) return;
	saving = (async () => {
		saveState.set({ kind: "saving" });
		try {
			const res = await api(`/api/games/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ game, rev }) });
			if (res.status === 409) {
				const { current } = await res.json();
				saveState.set({ kind: "conflict", rev: current?.rev ?? 0 });
				return;
			}
			if (!res.ok) throw new Error((await res.text()) || `Error ${res.status}`);
			const saved = await res.json();
			rev = saved.rev;
			lastSaved = body;
			legacy.set(false);
			saveState.set(JSON.stringify(snapshot()) === lastSaved ? { kind: "saved", at: Date.now() } : { kind: "dirty" });
		} catch (e) {
			saveState.set({ kind: "error", message: (e as Error).message });
		}
	})();
	await saving;
	saving = null;
}

/** After a conflict: save this phone's version over the one on the server. */
export async function overwrite() {
	const s = get(saveState);
	if (s.kind !== "conflict") return;
	rev = s.rev;
	lastSaved = "";
	saveState.set({ kind: "dirty" });
	await pushGame();
}

/** Loads the open tournament again if someone else saved it and nothing here is unsaved. */
export async function refresh() {
	const id = get(gameId);
	if (!id || saving || hasUnsaved() || get(legacy)) return;
	try {
		const res = await api(`/api/games/${encodeURIComponent(id)}`);
		if (!res.ok) return;
		const body = await res.json();
		const game = parseGame(body.game);
		if (game && body.rev > rev && !hasUnsaved() && get(gameId) === id) {
			apply(id, game, body.rev);
			saveState.set({ kind: "saved", at: game.updatedAt ?? Date.now() });
		}
	} catch {
		/* offline for a moment: try again next time */
	}
}

export const hasUnsaved = () => !!get(gameId) && (get(legacy) || JSON.stringify(snapshot()) !== lastSaved);

// autosave: a second after the last change
let timer: ReturnType<typeof setTimeout> | undefined;
function changed() {
	if (!get(gameId) || !hasUnsaved()) return;
	const s = get(saveState);
	if (s.kind === "conflict") return; // wait until the operator picks a version
	saveState.set({ kind: "dirty" });
	clearTimeout(timer);
	timer = setTimeout(() => {
		if (get(saveState).kind !== "conflict") pushGame();
	}, 1000);
}
if (typeof window !== "undefined") {
	for (const s of [players, matches, depth, meta]) s.subscribe(changed);

	// pick up saves made from another phone (on the show laptop, the show
	// channel also calls refresh() as soon as one arrives)
	setInterval(() => !document.hidden && refresh(), 10_000);

	addEventListener("beforeunload", (e) => {
		if (hasUnsaved()) e.preventDefault();
	});
}

export async function loadMessages(): Promise<void> {
	const res = await api("/api/messages");
	if (res.ok) messages.set(await res.json());
}

export async function pushMessage(title: string, subtitle: string): Promise<void> {
	const res = await api("/api/messages", { method: "POST", body: JSON.stringify({ title, subtitle }) });
	if (!res.ok) throw new Error((await res.text()) || `Error ${res.status}`);
	messages.set(await res.json());
}

/** New tournament under `id`, saved right away so it shows in the list. */
export async function createGame(id: string, name: string, rounds: number, color: string): Promise<void> {
	const res = await api(`/api/games/${encodeURIComponent(id)}`);
	if (res.ok) throw new Error(`Ya existe un torneo con el ID «${id}»`);
	if (res.status !== 404) throw new Error((await res.text()) || `Error ${res.status}`);
	const g = emptyGame(name);
	g.depth = rounds;
	g.color = color;
	legacy.set(false);
	apply(id, g, 0);
	lastSaved = "";
	await pushGame();
}
