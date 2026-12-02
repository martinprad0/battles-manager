<script lang="ts">
    import { Handle, Position, type NodeProps } from "@xyflow/svelte";
    import type { DndEvent } from "svelte-dnd-action";
    import { dnd, scaledFlip } from "$lib/dnd";
    import { StarOutline, StarSolid, MicrophoneSolid, CloseOutline, CogOutline } from "flowbite-svelte-icons";
    import { players, matches, meta, moveMode, snapHint, settingsFor } from "$lib/global";
    import { roundLabel } from "$lib/bracket";
    import { photoOf } from "$lib/game";
    import { Item } from "$lib/types/Item";
    import type { Match } from "$lib/types/Match";

    let { data }: NodeProps = $props();
    // a node is always the same battle (nodes are keyed by match id)
    // svelte-ignore state_referenced_locally
    const id = data.id as string;

    const match = $derived($matches.find((m) => m.id === id));
    const playerOf = (player_id: number) => $players.find((player) => player.id === player_id);

    const flipDurationMs = 120;

    // Matches are always replaced, never changed in place: a match changed in
    // place keeps its identity, so `match` above wouldn't notice and the card
    // (and its drop zone) would keep showing the old players.
    function patch(changes: Record<string, Partial<Match>>) {
        $matches = $matches.map((m) => (changes[m.id] ? { ...m, ...changes[m.id] } : m));
    }
    const without = (items: Item[], player_id: number) => items.filter((it) => it.player_id !== player_id);

    /** Winner moves on to the next match; tapping the star again undoes it. */
    function addWinner(player_id: number) {
        if (!match) return;
        const nextId = match.next ?? null;
        const next = nextId === null ? undefined : $matches.find((m) => m.id === nextId);
        const changes: Record<string, Partial<Match>> = {};
        if (player_id !== match.winner) {
            changes[id] = { winner: player_id };
            if (next) {
                // the previous winner (if any) leaves the next match, the new one enters
                let items = without(next.items, player_id);
                if (match.winner) items = without(items, match.winner);
                changes[next.id] = {
                    items: [...items, new Item(crypto.randomUUID(), player_id)],
                    winner: next.winner === match.winner ? 0 : next.winner,
                };
            }
        } else {
            changes[id] = { winner: 0 };
            if (next)
                changes[next.id] = {
                    items: without(next.items, player_id),
                    winner: next.winner === player_id ? 0 : next.winner,
                };
        }
        patch(changes);
    }

    function remove(player_id: number) {
        if (!match) return;
        if (match.winner === player_id) addWinner(player_id);
        patch({ [id]: { items: without(match!.items, player_id) } });
    }

    function handleDnd(e: CustomEvent<DndEvent<Item>>) {
        const items = e.detail.items;
        patch({ [id]: { items, winner: items.some((it) => it.player_id === match?.winner) ? match!.winner : 0 } });
    }

    const onStage = $derived($meta.current === id);
    const label = $derived(match ? roundLabel(match, { level: data.level as number | undefined, floating: !!data.floating }) : "");

    // move mode: what dropping the battle being dragged would do to this one
    const hint = $derived($snapHint);
    const isTarget = $derived(hint?.snap.kind === "join" && hint.snap.parent === id && hint.id !== id);
    const dragged = $derived(hint?.id === id ? hint.snap.kind : null);
    // wiggle out of step, like home screen icons
    const delay = `${-((id.split("").reduce((n, c) => n + c.charCodeAt(0), 0) % 7) * 0.05)}s`;
</script>

