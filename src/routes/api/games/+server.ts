import { json } from "@sveltejs/kit";
import { store } from "$lib/server/store";
import type { RequestHandler } from "./$types";

/** every tournament: new documents plus 2025 collections not copied yet */
export const GET: RequestHandler = async () => json(await (await store()).list());
