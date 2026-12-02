<!-- Every tournament (new ones and 2025 ones not copied yet), and the form to
     create one. A modal from the folder button, or the home screen when
     nothing is open (`inline`). -->
<script lang="ts">
    import { onMount } from "svelte";
    import { PlusOutline, CloseOutline, SearchOutline } from "flowbite-svelte-icons";
    import { isGameId } from "$lib/game";
    import { gameId, listGames, loadGame, createGame, hasUnsaved, type GameSummary } from "$lib/global";

    let { inline = false, onclose = () => {} }: { inline?: boolean; onclose?: () => void } = $props();

    let games = $state<GameSummary[] | null>(null);
    let error = $state("");
    let q = $state("");
    let creating = $state(false);
    let busy = $state(false);

    // new tournament form
    let name = $state("");
    let id = $state("");
    let idTouched = $state(false);
    let rounds = $state(4);
    let color = $state("#ff46d4");
    const SWATCHES = ["#ff46d4", "#00e7ff", "#acff00", "#fed000", "#ff5c35", "#7c6cff"];

    const slug = (s: string) =>
        s
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40);
    $effect(() => {
        if (!idTouched) id = name ? `${new Date().getFullYear()}-${slug(name)}` : "";
    });

    onMount(() => {
        listGames().then(
            (g) => (games = g),
            (e) => (error = e.message),
        );
        if (!inline) {
            const esc = (e: KeyboardEvent) => e.key === "Escape" && onclose();
            addEventListener("keydown", esc);
            return () => removeEventListener("keydown", esc);
        }
    });

    const match = (g: GameSummary) => !q || `${g.name} ${g.id}`.toLowerCase().includes(q.toLowerCase());
    const current = $derived((games ?? []).filter((g) => !g.legacy && match(g)).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)));
    const old = $derived((games ?? []).filter((g) => g.legacy && match(g)));

    function ago(ms?: number) {
        if (!ms) return "—";
        const s = Math.round((Date.now() - ms) / 1000);
        if (s < 60) return "hace un momento";
        if (s < 3600) return `hace ${Math.round(s / 60)} min`;
        if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
        return new Date(ms).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
    }
    const STATUS: Record<string, [string, string]> = {
        draft: ["Borrador", ""],
        live: ["En vivo", "pill--live"],
        done: ["Finalizado", "pill--done"],
    };

    async function open(target: string) {
        if (target === $gameId) return onclose();
        if (hasUnsaved() && !confirm("Hay cambios sin guardar en este torneo. ¿Abrir otro igual?")) return;
        busy = true;
        try {
            await loadGame(target);
            onclose();
        } catch (e) {
            error = (e as Error).message;
        } finally {
            busy = false;
        }
    }

    async function create(e: SubmitEvent) {
        e.preventDefault();
        error = "";
        if (!name.trim()) return (error = "Ponle un nombre");
        if (!isGameId(id)) return (error = "El ID solo puede tener letras, números, - y _");
        if (hasUnsaved() && !confirm("Hay cambios sin guardar en este torneo. ¿Crear otro igual?")) return;
        busy = true;
        try {
            await createGame(id, name.trim(), rounds, color);
            onclose();
        } catch (e) {
            error = (e as Error).message;
        } finally {
            busy = false;
        }
    }
</script>