<Handle type="target" position={Position.Left} />
<Handle type="source" position={Position.Right} />
{#if match}
    <div
        class="node"
        class:live={onStage}
        class:final={id === "0"}
        class:floating={data.floating}
        class:wiggle={$moveMode && id !== "0" && !dragged}
        class:target={isTarget}
        style="--delay: {delay}"
    >
        <div class="head">
            <span class="round">{label}</span>
            {#if dragged}
                <span class="hint">{dragged === "detach" ? "Se desconecta" : dragged === "stay" ? "Vuelve a su lugar" : "Se conecta"}</span>
            {:else}
                <div class="tools nodrag nopan">
                    <button
                        class="stage"
                        class:on={onStage}
                        title={onStage ? "Quitar de tarima" : "Marcar en tarima: se resalta en la página pública"}
                        onclick={() => ($meta.current = onStage ? null : id)}
                    >
                        <MicrophoneSolid class="h-3 w-3" />
                        {#if onStage}En tarima{/if}
                    </button>
                    <button class="stage" title="Ajustes de la batalla" onclick={() => settingsFor.set(id)}>
                        <CogOutline class="h-3 w-3" />
                    </button>
                </div>
            {/if}
        </div>
        <!-- nodrag/nopan: dragging inside a match moves players, not the canvas
             (in move mode the whole battle drags instead) -->
        <section
            class="slots"
            class:nodrag={!$moveMode}
            class:nopan={!$moveMode}
            class:over={match.items.length > 2}
            use:dnd={{
                items: match.items,
                flipDurationMs,
                dragDisabled: $moveMode,
                dropAnimationDisabled: true,
                dropTargetStyle: {},
                dropTargetClasses: ["drop-target"],
            }}
            onconsider={handleDnd}
            onfinalize={handleDnd}
        >
            {#each match.items as item (item.id)}
                {@const p = playerOf(item.player_id)}
                {@const won = item.player_id === match.winner}
                <div class="slot" class:won class:lost={match.winner !== 0 && !won} animate:scaledFlip={{ duration: flipDurationMs }}>
                    <span class="seed">{item.player_id}</span>
                    {#if p && photoOf(p)}<img class="pic" src={photoOf(p)} alt="" draggable="false" />{/if}
                    <span class="name">{p?.name ?? `#${item.player_id}`}</span>
                    <button class="x" title="Quitar de esta batalla" onclick={() => remove(item.player_id)}>
                        <CloseOutline class="h-3 w-3" />
                    </button>
                    <button class="star" title={won ? "Quitar ganador" : "Ganador"} onclick={() => addWinner(item.player_id)}>
                        {#if won}<StarSolid class="h-4 w-4" />{:else}<StarOutline class="h-4 w-4" />{/if}
                    </button>
                </div>
            {/each}
        </section>
    </div>
{/if}

<style>
    :global(.svelte-flow__handle) {
        opacity: 0;
        pointer-events: none;
    }
    .node {
        width: 210px;
    }
    .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        height: 20px;
        margin-bottom: 4px;
    }
    .round {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--faint);
    }
    .final .round {
        color: var(--accent);
    }
    .stage {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 18px;
        padding: 0 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        color: var(--faint);
        cursor: pointer;
    }
    .stage:hover {
        color: var(--text);
        background: var(--surface-3);
    }
    .tools {
        display: flex;
        gap: 2px;
    }
    .hint {
        font-size: 10px;
        font-weight: 700;
        color: var(--accent);
    }
    .floating .slots {
        border-style: dashed;
    }
    .floating .round {
        color: var(--warn);
    }
    .target .slots {
        border-color: var(--accent);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent);
    }
    .wiggle {
        animation: wiggle 0.28s ease-in-out infinite alternate;
        animation-delay: var(--delay);
        cursor: grab;
    }
    .wiggle .slot {
        cursor: grab;
    }
    @keyframes wiggle {
        from {
            transform: rotate(-0.7deg);
        }
        to {
            transform: rotate(0.7deg);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .wiggle {
            animation: none;
            outline: 1px dashed var(--border-strong);
            outline-offset: 4px;
        }
    }
    .stage.on {
        background: var(--live);
        color: #0a0c10;
    }
    .slots {
        min-height: 72px;
        border-radius: 9px;
        background: var(--surface-2);
        border: 1px solid var(--border-strong);
        overflow: hidden;
        box-shadow: 0 6px 18px rgb(0 0 0 / 0.35);
    }
    .slots:empty {
        background: repeating-linear-gradient(-45deg, transparent 0 6px, rgb(255 255 255 / 0.025) 6px 12px), var(--surface);
        border-style: dashed;
        box-shadow: none;
    }
    .slots.over {
        border-color: var(--warn);
    }
    .live .slots {
        border-color: var(--live);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--live) 25%, transparent), 0 6px 18px rgb(0 0 0 / 0.35);
    }
    :global(.slots.drop-target) {
        border-color: var(--accent) !important;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 30%, transparent) !important;
    }
    .slot {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        padding: 0 4px 0 0;
        background: var(--surface-2);
        cursor: grab;
    }
    .slot + .slot {
        border-top: 1px solid var(--border);
    }
    .slot::before {
        content: "";
        align-self: stretch;
        width: 3px;
        background: transparent;
    }
    .seed {
        min-width: 22px;
        font: 11px ui-monospace, SFMono-Regular, monospace;
        color: var(--faint);
        text-align: right;
    }
    .pic {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        object-fit: cover;
        flex: none;
        margin-right: -2px;
        pointer-events: none;
    }
    .name {
        flex: 1;
        min-width: 0;
        font-weight: 600;
        font-size: 13px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .won {
        background: color-mix(in srgb, var(--accent) 16%, var(--surface-2));
    }
    .won::before {
        background: var(--accent);
    }
    .won .name {
        color: var(--text);
    }
    .lost .name,
    .lost .seed {
        opacity: 0.45;
        text-decoration: line-through;
        text-decoration-color: rgb(255 255 255 / 0.25);
    }
    .star,
    .x {
        display: grid;
        place-items: center;
        width: 26px;
        height: 26px;
        border-radius: 6px;
        color: var(--faint);
        cursor: pointer;
    }
    .star:hover,
    .x:hover {
        background: var(--surface-3);
        color: var(--text);
    }
    .won .star {
        color: #ffd000;
    }
    .x {
        opacity: 0;
    }
    .slot:hover .x {
        opacity: 1;
    }
</style>
