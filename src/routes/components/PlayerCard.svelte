<!-- One competitor in the pool. Click selects (opens the editor), drag places. -->
<script lang="ts">
    import type { Player } from "$lib/types/Player";
    import { photoOf } from "$lib/game";

    let {
        player,
        round,
        depth,
        selected = false,
        onselect,
    }: { player: Player; round?: number; depth: number; selected?: boolean; onselect: () => void } = $props();

    const initials = $derived(
        player.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase())
            .join("") || "?",
    );
    // hue from the id, so each competitor keeps a recognisable avatar colour
    const hue = $derived((player.id * 47) % 360);
    const score = $derived(player.info.score);
    const country = $derived(player.info.country);
    const style = $derived(player.info.style);
    const photo = $derived(photoOf(player));
    let broken = $state<string | null>(null);
    const stage = $derived(
        round === undefined ? null : round === 0 ? "Final" : round === 1 ? "Semi" : round === 2 ? "Cuartos" : round === depth - 1 ? "En cuadro" : `Top ${2 ** (round + 1)}`,
    );
</script>

<div
    class="card"
    class:selected
    class:placed={round !== undefined}
    role="button"
    tabindex="0"
    onclick={onselect}
    onkeydown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onselect())}
>
    <span class="avatar" style="--h: {hue}">
        {#if photo && broken !== photo}
            <img src={photo} alt="" loading="lazy" draggable="false" onerror={() => (broken = photo)} />
        {:else}{initials}{/if}
    </span>
    <span class="body">
        <span class="name">{player.name}</span>
        <span class="meta">
            <span class="num">#{player.id}</span>
            {#if country}<span>{country}</span>{/if}
            {#if style}<span>{style}</span>{/if}
        </span>
    </span>
    <span class="side">
        {#if score !== undefined && score !== ""}<span class="score" title="Puntaje">{score}</span>{/if}
        {#if stage}<span class="stage">{stage}</span>{/if}
    </span>
</div>

<style>
    .card {
        height: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--surface-2);
        border: 1px solid var(--border);
        cursor: grab;
        user-select: none;
        transition: border-color 0.12s, background 0.12s;
    }
    .card:hover {
        border-color: var(--border-strong);
        background: var(--surface-3);
    }
    .card.selected {
        border-color: var(--accent);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent);
    }
    .card.placed {
        background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
    }
    .avatar {
        flex: none;
        width: 36px;
        height: 36px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        font-weight: 800;
        font-size: 13px;
        color: hsl(var(--h) 90% 82%);
        background: hsl(var(--h) 45% 22%);
        overflow: hidden;
    }
    .avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        pointer-events: none;
    }
    .body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .name {
        font-weight: 650;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .meta {
        display: flex;
        gap: 6px;
        font-size: 11px;
        color: var(--muted);
        overflow: hidden;
        white-space: nowrap;
    }
    .num {
        font-family: ui-monospace, SFMono-Regular, monospace;
        color: var(--faint);
    }
    .side {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 4px;
    }
    .score {
        min-width: 26px;
        height: 20px;
        padding: 0 6px;
        border-radius: 6px;
        background: var(--bg);
        border: 1px solid var(--border-strong);
        font: 600 11px ui-monospace, SFMono-Regular, monospace;
        display: grid;
        place-items: center;
    }
    .stage {
        font-size: 10px;
        font-weight: 700;
        color: var(--accent);
        white-space: nowrap;
    }
</style>
