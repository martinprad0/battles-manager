// GET  → { game, rev, legacy? }   404 if there is nothing under that id
// PUT  { game, rev } → { game, rev } | 409 { current }
import { error, json } from "@sveltejs/kit";
import { isGameId, parseGame } from "$lib/game";
import { Conflict, store } from "$lib/server/store";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) => {
	if (!isGameId(params.id)) error(400, "ID de torneo inválido");
	const cur = await (await store()).read(params.id);
	if (!cur) error(404, "No existe");
	return json(cur);
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	if (!isGameId(params.id)) error(400, "ID de torneo inválido");
	const body = await request.json().catch(() => null);
	const game = parseGame(body?.game);
	if (!game || typeof body?.rev !== "number") error(400, "Documento inválido");
	if (game.current && !game.matches.some((m) => m.id === game.current)) game.current = null;
	game.updatedAt = Date.now();
	try {
		const saved = await (await store()).write(params.id, game, body.rev, locals.email);
		console.log(`[save] ${params.id} rev ${saved.rev} by ${locals.email}`);
		return json(saved);
	} catch (e) {
		if (e instanceof Conflict) return json({ current: e.current }, { status: 409 });
		throw e;
	}
};
