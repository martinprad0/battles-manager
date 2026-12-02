// The bracket as a tree: every match points at the match its winner goes to
// (`next`). Match "0" is the final and the root of the bracket; a battle with
// next = null that isn't the final "floats" at its own spot until it's
// connected (src/routes/components/TournamentBracket.svelte, Move mode).
//
// `depth` only decides how many levels of the tree are shown: making the
// bracket smaller hides the outer rounds, making it bigger shows them again.
// Only growing past the levels that exist builds a new binary bracket
// (heapMatches).
import type { Match } from "$lib/types/Match";
import type { Item } from "$lib/types/Item";

export const COL = 300; // horizontal distance between rounds
export const ROW = 160; // vertical room per first-round battle
const SNAP = 130; // how close (flow px) a dropped battle must be to a spot to take it

const heapNext = (id: number) => (id === 0 ? null : String(Math.floor((id - 1) / 2)));

/** An empty binary bracket of `depth` rounds: final "0", then 1–2, 3–6… */
export function heapMatches(depth: number): Match[] {
	return Array.from({ length: 2 ** depth - 1 }, (_, i) => ({ id: String(i), items: [], winner: 0, next: heapNext(i) }));
}

/**
 * Makes loaded matches a valid tree: documents from before `next` existed get
 * the heap rule (and any missing heap match), links to missing matches or in
 * a loop are cut, and the final always exists.
 */
export function normalizeMatches(list: Match[], depth: number): Match[] {
	let ms = list.map((m) => ({ ...m }));
	if (!ms.some((m) => m.next !== undefined)) {
		const have = new Set(ms.map((m) => m.id));
		for (const m of heapMatches(depth)) if (!have.has(m.id)) ms.push(m);
		ms = ms
			.filter((m) => /^\d+$/.test(m.id))
			.sort((a, b) => Number(a.id) - Number(b.id))
			.map((m) => ({ ...m, next: heapNext(Number(m.id)) }));
	}
	if (!ms.some((m) => m.id === "0")) ms.unshift({ id: "0", items: [], winner: 0, next: null });
	const ids = new Set(ms.map((m) => m.id));
	const byId = new Map(ms.map((m) => [m.id, m]));
	for (const m of ms) {
		if (m.id === "0" || (m.next != null && !ids.has(m.next))) m.next = null;
		m.next ??= null;
	}
	// cut loops: walking up from any match must end at a root
	for (const m of ms) {
		const seen = new Set<string>();
		let cur: Match | undefined = m;
		while (cur?.next != null) {
			if (seen.has(cur.id)) {
				cur.next = null;
				break;
			}
			seen.add(cur.id);
			cur = byId.get(cur.next);
		}
	}
	return ms;
}

/** Children of every match, in array order (= top to bottom). */
export function childrenOf(ms: Match[]) {
	const kids = new Map<string, Match[]>();
	for (const m of ms) if (m.next != null) kids.set(m.next, [...(kids.get(m.next) ?? []), m]);
	return kids;
}

/** Level of every match connected to the final (0 = final). */
export function levels(ms: Match[]) {
	const kids = childrenOf(ms);
	const lv = new Map<string, number>();
	const walk = (id: string, l: number) => {
		lv.set(id, l);
		for (const k of kids.get(id) ?? []) walk(k.id, l + 1);
	};
	walk("0", 0);
	return lv;
}

/** Number of levels that exist under the final. */
export const existingLevels = (ms: Match[]) => Math.max(0, ...levels(ms).values()) + 1;

/** The match and everything that feeds into it. */
export function subtree(ms: Match[], id: string) {
	const kids = childrenOf(ms);
	const out = new Set<string>();
	const walk = (x: string) => {
		out.add(x);
		for (const k of kids.get(x) ?? []) walk(k.id);
	};
	walk(id);
	return out;
}

export type Placed = {
	id: string;
	x: number;
	y: number;
	/** -1: grows to the left (left half, floating battles), 1: right half, 0: the final */
	dir: -1 | 0 | 1;
	/** level under the final, undefined for floating battles */
	level?: number;
	/** round it counts as for showing/hiding: its level, or for a floating
	 *  battle the round it was in when it was disconnected (+1 per feeder) */
	rank: number;
	floating: boolean;
	parent: string | null;
};

const sideOf = (kids: Match[]) => {
	const half = Math.ceil(kids.length / 2);
	const left = kids.filter((k, i) => (k.side ? k.side === "L" : i < half));
	return { left, right: kids.filter((k) => !left.includes(k)) };
};

/**
 * Where every shown match goes: the final in the middle, its feeders split
 * left and right, each round 300 px further out; floating battles at their
 * own spot with their feeders to the left.
 */
