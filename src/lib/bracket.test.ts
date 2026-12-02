import { describe, expect, it } from "vitest";
import { existingLevels, firstRound, heapMatches, layout, levels, normalizeMatches, resetMatches, roundLabel, subtree } from "./bracket";
import { emptyGame, fromLegacy, isGameId, parseGame, photoOf } from "./game";

describe("bracket tree", () => {
	it("a top 16 is 15 battles feeding the final", () => {
		const ms = heapMatches(4);
		expect(ms).toHaveLength(15);
		expect(ms[0]).toMatchObject({ id: "0", next: null });
		expect(ms.find((m) => m.id === "5")?.next).toBe("2");
		expect(existingLevels(ms)).toBe(4);
	});

	it("levels and first round follow the heap", () => {
		const ms = heapMatches(3);
		const lv = levels(ms);
		expect([lv.get("0"), lv.get("1"), lv.get("6")]).toEqual([0, 1, 2]);
		expect(firstRound(ms, 3).sort()).toEqual(["3", "4", "5", "6"]);
		expect(firstRound(ms, 1)).toEqual(["0"]);
	});

	it("a subtree is the battle and everything feeding it", () => {
		expect([...subtree(heapMatches(3), "1")].sort()).toEqual(["1", "3", "4"]);
	});

	it("old documents without `next` get the heap rule and missing battles", () => {
		const ms = normalizeMatches([{ id: "0", items: [], winner: 0 }, { id: "2", items: [], winner: 0 }], 2);
		expect(ms.map((m) => [m.id, m.next])).toEqual([["0", null], ["1", "0"], ["2", "0"]]);
	});

	it("dangling links and loops are cut, and the final always exists", () => {
		const ms = normalizeMatches(
			[
				{ id: "a", items: [], winner: 0, next: "b" },
				{ id: "b", items: [], winner: 0, next: "a" },
				{ id: "c", items: [], winner: 0, next: "missing" }
			],
			2
		);
		expect(ms.find((m) => m.id === "0")).toBeTruthy();
		expect(ms.find((m) => m.id === "c")?.next).toBeNull();
		const a = ms.find((m) => m.id === "a")!, b = ms.find((m) => m.id === "b")!;
		expect(a.next === null || b.next === null).toBe(true);
	});

	it("reset keeps competitors and drops added battles", () => {
		const ms = heapMatches(2);
		ms[1].items = [{ id: "x", player_id: 7 }];
		ms.push({ id: "extra", items: [], winner: 0, next: null });
		const r = resetMatches(ms, 2);
		expect(r.map((m) => m.id)).toEqual(["0", "1", "2"]);
		expect(r[1].items[0].player_id).toBe(7);
	});

	it("layout places every shown battle once, with an edge to its parent", () => {
		const { placed, edges } = layout(heapMatches(3), 3);
		expect(placed.size).toBe(7);
		expect(edges).toHaveLength(6);
	});

	it("round names", () => {
		expect(roundLabel({}, { level: 0, floating: false })).toBe("Final");
		expect(roundLabel({}, { level: 3, floating: false })).toBe("Top 16");
		expect(roundLabel({ label: "Desempate" })).toBe("Desempate");
	});
});

describe("game documents", () => {
	it("parses and cleans a game", () => {
		const g = parseGame({
			name: "Top 8 Popping",
			depth: 3,
			status: "live",
			color: "javascript:alert(1)",
			players: [{ id: 1, name: "Nova", info: { country: "Colombia", nested: { no: 1 } } }, { name: "no id" }],
			matches: [{ id: 0, items: [{ player_id: 1 }], winner: 1 }]
		})!;
		expect(g.status).toBe("live");
		expect(g.color).toBe("#ff46d4");
		expect(g.players).toEqual([{ id: 1, name: "Nova", info: { country: "Colombia" } }]);
		expect(g.matches[0].id).toBe("0");
		expect(g.matches[0].items[0].id).toBeTruthy();
	});

	it("refuses what can't be a game", () => {
		expect(parseGame(null)).toBeNull();
		expect(parseGame({ players: [], matches: [], depth: 9 })).toBeNull();
		expect(parseGame({ players: {}, matches: [], depth: 3 })).toBeNull();
	});

	it("reads the 2025 layout", () => {
		const g = fromLegacy("openstyle", { "1": { "1": { id: 1, name: "Nova", info: {} } } }, { "0": { id: "0", items: [], winner: 0 } }, { config: { depth: 4 } })!;
		expect([g.depth, g.players.length, g.matches.length]).toEqual([4, 1, 1]);
	});

	it("ids, photos and new games", () => {
		expect(isGameId("2026-soultrain")).toBe(true);
		expect(isGameId("tournaments")).toBe(false);
		expect(isGameId("../x")).toBe(false);
		expect(photoOf({ info: { photo: " https://x.test/a.jpg " } })).toBe("https://x.test/a.jpg");
		expect(photoOf({ info: { photo: "javascript:1" } })).toBeNull();
		expect(emptyGame("x")).toMatchObject({ v: 2, depth: 4, status: "draft" });
	});
});
