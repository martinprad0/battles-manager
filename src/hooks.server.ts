import type { Handle } from "@sveltejs/kit";
import { identify } from "$lib/server/access";

export const handle: Handle = async ({ event, resolve }) => {
	const who = await identify(event.request, event.cookies.get("CF_Authorization"));
	if ("error" in who) {
		console.warn(`[access] ${event.request.method} ${event.url.pathname}: ${who.error}`);
		return new Response(`403 · ${who.error}\n`, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
	}
	event.locals.email = who.email;
	const res = await resolve(event);
	res.headers.set("cache-control", "no-store");
	res.headers.set("x-frame-options", "DENY");
	res.headers.set("referrer-policy", "same-origin");
	return res;
};
