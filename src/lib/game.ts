// One tournament ("game") as stored in Firestore: tournaments/{gameId}.
//
// Same shape the manager works with in memory (players, matches, depth), in
// one document instead of the 2025 layout of a collection per game with
// players / matches / meta documents. Those old collections can still be
// opened: the server reads them when tournaments/{gameId} doesn't exist yet,
// and the first save writes the new document.
//
// Every match names the match its winner goes to (`next`), so battles can be
// added, moved and reconnected (src/lib/bracket.ts). A new bracket is a heap:
// match "0" is the final, level L (0 = final) holds ids 2^L - 1 … 2^(L+1) - 2,
// and match k feeds match floor((k-1)/2). Documents saved before `next`
// existed are read with that rule. depth = how many rounds are shown, so a
// plain bracket has 2^depth spots.
//
// The public page (calicapitalfest.com/tournament-test) reads these documents
// with the browser SDK; firestore.rules let browsers read but never write.

export type Info = Record<string, string | number | boolean>;
export type GamePlayer = { id: number; name: string; info: Info };
export type GameItem = { id: string; player_id: number };
export type GameMatch = {
	id: string;
	items: GameItem[];
	winner: number;
	/** match the winner moves on to; null = the final, or a battle not connected yet.
	 *  Missing (2025 and early 2026 documents) = the heap rule below. */
	next?: string | null;
	/** where a battle not connected to the final sits (flow coordinates) */
	pos?: { x: number; y: number };
	/** for the final's feeders: which half of the bracket they're drawn on */
	side?: "L" | "R";
	/** name shown instead of the round ("Desempate", "Repechaje"…) */
	label?: string;
	/** a disconnected battle: the round it was in (its hidden feeders stay hidden) */
	lvl?: number;
};
export type GameStatus = "draft" | "live" | "done";

export type Game = {
	v: 2;
	name: string;
	depth: number;
	status: GameStatus;
	/** accent colour on the public page, e.g. "#ff46d4" */
	color: string;
	/** match on stage right now (match id), highlighted on the public page */
	current: string | null;
	players: GamePlayer[];
	matches: GameMatch[];
	/** epoch ms, set by the server on every save */
	updatedAt?: number;
};

export const MAX_DEPTH = 6;

/** A competitor's picture: the `photo` info field, if it's a web address. */
export function photoOf(p: { info: Info }): string | null {
	const v = p.info.photo;
	return typeof v === "string" && /^https?:\/\//i.test(v.trim()) ? v.trim() : null;
}
export const STATUS_LABEL: Record<GameStatus, string> = {
	draft: "Borrador (oculto)",
	live: "En vivo",
	done: "Finalizado"
};

/** Firestore-safe game ids: also the 2025 collection names (openstyle, locking…). */
export const isGameId = (id: string) =>
	/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(id) && !["tournaments", "global", "analytics_pageviews"].includes(id);

export function emptyGame(name: string): Game {
	return { v: 2, name, depth: 4, status: "draft", color: "#ff46d4", current: null, players: [], matches: [] };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Cleans anything that claims to be a game; null if it can't be one. */
export function parseGame(d: unknown): Game | null {
	if (!d || typeof d !== "object") return null;
	const o = d as Record<string, unknown>;
	if (!Array.isArray(o.players) || !Array.isArray(o.matches)) return null;
	const depth = Number(o.depth);
	if (!Number.isInteger(depth) || depth < 1 || depth > MAX_DEPTH) return null;

	const players: GamePlayer[] = [];
	for (const p of (o.players as any[]).slice(0, 400)) {
		if (!p || typeof p !== "object" || typeof p.id !== "number" || typeof p.name !== "string") continue;
		const info: Info = {};
		if (p.info && typeof p.info === "object")
			for (const [k, v] of Object.entries(p.info).slice(0, 20))
				if (["string", "number", "boolean"].includes(typeof v)) info[k.slice(0, 40)] = typeof v === "string" ? v.slice(0, 200) : (v as number | boolean);
		players.push({ id: p.id, name: p.name.slice(0, 80), info });
	}

	const matches: GameMatch[] = [];
	for (const m of (o.matches as any[]).slice(0, 2 ** MAX_DEPTH + 64)) {
		if (!m || typeof m !== "object" || (typeof m.id !== "string" && typeof m.id !== "number") || !Array.isArray(m.items)) continue;
		const match: GameMatch = {
			id: String(m.id).slice(0, 40),
			items: m.items
				.filter((i: unknown): i is GameItem => !!i && typeof (i as GameItem).player_id === "number")
				.slice(0, 8)
				.map((i: GameItem) => ({ id: str(i.id, 64) || crypto.randomUUID(), player_id: i.player_id })),
			winner: typeof m.winner === "number" ? m.winner : 0
		};
		if (m.next === null || typeof m.next === "string") match.next = m.next;
		if (m.pos && Number.isFinite(m.pos.x) && Number.isFinite(m.pos.y)) match.pos = { x: Number(m.pos.x), y: Number(m.pos.y) };
		if (m.side === "L" || m.side === "R") match.side = m.side;
		if (typeof m.label === "string" && m.label.trim()) match.label = m.label.slice(0, 40);
		if (Number.isInteger(m.lvl) && m.lvl >= 0 && m.lvl < MAX_DEPTH) match.lvl = m.lvl;
		matches.push(match);
	}

	return {
		v: 2,
		name: str(o.name, 80),
		depth,
		status: o.status === "live" || o.status === "done" ? o.status : "draft",
		color: /^#[0-9a-f]{6}$/i.test(String(o.color)) ? String(o.color) : "#ff46d4",
		current: typeof o.current === "string" ? o.current : null,
		players,
		matches,
		updatedAt: typeof o.updatedAt === "number" ? o.updatedAt : undefined
	};
}

/** Reads the 2025 layout: {players: {"1": {"1": player}}, matches: {"0": match}, meta: {config: {depth}}}. */
export function fromLegacy(name: string, players: unknown, matches: unknown, meta: unknown): Game | null {
	const values = (d: unknown) => (d && typeof d === "object" ? Object.values(d) : []);
	const flatPlayers = values(players).flatMap((v) =>
		v && typeof v === "object" && "name" in v ? [v] : values(v)
	);
	const depth = (meta as { config?: { depth?: unknown } })?.config?.depth;
	return parseGame({
		name,
		depth: typeof depth === "number" ? depth : 5,
		players: flatPlayers,
		matches: values(matches)
	});
}

/** Documents saved by the short-lived first 2026 manager (v: 1): keeps name, size and players. */
export function fromV1(d: unknown): Game | null {
	const o = d as Record<string, any>;
	if (!o || o.v !== 1 || !Array.isArray(o.players)) return null;
	return parseGame({
		name: o.name,
		depth: Math.round(Math.log2(Number(o.size) || 16)),
		status: o.status,
		players: o.players.map((p: any, i: number) => ({ id: i + 1, name: String(p?.name ?? ""), info: { score: 0, country: "", ...(p?.style ? { style: p.style } : {}) } })),
		matches: []
	});
}
