// The news ticker: Firestore global/messages, one field per message id.
import { error, json } from "@sveltejs/kit";
import { store } from "$lib/server/store";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => json(await (await store()).messages());

export const POST: RequestHandler = async ({ request, locals }) => {
	const b = await request.json().catch(() => null);
	const title = typeof b?.title === "string" ? b.title.trim().slice(0, 120) : "";
	const subtitle = typeof b?.subtitle === "string" ? b.subtitle.trim().slice(0, 200) : "";
	if (!title || !subtitle) error(400, "Faltan título y subtítulo");
	const s = await store();
	const id = Math.max(-1, ...(await s.messages()).map((m) => m.id)) + 1;
	const m = { id, title, subtitle, date: new Date().toISOString() };
	await s.addMessage(m);
	console.log(`[message] ${id} by ${locals.email}`);
	return json(await s.messages());
};
