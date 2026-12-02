// Where games and messages are saved.
//
// Production: Firestore through firebase-admin with a service account
// (GOOGLE_APPLICATION_CREDENTIALS = path to its JSON key, which lives only on
// the server). The service account bypasses firestore.rules, which refuse every
// browser write, so this server is the only writer.
//
// Development (no GOOGLE_APPLICATION_CREDENTIALS): JSON files in
// LOCAL_STORE_DIR (default ./data), so the UI can be tried without touching
// the live data.
//
// Every game carries `rev`, bumped on each save. A save must send the rev it
// started from; if someone else saved in between, it gets a 409 with the
// current game instead of overwriting their change.

import { env } from "$env/dynamic/private";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fromLegacy, fromV1, parseGame, type Game } from "$lib/game";
import type { Message } from "$lib/types/Message";

export const COLLECTION = "tournaments";

export type Stored = { game: Game; rev: number; legacy?: boolean };
export type Listed = {
	id: string;
	name: string;
	status: string;
	legacy?: boolean;
	color?: string;
	depth?: number;
	players?: number;
	updatedAt?: number;
};
const listed = (id: string, g: Game, legacy = false): Listed => ({
	id,
	name: g.name || id,
	status: g.status,
	color: g.color,
	depth: g.depth,
	players: g.players.length,
	updatedAt: g.updatedAt,
	...(legacy ? { legacy } : {})
});

export class Conflict extends Error {
	constructor(public current: Stored | null) {
		super("conflict");
	}
}

interface Backend {
	name: string;
	list(): Promise<Listed[]>;
	read(id: string): Promise<Stored | null>;
	/** writes `g` as rev `baseRev + 1` if the stored rev is still `baseRev` */
	write(id: string, g: Game, baseRev: number, by: string): Promise<Stored>;
	messages(): Promise<Message[]>;
	addMessage(m: Message): Promise<void>;
}

function fromDoc(d: unknown): Stored | null {
	const g = (d as { v?: unknown })?.v === 1 ? fromV1(d) : parseGame(d);
	if (!g) return null;
	const rev = (d as { rev?: unknown }).rev;
	return { game: g, rev: typeof rev === "number" ? rev : 0 };
}

const toMessages = (d: unknown): Message[] =>
	Object.values((d as object) ?? {})
		.filter((m): m is Message => !!m && typeof m.id === "number" && typeof m.title === "string")
		.sort((a, b) => b.date.localeCompare(a.date));

async function firestoreBackend(): Promise<Backend> {
	const { initializeApp, getApps, applicationDefault } = await import("firebase-admin/app");
	const { getFirestore } = await import("firebase-admin/firestore");
	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID || undefined });
	const db = getFirestore(app);
	const messagesDoc = db.collection("global").doc("messages");
	const SKIP = new Set([COLLECTION, "global", "analytics_pageviews"]);

	return {
		name: `firestore (${app.options.projectId ?? "project from key"})`,
		async list() {
			const snap = await db.collection(COLLECTION).get();
			const out: Listed[] = [];
			for (const d of snap.docs) {
				const g = fromDoc(d.data());
				out.push(g ? listed(d.id, g.game) : { id: d.id, name: d.id, status: "draft" });
			}
			const have = new Set(out.map((g) => g.id));
			// 2025 games: one collection each, not copied yet
			for (const c of await db.listCollections())
				if (!SKIP.has(c.id) && !have.has(c.id)) out.push({ id: c.id, name: c.id, status: "draft", legacy: true });
			return out.sort((a, b) => a.id.localeCompare(b.id));
		},
		async read(id) {
			const snap = await db.collection(COLLECTION).doc(id).get();
			if (snap.exists) return fromDoc(snap.data());
			const old = await db.collection(id).get();
			if (old.empty) return null;
			const part = (n: string) => old.docs.find((d) => d.id === n)?.data();
			const game = fromLegacy(id, part("players"), part("matches"), part("meta"));
			return game && { game, rev: 0, legacy: true };
		},
		async write(id, g, baseRev, by) {
			const ref = db.collection(COLLECTION).doc(id);
			return db.runTransaction(async (tx) => {
				const snap = await tx.get(ref);
				const cur = snap.exists ? fromDoc(snap.data()) : null;
				if ((cur?.rev ?? 0) !== baseRev) throw new Conflict(cur);
				const rev = baseRev + 1;
				tx.set(ref, { ...g, rev, updatedBy: by });
				return { game: g, rev };
			});
		},
		async messages() {
			return toMessages((await messagesDoc.get()).data());
		},
		async addMessage(m) {
			await messagesDoc.set({ [m.id]: m }, { merge: true });
		}
	};
}

