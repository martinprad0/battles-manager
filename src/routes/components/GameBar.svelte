<!-- Top bar: open tournament (folder → list of all of them), its public
     settings, and whether everything is saved. -->
<script lang="ts">
    import { onMount } from "svelte";
    import {
        FolderOpenOutline,
        FloppyDiskOutline,
        ArrowUpRightFromSquareOutline,
        ChevronDownOutline,
    } from "flowbite-svelte-icons";
    import { STATUS_LABEL, type GameStatus } from "$lib/game";
    import { gameId, meta, saveState, legacy, loadGame, pushGame, overwrite, hasUnsaved } from "$lib/global";

    let { onprojects }: { onprojects: () => void } = $props();

    const PUBLIC_URL = "https://calicapitalfest.com/tournament-test";
    const STATUSES: { value: GameStatus; label: string }[] = [
        { value: "draft", label: "Borrador" },
        { value: "live", label: "En vivo" },
        { value: "done", label: "Finalizado" },
    ];

    let me = $state({ email: "", backend: "" });
    let note = $state("");
    let now = $state(Date.now());

    onMount(() => {
        fetch("/api/me")
            .then((r) => r.ok && r.json())
            .then((d) => d && (me = d));
        const t = new URLSearchParams(location.search).get("t");
        if (t)
            loadGame(t).then(
                (r) => r === "new" && (note = "No existe: se crea con el primer cambio"),
                (e) => (note = e.message),
            );
        const tick = setInterval(() => (now = Date.now()), 5000);
        return () => clearInterval(tick);
    });

    $effect(() => {
        // the address always names the open tournament, so a reload reopens it
        if ($gameId) history.replaceState(null, "", `?t=${$gameId}`);
    });

    const save = $derived.by(() => {
        const s = $saveState;
        if (s.kind === "saving") return { tone: "warn", text: "Guardando…" };
        if (s.kind === "dirty") return { tone: "warn", text: $legacy ? "Torneo 2025: se copia al guardar" : "Sin guardar" };
        if (s.kind === "saved") {
            const sec = Math.round((now - s.at) / 1000);
            return { tone: "ok", text: sec < 10 ? "Guardado" : `Guardado hace ${sec < 60 ? `${sec} s` : `${Math.round(sec / 60)} min`}` };
        }
        if (s.kind === "error") return { tone: "danger", text: `No se guardó: ${s.message.slice(0, 120)}` };
        if (s.kind === "conflict") return { tone: "danger", text: "Conflicto" };
        return null;
    });
</script>