{#snippet body()}
    <div class="head">
        <div>
            <h2>Torneos</h2>
            <p class="sub">{games ? `${current.length} torneos · ${old.length} de 2025 sin copiar` : "Cargando…"}</p>
        </div>
        <div class="head__actions">
            <label class="search">
                <SearchOutline class="h-4 w-4" />
                <input class="field" placeholder="Buscar…" bind:value={q} />
            </label>
            <button class="btn btn--primary" onclick={() => (creating = !creating)}>
                <PlusOutline class="h-4 w-4" /> Nuevo torneo
            </button>
            {#if !inline}
                <button class="btn btn--icon" onclick={onclose} title="Cerrar"><CloseOutline class="h-4 w-4" /></button>
            {/if}
        </div>
    </div>

    {#if creating}
        <form class="create" onsubmit={create}>
            <label class="f">
                <span class="label">Nombre</span>
                <input class="field" bind:value={name} placeholder="Soul Train" />
            </label>
            <label class="f">
                <span class="label">ID</span>
                <input class="field mono" bind:value={id} oninput={() => (idTouched = true)} placeholder="2026-soultrain" />
            </label>
            <label class="f f--sm">
                <span class="label">Cuadro</span>
                <select class="field" bind:value={rounds}>
                    {#each [2, 3, 4, 5, 6] as r (r)}<option value={r}>Top {2 ** r}</option>{/each}
                </select>
            </label>
            <div class="f">
                <span class="label">Color</span>
                <div class="swatches">
                    {#each SWATCHES as c (c)}
                        <button type="button" class="sw" class:on={color === c} style="background: {c}" aria-label="Color {c}" onclick={() => (color = c)}></button>
                    {/each}
                    <input type="color" bind:value={color} title="Otro color" />
                </div>
            </div>
            <button class="btn btn--primary create__go" disabled={busy}>Crear</button>
        </form>
    {/if}

    {#if error}<p class="error">{error}</p>{/if}

    <div class="list">
        {#each current as g (g.id)}
            <button class="row" class:active={g.id === $gameId} disabled={busy} onclick={() => open(g.id)}>
                <span class="dot" style="background: {g.color ?? 'var(--faint)'}"></span>
                <span class="row__name">{g.name}<span class="mono row__id">{g.id}</span></span>
                <span class="pill {STATUS[g.status]?.[1] ?? ''}">{STATUS[g.status]?.[0] ?? g.status}</span>
                <span class="row__meta">{g.players ?? 0} competidores</span>
                <span class="row__meta">{g.depth ? `Top ${2 ** g.depth}` : ""}</span>
                <span class="row__meta row__ago">{ago(g.updatedAt)}</span>
            </button>
        {:else}
            {#if games}<p class="empty">{q ? "Nada coincide." : "Todavía no hay torneos. Crea el primero."}</p>{/if}
        {/each}

        {#if old.length}
            <p class="label section">2025 · se copian al guardarlos</p>
            {#each old as g (g.id)}
                <button class="row" disabled={busy} onclick={() => open(g.id)}>
                    <span class="dot" style="background: var(--faint)"></span>
                    <span class="row__name mono">{g.id}</span>
                    <span class="pill pill--legacy">2025</span>
                    <span class="row__meta"></span>
                    <span class="row__meta"></span>
                    <span class="row__meta"></span>
                </button>
            {/each}
        {/if}
    </div>
{/snippet}

{#if inline}
    <section class="panel panel--inline">{@render body()}</section>
{:else}
    <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
        <div class="panel" role="dialog" aria-modal="true" aria-label="Torneos" tabindex="-1">{@render body()}</div>
    </div>
{/if}

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 50;
        background: rgb(0 0 0 / 0.6);
        backdrop-filter: blur(3px);
        display: grid;
        place-items: start center;
        padding: 8vh 16px 16px;
        overflow: auto;
    }
    .panel {
        width: min(860px, 100%);
        background: var(--surface);
        border: 1px solid var(--border-strong);
        border-radius: 14px;
        box-shadow: 0 30px 80px rgb(0 0 0 / 0.5);
        padding: 18px;
    }
    .panel--inline {
        margin: 0 auto;
        box-shadow: none;
    }
    .head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 14px;
    }
    h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
    }
    .sub {
        margin: 2px 0 0;
        color: var(--muted);
        font-size: 12px;
    }
    .head__actions {
        display: flex;
        gap: 8px;
        align-items: center;
    }
    .search {
        position: relative;
        display: flex;
        align-items: center;
        color: var(--faint);
    }
    .search :global(svg) {
        position: absolute;
        left: 9px;
    }
    .search .field {
        padding-left: 30px;
        width: 180px;
    }
    .create {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 12px;
        padding: 14px;
        margin-bottom: 14px;
        border-radius: 10px;
        background: var(--surface-2);
        border: 1px solid var(--border);
    }
    .f {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .f .field {
        width: 200px;
    }
    .f--sm .field {
        width: 110px;
    }
    .swatches {
        display: flex;
        gap: 6px;
        align-items: center;
        height: 32px;
    }
    .sw {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
    }
    .sw.on {
        border-color: var(--text);
    }
    .swatches input {
        width: 26px;
        height: 26px;
        border: 0;
        padding: 0;
        background: none;
        cursor: pointer;
    }
    .create__go {
        margin-left: auto;
    }
    .mono {
        font-family: ui-monospace, SFMono-Regular, monospace;
    }
    .error {
        margin: 0 0 12px;
        color: var(--danger);
        font-size: 13px;
    }
    .list {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .row {
        display: grid;
        grid-template-columns: 10px minmax(0, 1fr) 90px 120px 70px 110px;
        align-items: center;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 9px;
        border: 1px solid transparent;
        background: var(--surface-2);
        color: var(--text);
        text-align: left;
        cursor: pointer;
    }
    .row:hover {
        border-color: var(--border-strong);
        background: var(--surface-3);
    }
    .row.active {
        border-color: var(--accent);
    }
    .row__name {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .row__id {
        margin-left: 8px;
        font-size: 12px;
        font-weight: 400;
        color: var(--faint);
    }
    .row__meta {
        font-size: 12px;
        color: var(--muted);
    }
    .row__ago {
        text-align: right;
    }
    .section {
        margin: 14px 0 4px;
    }
    .empty {
        padding: 24px;
        text-align: center;
        color: var(--muted);
    }
    @media (max-width: 640px) {
        .row {
            grid-template-columns: 10px minmax(0, 1fr) auto;
        }
        .row .row__meta {
            display: none;
        }
    }
</style>
