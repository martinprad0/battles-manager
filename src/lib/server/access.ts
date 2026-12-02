// Who is calling: checked on every request (hooks.server.ts).
//
// In production cloudflared forwards only requests that passed the Cloudflare
// Access app (Google login), and Access adds a signed JWT in the
// Cf-Access-Jwt-Assertion header. We verify that JWT ourselves (signature,
// issuer, audience = the app's AUD tag), so a request that reaches the port
// some other way, without going through Access, is refused.
//
//   ACCESS_TEAM     team domain, e.g. yourteam.cloudflareaccess.com
//   ACCESS_AUD      Access application AUD tag (comma-separated if several)
//   ACCESS_EMAILS   optional extra allow-list (comma-separated); Access policy
//                   is the main gate, this is a second one
//   DEV_EMAIL       development only: with no ACCESS_AUD set, every request is
//                   treated as this user. Never set it on the server.
//
// With neither ACCESS_AUD nor DEV_EMAIL set, every request is refused.

import { env } from "$env/dynamic/private";
import { createRemoteJWKSet, jwtVerify } from "jose";

const list = (v: string | undefined) =>
	(v ?? "")
		.split(",")
		.map((s) => s.trim().toLowerCase())
		.filter(Boolean);

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export type Who = { email: string } | { error: string };

export async function identify(request: Request, cookie: string | undefined): Promise<Who> {
	const team = env.ACCESS_TEAM ?? "";
	const auds = list(env.ACCESS_AUD);

	if (!auds.length) {
		if (env.DEV_EMAIL) return { email: env.DEV_EMAIL };
		return { error: "ACCESS_AUD no está configurado" };
	}

	if (!team) return { error: "ACCESS_TEAM no está configurado" };

	const token = request.headers.get("cf-access-jwt-assertion") ?? cookie;
	if (!token) return { error: "Falta el inicio de sesión de Cloudflare Access" };

	try {
		jwks ??= createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
		const { payload } = await jwtVerify(token, jwks, { issuer: `https://${team}`, audience: auds });
		const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
		if (!email) return { error: "El token de Access no trae correo" };
		const allowed = list(env.ACCESS_EMAILS);
		if (allowed.length && !allowed.includes(email)) return { error: `${email} no está autorizado` };
		return { email };
	} catch (e) {
		return { error: `Token de Access inválido (${(e as Error).message})` };
	}
}