function fileBackend(dir: string): Backend {
	const file = (id: string) => path.join(dir, `${id.replace(/[^\w-]/g, "_")}.json`);
	const readJson = async (f: string) => {
		try {
			return JSON.parse(await readFile(f, "utf8"));
		} catch {
			return null;
		}
	};
	const writeJson = async (f: string, v: unknown) => {
		await mkdir(dir, { recursive: true });
		await writeFile(`${f}.tmp`, JSON.stringify(v, null, 1));
		await rename(`${f}.tmp`, f);
	};
	// one write at a time, so a check and its write can't interleave
	let queue = Promise.resolve();
	const serial = <T>(fn: () => Promise<T>) => {
		const run = queue.then(fn);
		queue = run.then(
			() => {},
			() => {}
		);
		return run;
	};
	const MESSAGES = path.join(dir, "_messages.json");

	return {
		name: `local files (${path.relative(process.cwd(), path.resolve(dir)) || "."})`,
		async list() {
			const names = await readdir(dir).catch(() => [] as string[]);
			const out: Listed[] = [];
			for (const n of names.filter((n) => n.endsWith(".json") && !n.startsWith("_"))) {
				const g = fromDoc(await readJson(path.join(dir, n)));
				if (g) out.push(listed(n.slice(0, -5), g.game));
			}
			return out;
		},
		async read(id) {
			return fromDoc(await readJson(file(id)));
		},
		write(id, g, baseRev, by) {
			return serial(async () => {
				const cur = fromDoc(await readJson(file(id)));
				if ((cur?.rev ?? 0) !== baseRev) throw new Conflict(cur);
				const rev = baseRev + 1;
				await writeJson(file(id), { ...g, rev, updatedBy: by });
				return { game: g, rev };
			});
		},
		async messages() {
			return toMessages(await readJson(MESSAGES));
		},
		addMessage(m) {
			return serial(async () => writeJson(MESSAGES, { ...(await readJson(MESSAGES)), [m.id]: m }));
		}
	};
}

// The show laptop (show/server.js) runs this app with its own store: local
// files synced with Firestore. It sets globalThis.__showStore before start.
type ShowStore = {
	name: string;
	list(): Promise<{ id: string; doc: unknown }[]>;
	read(id: string): Promise<unknown>;
	write(id: string, g: Game, baseRev: number, by: string): Promise<{ rev: number } | { conflict: unknown }>;
	messages(): Promise<unknown>;
	addMessage(m: Message): Promise<void>;
};
export const showStore = () => (globalThis as { __showStore?: ShowStore }).__showStore;

function showBackend(s: ShowStore): Backend {
	return {
		name: s.name,
		async list() {
			return (await s.list()).map(({ id, doc }) => {
				const g = fromDoc(doc);
				return g ? listed(id, g.game) : { id, name: id, status: "draft" };
			});
		},
		async read(id) {
			return fromDoc(await s.read(id));
		},
		async write(id, g, baseRev, by) {
			const r = await s.write(id, g, baseRev, by);
			if ("conflict" in r) throw new Conflict(fromDoc(r.conflict));
			return { game: g, rev: r.rev };
		},
		async messages() {
			return toMessages(Object.fromEntries(((await s.messages()) as Message[]).map((m) => [m.id, m])));
		},
		addMessage: (m) => s.addMessage(m)
	};
}

let backend: Promise<Backend> | undefined;

export function store(): Promise<Backend> {
	const show = showStore();
	backend ??= (
		show
			? Promise.resolve(showBackend(show))
			: env.GOOGLE_APPLICATION_CREDENTIALS
				? firestoreBackend()
				: Promise.resolve(fileBackend(env.LOCAL_STORE_DIR || "data"))
	).then((b) => {
		console.log(`[store] ${b.name}`);
		return b;
	});
	return backend;
}
