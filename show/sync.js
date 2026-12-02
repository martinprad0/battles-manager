// Tournament store for the show laptop: local files first, kept in step with
// Firestore in the background.
//
// The editor reads and writes only the local copy (no network on the way, so
// the screen sees every change at once). Firestore is synced per tournament
// by `updatedAt`, which every save stamps:
//   - Firestore newer (e.g. edited from a phone): the local copy is replaced.
//   - local newer (e.g. edited while offline): it is uploaded.
// A Firestore listener brings phone edits within about a second; uploads that
// fail (no internet) are retried every 5 s until they go through.
//
// On disk, one file per tournament: { doc, rev, remoteRev, syncedAt }
//   doc        the tournament exactly as in Firestore, minus `rev`
//   rev        local revision (the editor's save check)
//   remoteRev  Firestore `rev` last seen (an upload writes remoteRev + 1, so
//              the online manager sees a conflict instead of overwriting)
//   syncedAt   `updatedAt` known to be in Firestore too; differs = pending

import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export const COLLECTION = "tournaments";
const at = (d) => (typeof d?.updatedAt === "number" ? d.updatedAt : 0);
const safe = (id) => id.replace(/[^\w-]/g, "_");

export async function createStore({ dir, credentials, onChange = () => {}, onStatus = () => {}, log = console.log }) {
	await mkdir(dir, { recursive: true });
	/** id -> { doc, rev, remoteRev, syncedAt } */
	const docs = new Map();
	for (const n of await readdir(dir)) {
		if (!n.endsWith(".json") || n.startsWith("_")) continue;
		try {
			const e = JSON.parse(await readFile(path.join(dir, n), "utf8"));
			if (e?.doc && typeof e.id === "string") docs.set(e.id, e);
		} catch (err) {
			log(`[sync] skipped ${n}: ${err.message}`);
		}
	}
	log(`[sync] ${docs.size} tournaments on disk`);

	// one file write at a time; a newer state of the same file wins
	const dirty = new Set();
	let writing = false;
	const persist = (id) => {
		dirty.add(id);
		if (!writing) flush();
	};
	async function flush() {
		writing = true;
		while (dirty.size) {
			const [id] = dirty;
			dirty.delete(id);
			const e = docs.get(id);
			if (!e) continue;
			const f = path.join(dir, `${safe(id)}.json`);
			try {
				await writeFile(`${f}.tmp`, JSON.stringify(e));
				await rename(`${f}.tmp`, f);
			} catch (err) {
				log(`[sync] write ${id}: ${err.message}`);
			}
		}
		writing = false;
	}

	// ---- Firestore ----
	const state = { online: false, error: "", lastRemote: 0 };
	const pending = () => [...docs.values()].filter((e) => e.syncedAt !== at(e.doc)).length;
	const status = () => ({ ...state, pending: pending() });
	const report = () => onStatus(status());

	let db = null;
	let FieldValue = null;
	if (credentials) {
		process.env.GOOGLE_APPLICATION_CREDENTIALS = credentials;
		const { initializeApp, applicationDefault } = await import("firebase-admin/app");
		const fs = await import("firebase-admin/firestore");
		const { getFirestore } = fs;
		FieldValue = fs.FieldValue;
		db = getFirestore(initializeApp({ credential: applicationDefault() }, "show"));
		db.settings({ ignoreUndefinedProperties: true });
	} else log("[sync] no credentials: local only");

	/** a version of `id` that Firestore has (from the listener or an upload check) */
	function fromRemote(id, data) {
		const { rev: rrev, ...doc } = data;
		seen = Math.max(seen, at(doc));
		const remoteRev = typeof rrev === "number" ? rrev : 0;
		const cur = docs.get(id);
		state.lastRemote = Date.now();
		if (!cur || at(doc) > at(cur.doc)) {
			docs.set(id, { id, doc, rev: (cur?.rev ?? 0) + 1, remoteRev, syncedAt: at(doc) });
			persist(id);
			if (cur) log(`[sync] ${id}: took Firestore's (${new Date(at(doc)).toLocaleTimeString()})`);
			onChange(id, doc);
		} else if (at(doc) === at(cur.doc)) {
			if (cur.remoteRev !== remoteRev || cur.syncedAt !== at(doc)) {
				cur.remoteRev = remoteRev;
				cur.syncedAt = at(doc);
				persist(id);
			}
		} else upload(id);
	}

	/** newest updatedAt Firestore has shown us (the poll below asks for newer) */
	let seen = Math.max(0, ...[...docs.values()].map((e) => (e.syncedAt > 0 ? e.syncedAt : 0)));
	let unlisten = () => {};
	function listen() {
		if (!db) return;
		unlisten = db.collection(COLLECTION).onSnapshot(
			(snap) => {
				state.online = true;
				state.error = "";
				for (const ch of snap.docChanges()) if (ch.type !== "removed") fromRemote(ch.doc.id, ch.doc.data());
				report();
			},
			(err) => {
				// an error ends the listener for good: subscribe again
				state.online = false;
				state.error = err.message;
				log(`[sync] listener: ${err.message}`);
				report();
				unlisten();
				setTimeout(listen, 5000);
			}
		);
	}

	const uploading = new Set();
	const again = new Set();
	const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("sin respuesta de Firestore")), ms))]);
	async function upload(id) {
		const e = docs.get(id);
		if (!db || !e || e.syncedAt === at(e.doc)) return;
		if (uploading.has(id)) return void again.add(id);
		uploading.add(id);
		const ref = db.collection(COLLECTION).doc(id);
		try {
			// no transaction: a read-write transaction locks the document, and
			// one that timed out here kept retrying in the background, so the
			// next uploads (and anyone else's writes) waited on its locks
			// (21 Nov: 10 s per read, every upload timing out). Instead: read,
			// then write only if the document hasn't changed since that read
			// (lastUpdateTime / create); if it has, the next round tries again.
			const res = await timeout(
				(async () => {
					const snap = await ref.get();
					const r = snap.exists ? snap.data() : null;
					const now = docs.get(id);
					if (r && at(r) > at(now.doc)) return { adopt: r };
					const rev = (typeof r?.rev === "number" ? r.rev : 0) + 1;
					const data = { ...now.doc, rev };
					if (!snap.exists) await ref.create(data);
					else {
						// fields Firestore has that this version doesn't: delete them
						for (const k of Object.keys(r)) if (!(k in data)) data[k] = FieldValue.delete();
						await ref.update(data, { lastUpdateTime: snap.updateTime });
					}
					return { rev, updatedAt: at(now.doc) };
				})(),
				15000
			);
			if (res.adopt) fromRemote(id, res.adopt);
			else {
				const cur = docs.get(id);
				cur.remoteRev = res.rev;
				cur.syncedAt = res.updatedAt;
				seen = Math.max(seen, res.updatedAt);
				persist(id);
				log(`[sync] ${id}: uploaded (rev ${res.rev})`);
			}
			state.online = true;
			state.error = "";
		} catch (err) {
			// changed in Firestore between our read and write: just go again
			if (err.code === 9 || /FAILED_PRECONDITION/i.test(err.message)) {
				again.add(id);
				return;
			}
			// the listener doesn't always notice a lost connection; a failed upload does
			state.online = false;
			state.error = err.message;
			log(`[sync] upload ${id}: ${err.message}`);
		} finally {
			uploading.delete(id);
			report();
			if (again.delete(id)) upload(id);
		}
	}
	// retry whatever is still pending (offline, or failed)
	const retry = setInterval(() => {
		for (const [id, e] of docs) if (e.syncedAt !== at(e.doc)) upload(id);
	}, 5000);
	listen();

	// The listener can stall without an error (the stream just stops
	// delivering; seen on 21 Nov: a phone edit never arrived and the status
	// still said "synced"). So every 2 s ask Firestore for anything newer
	// than what we've seen (an empty answer costs one read). Whatever this
	// finds, the listener missed: take it, and subscribe the listener again.
	let polling = false;
	const poll = setInterval(async () => {
		if (!db || polling) return;
		polling = true;
		try {
			const since = seen;
			const snap = await timeout(db.collection(COLLECTION).where("updatedAt", ">", since).get(), 8000);
			// newer than what we have (our own uploads come back here too: not missed)
			const missed = snap.docs.filter((d) => at(d.data()) > since && at(d.data()) > at(docs.get(d.id)?.doc));
			for (const d of snap.docs) seen = Math.max(seen, at(d.data()));
			state.online = true;
			state.error = "";
			if (missed.length) {
				log(`[sync] listener missed ${missed.map((d) => d.id).join(", ")}: taken by polling, listening again`);
				for (const d of missed) fromRemote(d.id, d.data());
				unlisten();
				listen();
			}
		} catch (err) {
			state.online = false;
			state.error = err.message;
		} finally {
			polling = false;
			report();
		}
	}, 2000);

	// ---- what the manager's API uses (same contract as its file backend) ----
	const MESSAGES = path.join(dir, "_messages.json");
	const readMessages = async () => {
		try {
			return JSON.parse(await readFile(MESSAGES, "utf8"));
		} catch {
			return {};
		}
	};
	return {
		name: `show: archivos locales + Firestore (${path.resolve(dir)})`,
		status,
		/** [{ id, doc }] every tournament */
		all: () => [...docs.values()].map((e) => ({ id: e.id, doc: e.doc })),
		async list() {
			return [...docs.values()].map((e) => ({ id: e.id, doc: { ...e.doc, rev: e.rev } }));
		},
		/** the tournament as stored, with the local rev, or null */
		async read(id) {
			const e = docs.get(id);
			return e ? { ...e.doc, rev: e.rev } : null;
		},
		/** saves `game` as rev baseRev + 1, or { conflict } if the local rev moved on */
		async write(id, game, baseRev, by) {
			const cur = docs.get(id);
			if ((cur?.rev ?? 0) !== baseRev) return { conflict: cur ? { ...cur.doc, rev: cur.rev } : null };
			const rev = baseRev + 1;
			const doc = { ...game, updatedBy: by };
			docs.set(id, { id, doc, rev, remoteRev: cur?.remoteRev ?? 0, syncedAt: cur?.syncedAt ?? -1 });
			persist(id);
			onChange(id, doc);
			upload(id);
			report();
			return { rev };
		},
		async messages() {
			return Object.values(await readMessages());
		},
		async addMessage(m) {
			const all = await readMessages();
			all[m.id] = m;
			await writeFile(MESSAGES, JSON.stringify(all));
		},
		close() {
			clearInterval(retry);
			clearInterval(poll);
			unlisten();
		}
	};
}
