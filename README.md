# Battles Manager

**A live bracket manager for street-dance battle tournaments.** Organizers build the bracket by dragging competitors into battles, mark winners with one tap, and put the current battle "on stage"; the event's public page and the projector screen update within a second. Built for and used at Cali Capital Fest's *Battles of Giants* (Colombia), where several operators edit from their phones at the venue.

![The manager during a Top 8: winners starred, the semifinal on stage, competitors ranked by score below (demo data)](docs/bracket.png)

## Features

- **Drag-and-drop brackets** of any size up to Top 64, drawn as a two-sided tree with the final in the middle. Battles can be added, moved, relabelled ("Desempate", "Repechaje") and reconnected; a reset returns to a clean binary bracket without losing competitors.
- **One tap to advance**: starring a winner moves them into the next battle, and changing your mind takes the old winner back out.
- **Live status**: draft (hidden), live, or finished, with an accent colour per tournament and the battle "on stage" highlighted on the public page.
- **Competitor pool** with scores, countries, photos, search, sorting, seeding by score, 1st against last ("Organizar"), or a random draw among the top scorers ("Sortear"), and paste-a-list import.
- **Safe with many operators**: every save carries a revision; a stale save gets a 409 and the operator chooses which version to keep, so two phones can't silently overwrite each other. Edits autosave a second after the last change.
- **Show mode for the projector** (`show/`): a local server on the event laptop drives an OBS browser source at 4K over WebSockets, keeps working offline, and syncs with the cloud when the connection comes back.

## Architecture

```
 operator's phone ──► Cloudflare Access (Google login, signed JWT)
                          ▼
                   SvelteKit app (adapter-node)     verifies the JWT itself (src/lib/server/access.ts)
                          │                          writes with a service account (firebase-admin)
                          ▼
                   Firestore  tournaments/{id}       public read, no browser writes (firestore rules)
                          ▲
       public results page (onSnapshot, read only)   +   event laptop: show/server.js → OBS screen
```

No key with write access ever reaches a browser: the public site's Firebase key can only read, and the only writer is this server.

**Stack:** SvelteKit 2 + Svelte 5 runes, TypeScript, Tailwind 4 + Flowbite, @xyflow/svelte for the bracket canvas, svelte-dnd-action, jose (JWT), firebase-admin, Node `ws` for the show channel.

## Try it locally

```sh
npx -y pnpm@9 install
LOCAL_STORE_DIR=demo npx -y pnpm@9 dev     # demo tournaments with fictional competitors
# open http://localhost:5173/?game=2026-demo-popping
```

Without `GOOGLE_APPLICATION_CREDENTIALS` the app stores tournaments as JSON files (`./data` by default, or `LOCAL_STORE_DIR`) instead of Firestore, and `DEV_EMAIL` (set by `pnpm dev`) stands in for the login.

```sh
npx -y pnpm@9 test      # bracket tree and document parsing (vitest)
npx -y pnpm@9 check     # svelte-check / TypeScript
npx -y pnpm@9 build
```

## Data model

One document per tournament, `tournaments/{gameId}` (`src/lib/game.ts`):

| field | |
|---|---|
| `v` | schema version, `2` |
| `name` | name on the public page |
| `depth` | rounds; the bracket has 2^depth spots (4 = top 16) |
| `players` | `[{ id, name, info: { score, country, … } }]` |
| `matches` | `[{ id, items: [{ id, player_id }], winner }]`, a heap: `"0"` is the final, match *j* of a round feeds match *j/2* of the next |
| `current` | match on stage (match id), highlighted on the public page |
| `status` | `draft` (hidden from the public), `live`, `done` |
| `color` | accent on the public page |
| `updatedAt`, `updatedBy`, `rev` | set by the server on every save |

The 2025 games (one collection each with `players` / `matches` / `meta`) still
open: type their id. The first save copies them into `tournaments/`; the old
collection is left as it was.

Changes save by themselves a second after the last edit. Saves carry `rev`; a
save based on an old rev gets a 409 and the operator chooses between loading
the other version or saving theirs over it, so two phones at the venue can't
silently overwrite each other. Every 10 s the app picks up saves from other
phones when it has nothing unsaved.

Messages (`global/messages`) go through the server too (`/api/messages`).

## Deploy

One-time setup:

1. **Service account key.** Firebase console → Project settings → Service accounts → *Generate new private key*. Copy it to the server as `~/battles-manager/secrets/service-account.json` (`chmod 600`). Never commit it.
2. **Tunnel or proxy hostname** pointing at `127.0.0.1:8098` on the server (cloudflared, Caddy, nginx).
3. **Cloudflare Access app** for that hostname, Google as identity provider, a policy allowing the operators' emails. Copy its **AUD tag**.
4. **Env file** `~/battles-manager/secrets/manager.env` from `deploy/manager.env.example` with `ACCESS_TEAM` and `ACCESS_AUD` filled in (`chmod 600`).

Then `DEPLOY_HOST=myserver deploy/deploy.sh` builds here, copies the build, installs production dependencies there and restarts the systemd user service.

If `ACCESS_TEAM` or `ACCESS_AUD` is missing or wrong, the app answers 403 to everything (it fails closed) and the journal says why.

## License

MIT
