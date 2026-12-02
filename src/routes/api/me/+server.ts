import { json } from "@sveltejs/kit";
import { showStore, store } from "$lib/server/store";
import type { RequestHandler } from "./$types";

/** who is logged in and where saves go, for the top bar; `show` on the event laptop */
export const GET: RequestHandler = async ({ locals }) => json({ email: locals.email, backend: (await store()).name, show: !!showStore() });