export function layout(ms: Match[], depth: number) {
	const kids = childrenOf(ms);
	const lv = levels(ms);
	const out = new Map<string, Placed>();

	// lays out `id` and its shown feeders; returns the y of `id`
	// feeders deeper than the rounds shown stay hidden, also under a
	// disconnected battle (they're kept, just not drawn)
	function place(id: string, x: number, dir: -1 | 1, parent: string | null, rank: number, floating: boolean, cursor: { y: number }): number {
		const shown = (kids.get(id) ?? []).filter(() => rank + 1 < depth);
		let y: number;
		if (!shown.length) {
			y = cursor.y;
			cursor.y += ROW;
		} else {
			const ys = shown.map((k) => place(k.id, x + dir * COL, dir, id, floating ? rank + 1 : (lv.get(k.id) ?? rank + 1), floating, cursor));
			y = (ys[0] + ys[ys.length - 1]) / 2;
		}
		out.set(id, { id, x, y, dir, level: floating ? undefined : lv.get(id), rank, floating, parent });
		return y;
	}
	const shift = (ids: Iterable<string>, dy: number) => {
		for (const i of ids) {
			const p = out.get(i)!;
			p.y += dy;
		}
	};

	out.set("0", { id: "0", x: 0, y: 0, dir: 0, level: 0, rank: 0, floating: false, parent: null });
	if (depth > 1) {
		const { left, right } = sideOf(kids.get("0") ?? []);
		for (const [side, dir] of [
			[left, -1],
			[right, 1]
		] as const) {
			if (!side.length) continue;
			const before = new Set(out.keys());
			const cursor = { y: 0 };
			const ys = side.map((k) => place(k.id, dir * COL, dir, "0", 1, false, cursor));
			shift(
				[...out.keys()].filter((k) => !before.has(k)),
				-(ys[0] + ys[ys.length - 1]) / 2
			);
		}
	}

	for (const m of ms) {
		if (m.id === "0" || m.next !== null) continue;
		const before = new Set(out.keys());
		const pos = m.pos ?? { x: 0, y: 400 };
		const rank = Math.min(m.lvl ?? depth - 1, depth - 1);
		const y = place(m.id, pos.x, -1, null, rank, true, { y: 0 });
		shift(
			[...out.keys()].filter((k) => !before.has(k)),
			pos.y - y
		);
		out.get(m.id)!.dir = -1;
	}

	const edges: { id: string; source: string; target: string }[] = [];
	for (const p of out.values()) {
		if (p.parent === null || !out.has(p.parent)) continue;
		// handles: a node's output is on its right, its input on its left
		edges.push(p.dir === 1 ? { id: `e${p.id}`, source: p.parent, target: p.id } : { id: `e${p.id}`, source: p.id, target: p.parent });
	}
	return { placed: out, edges };
}

/** Shown first-round battles, top to bottom, left half first. */
export function firstRound(ms: Match[], depth: number): string[] {
	const kids = childrenOf(ms);
	const lv = levels(ms);
	const out: string[] = [];
	const walk = (id: string) => {
		if (lv.get(id) === depth - 1) out.push(id);
		else for (const k of kids.get(id) ?? []) walk(k.id);
	};
	const { left, right } = sideOf(kids.get("0") ?? []);
	if (depth === 1) return ["0"];
	for (const k of [...left, ...right]) walk(k.id);
	return out;
}

export type Snap =
	| { kind: "stay" }
	/** connect under `parent` (`near` is the battle it was dropped next to) */
	| { kind: "join"; parent: string; near: string; side?: "L" | "R" }
	| { kind: "detach" };

/**
 * What dropping battle `id` at `at` (its top-left corner) does: join the
 * round of the battle it lands next to (same column = same next match), feed
 * the battle it lands just outside of, stay if it's back near its own spot,
 * or float on its own if it's far from everything.
 */
export function snapTarget(ms: Match[], placed: Map<string, Placed>, id: string, at: { x: number; y: number }): Snap {
	const own = placed.get(id);
	const moving = subtree(ms, id);
	const byId = new Map(ms.map((m) => [m.id, m]));
	let best: Snap = { kind: "detach" };
	let bestD = SNAP;
	const dist = (x: number, y: number) => Math.hypot(at.x - x, at.y - y);
	const sideAt = (x: number) => (x < 0 ? "L" : "R") as "L" | "R";

	if (own && !own.floating) {
		const d = dist(own.x, own.y);
		if (d < bestD) [best, bestD] = [{ kind: "stay" }, d];
	}
	for (const n of placed.values()) {
		if (moving.has(n.id)) continue;
		const m = byId.get(n.id)!;
		// same column as n: same next match as n
		if (m.next != null) {
			const d = dist(n.x, n.y);
			if (d < bestD) [best, bestD] = [{ kind: "join", parent: m.next, near: n.id, side: m.next === "0" ? sideAt(at.x) : undefined }, d];
		}
		// one round further out than n: feeds n
		const dir = n.dir === 0 ? (at.x < n.x ? -1 : 1) : n.dir;
		const d = dist(n.x + dir * COL, n.y);
		if (d < bestD) [best, bestD] = [{ kind: "join", parent: n.id, near: n.id, side: n.id === "0" ? sideAt(at.x) : undefined }, d];
	}
	return best;
}