<header class="bar">
    <div class="brand">
        <span class="logo" aria-hidden="true">B</span>
        <span class="brand__name">Battles manager</span>
    </div>

    <button class="project" onclick={onprojects} title="Todos los torneos">
        <FolderOpenOutline class="h-4 w-4" />
        {#if $gameId}
            <span class="dot" style="background: {$meta.color}"></span>
            <span class="project__name">{$meta.name || $gameId}</span>
            <span class="project__id">{$gameId}</span>
        {:else}
            <span class="project__name">Torneos</span>
        {/if}
        <ChevronDownOutline class="h-3 w-3 opacity-60" />
    </button>

    {#if $gameId}
        <div class="group">
            <label class="sr-only" for="gname">Nombre visible</label>
            <input id="gname" class="field name" bind:value={$meta.name} placeholder="Nombre visible" title="Nombre en la página pública" />
            <div class="seg" role="radiogroup" aria-label="Estado en la página pública">
                {#each STATUSES as s (s.value)}
                    <button
                        role="radio"
                        aria-checked={$meta.status === s.value}
                        class="seg__opt seg__opt--{s.value}"
                        class:on={$meta.status === s.value}
                        title={STATUS_LABEL[s.value]}
                        onclick={() => ($meta.status = s.value)}>{s.label}</button
                    >
                {/each}
            </div>
            <label class="swatch" title="Color en la página pública">
                <input type="color" bind:value={$meta.color} />
            </label>
        </div>
    {/if}

    <div class="right">
        {#if note}<span class="note">{note}</span>{/if}
        {#if $gameId}
            {#if save}
                <span class="save save--{save.tone}" title={save.text}><span class="dot"></span>{save.text}</span>
            {/if}
            <button class="btn btn--icon" onclick={() => pushGame()} title="Guardar ahora"><FloppyDiskOutline class="h-4 w-4" /></button>
            <a class="btn" href="{PUBLIC_URL}?t={$gameId}" target="_blank" rel="noopener">
                Pública <ArrowUpRightFromSquareOutline class="h-3 w-3" />
            </a>
        {/if}
        <span class="who" title={me.backend}>{me.email}</span>
    </div>
</header>

{#if $saveState.kind === "conflict"}
    <div class="banner banner--warn">
        Alguien más guardó este torneo mientras lo editabas; tus últimos cambios no se guardaron.
        <button class="btn" onclick={() => !hasUnsaved() || confirm("Se pierden tus cambios sin guardar. ¿Seguir?") ? loadGame($gameId) : null}>Cargar su versión</button>
        <button class="btn btn--danger" onclick={() => overwrite()}>Guardar la mía encima</button>
    </div>
{/if}
{#if me.backend.startsWith("local")}
    <div class="banner banner--info">Modo local: se guarda en archivos ({me.backend}), no en Firestore.</div>
{/if}

<style>
    .bar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 12px;
        flex-wrap: wrap;
    }
    .brand {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-right: 4px;
    }
    .logo {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        display: grid;
        place-items: center;
        font-weight: 800;
        color: #0a0c10;
        background: linear-gradient(135deg, var(--accent), #ffd000);
    }
    .brand__name {
        font-weight: 700;
        letter-spacing: 0.01em;
    }
    .project {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        padding: 0 12px;
        border-radius: 10px;
        border: 1px solid var(--border-strong);
        background: var(--surface-2);
        color: var(--text);
        cursor: pointer;
        max-width: 340px;
    }
    .project:hover {
        background: var(--surface-3);
    }
    .project__name {
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .project__id {
        font: 12px ui-monospace, SFMono-Regular, monospace;
        color: var(--faint);
    }
    .group {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .name {
        width: 190px;
    }
    .seg {
        display: inline-flex;
        padding: 3px;
        gap: 2px;
        border-radius: 9px;
        background: var(--bg);
        border: 1px solid var(--border-strong);
    }
    .seg__opt {
        height: 26px;
        padding: 0 10px;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 600;
        color: var(--muted);
        cursor: pointer;
    }
    .seg__opt:hover {
        color: var(--text);
    }
    .seg__opt.on {
        background: var(--surface-3);
        color: var(--text);
    }
    .seg__opt--live.on {
        background: color-mix(in srgb, var(--live) 18%, transparent);
        color: var(--live);
    }
    .seg__opt--done.on {
        background: color-mix(in srgb, var(--ok) 16%, transparent);
        color: var(--ok);
    }
    .swatch {
        width: 32px;
        height: 32px;
        border-radius: 8px;
        border: 1px solid var(--border-strong);
        overflow: hidden;
        cursor: pointer;
        background: var(--accent);
    }
    .swatch input {
        opacity: 0;
        width: 100%;
        height: 100%;
        cursor: pointer;
    }
    .right {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }
    .save {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--muted);
        max-width: 280px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .save .dot {
        background: var(--faint);
    }
    .save--ok .dot {
        background: var(--ok);
    }
    .save--warn .dot {
        background: var(--warn);
    }
    .save--danger {
        color: var(--danger);
    }
    .save--danger .dot {
        background: var(--danger);
    }
    .who {
        font-size: 12px;
        color: var(--faint);
    }
    .note {
        font-size: 12px;
        color: var(--muted);
    }
    .banner {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin: 0 12px 10px;
        padding: 8px 12px;
        border-radius: 8px;
        font-size: 13px;
    }
    .banner--warn {
        background: color-mix(in srgb, var(--warn) 14%, var(--surface));
        border: 1px solid color-mix(in srgb, var(--warn) 40%, transparent);
    }
    .banner--info {
        background: var(--surface);
        border: 1px dashed var(--border-strong);
        color: var(--muted);
        font-size: 12px;
        padding: 4px 12px;
    }
</style>