const withoutPlayer = (items: Item[], player: number) => items.filter((it) => it.player_id !== player);

/** Takes `winner` out of `parentId` (it had moved on from a battle that is leaving). */
function retractWinner(ms: Match[], parentId: string | null | undefined, winner: number) {
	if (!winner || parentId == null) return ms;
	return ms.map((m) =>
		m.id === parentId ? { ...m, items: withoutPlayer(m.items, winner), winner: m.winner === winner ? 0 : m.winner } : m
	);
}
function advanceWinner(ms: Match[], parentId: string | null | undefined, winner: number) {
	if (!winner || parentId == null) return ms;
	return ms.map((m) =>
		m.id === parentId && !m.items.some((it) => it.player_id === winner)
			? { ...m, items: [...m.items, { id: crypto.randomUUID(), player_id: winner }] }
			: m
	);
}

/** The final's feeders keep the half they're drawn on when the final's list of feeders changes. */
function pinSides(ms: Match[], placed: Map<string, Placed>): Match[] {
	return ms.map((m) => (m.next === "0" && !m.side ? { ...m, side: (placed.get(m.id)?.x ?? 0) < 0 ? "L" : "R" } : m));
}

/** The matches after dropping battle `id` at `at` with the result of snapTarget. */
export function applySnap(ms: Match[], placed: Map<string, Placed>, id: string, snap: Snap, at: { x: number; y: number }): Match[] {
	const m = ms.find((x) => x.id === id);
	if (!m || snap.kind === "stay" || id === "0") return ms;
	let out = ms;

	if (snap.kind === "detach") {
		out = retractWinner(out, m.next, m.winner);
		out = out.map((x) => (x.id === id ? { ...x, next: null, pos: { x: Math.round(at.x), y: Math.round(at.y) }, side: undefined, lvl: placed.get(id)?.rank } : x));
		return out;
	}

	const moved: Match = { ...m, next: snap.parent, pos: undefined, side: snap.side, lvl: undefined };
	if (m.next !== snap.parent) {
		out = retractWinner(out, m.next, m.winner);
		out = advanceWinner(out, snap.parent, m.winner);
	}
	// order among the new siblings follows the drop height
	const rest = out.filter((x) => x.id !== id);
	const siblings = rest.filter((x) => x.next === snap.parent && (!snap.side || (placed.get(x.id)?.x ?? 0) < 0 === (snap.side === "L")));
	const below = siblings.find((s) => (placed.get(s.id)?.y ?? 0) > at.y);
	const anchor = below ?? siblings[siblings.length - 1];
	const idx = anchor ? rest.indexOf(anchor) + (below ? 0 : 1) : rest.length;
	rest.splice(idx, 0, moved);
	return pinSides(rest, placed);
}

/** Removes a battle; whatever fed it now feeds its next match (or floats where it was). */
export function deleteMatch(ms: Match[], placed: Map<string, Placed>, id: string): Match[] {
	const m = ms.find((x) => x.id === id);
	if (!m || id === "0") return ms;
	let out = retractWinner(ms, m.next, m.winner);
	const feeders = out.filter((x) => x.next === id);
	for (const f of feeders) out = advanceWinner(out, m.next, f.winner);
	out = pinSides(out, placed);
	const side = out.find((x) => x.id === id)?.side;
	return out
		.filter((x) => x.id !== id)
		.map((x) => {
			if (x.next !== id) return x;
			if (m.next != null) return { ...x, next: m.next, side: m.next === "0" ? side : undefined };
			const p = placed.get(x.id);
			return { ...x, next: null, pos: p ? { x: p.x, y: p.y } : m.pos, side: undefined, lvl: p?.rank };
		});
}

/** Round name of a shown battle. */
/**
 * Back to a plain binary bracket: every numbered battle returns to its
 * place (keeping its competitors and name), added battles are removed.
 */
export function resetMatches(ms: Match[], depth: number): Match[] {
	return normalizeMatches(
		ms.filter((m) => /^\d+$/.test(m.id)).map(({ id, items, winner, label }) => ({ id, items, winner, ...(label ? { label } : {}) })),
		depth
	);
}

export function roundLabel(m: Pick<Match, "label">, p?: Pick<Placed, "level" | "floating">) {
	if (m.label) return m.label;
	if (!p || p.floating || p.level === undefined) return "Batalla extra";
	return p.level === 0 ? "Final" : p.level === 1 ? "Semifinal" : p.level === 2 ? "Cuartos" : `Top ${2 ** (p.level + 1)}`;
}
