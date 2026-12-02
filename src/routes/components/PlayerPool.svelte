<!-- Competitors: a grid of cards to drag into the bracket, and an inspector to
     edit the selected one. Dragging copies: the card stays here (marked
     "en cuadro") so a player is never lost from the list. -->
<script lang="ts">
    import { flip } from "svelte/animate";
    import { TRIGGERS, SHADOW_ITEM_MARKER_PROPERTY_NAME, type DndEvent } from "svelte-dnd-action";
    import { dnd } from "$lib/dnd";
    import { UserAddOutline, SearchOutline, TrashBinOutline, ClipboardListOutline } from "flowbite-svelte-icons";
    import { players, matches, depth } from "$lib/global";
    import { layout } from "$lib/bracket";
    import PlayerCard from "./PlayerCard.svelte";
    import PlayerInspector from "./PlayerInspector.svelte";

    type PoolItem = { id: string; player_id: number; [SHADOW_ITEM_MARKER_PROPERTY_NAME]?: boolean };

    let q = $state("");
    let sort = $state<"score" | "name" | "id">("score");
    let selected = $state<number | null>(null);
    let dragging = $state(false);
    let items = $state<PoolItem[]>([]);
    let trash = $state<PoolItem[]>([]);
    let pasteOpen = $state(false);
    let pasteText = $state("");

    /** player id → furthest round reached, for the card badge */
    const placed = $derived.by(() => {
        const at = new Map<number, number>();
        const shown = layout($matches, $depth).placed;
        for (const m of $matches) {
            const p = shown.get(m.id);
            if (!p) continue;
            // a battle not connected yet counts as the first round
            const level = p.level ?? $depth - 1; // 0 = final
            for (const it of m.items) at.set(it.player_id, Math.min(at.get(it.player_id) ?? 99, level));
        }
        return at;
    });

    const visible = $derived.by(() => {
        const needle = q.trim().toLowerCase();
        const list = $players.filter(
            (p) => !needle || p.name.toLowerCase().includes(needle) || Object.values(p.info).some((v) => String(v).toLowerCase().includes(needle)),
        );
        return list.sort((a, b) =>
            sort === "name" ? a.name.localeCompare(b.name, "es") : sort === "id" ? a.id - b.id : Number(b.info.score ?? 0) - Number(a.info.score ?? 0),
        );
    });

    // the zone's items follow the list, except mid-drag (the library owns them
    // then). Fresh ids each time, so a card dropped into a match keeps an id
    // nothing else uses.
    let build = 0;
    $effect(() => {
        const v = visible;
        if (dragging) return;
        build++;
        items = v.map((p) => ({ id: `p${p.id}-${build}-${Date.now().toString(36)}`, player_id: p.id }));
    });

    function consider(e: CustomEvent<DndEvent<PoolItem>>) {
        const { trigger, id } = e.detail.info;
        if (trigger === TRIGGERS.DRAG_STARTED) {
            dragging = true;
            // keep a copy of the dragged card in place, under a new id
            const idx = items.findIndex((it) => it.id === id);
            const next = e.detail.items.filter((it) => !it[SHADOW_ITEM_MARKER_PROPERTY_NAME]);
            if (idx >= 0) next.splice(idx, 0, { ...items[idx], id: `${id}-copy-${Date.now()}` });
            items = next;
        } else {
            items = e.detail.items;
        }
    }
    function finalize(e: CustomEvent<DndEvent<PoolItem>>) {
        items = e.detail.items;
        dragging = false;
    }
    // what a match card dropped here was: it's removed from that match
    // (the match's own finalize does it); this zone just forgets it
    function trashConsider(e: CustomEvent<DndEvent<PoolItem>>) {
        trash = e.detail.items;
    }
    function trashFinalize() {
        trash = [];
    }

    function addPlayer() {
        const id = Math.max(0, ...$players.map((p) => p.id)) + 1;
        const keys = $players.length ? Object.keys($players[0].info) : ["score", "country"];
        const info: Record<string, string | number> = {};
        for (const k of keys) info[k] = k === "score" ? 0 : "";
        $players = [...$players, { id, name: `Competidor ${id}`, info }];
        selected = id;
    }

    // one per line: "Nombre", "Nombre, País", or "Nombre<TAB>País<TAB>Puntaje"
    function importList() {
        const keys = $players.length ? Object.keys($players[0].info) : ["score", "country"];
        let id = Math.max(0, ...$players.map((p) => p.id));
        const added = pasteText
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line) => {
                const [name, ...rest] = line.split(/\t|,|;| - /).map((s) => s.trim());
                const info: Record<string, string | number> = {};
                for (const k of keys) info[k] = k === "score" ? 0 : "";
                const fields = keys.filter((k) => k !== "score");
                rest.forEach((v, n) => {
                    if (/^\d+(\.\d+)?$/.test(v) && "score" in info) info.score = Number(v);
                    else if (fields[n] !== undefined) info[fields[n]] = v;
                });
                return { id: ++id, name, info };
            })
            .filter((p) => p.name);
        $players = [...$players, ...added];
        pasteText = "";
        pasteOpen = false;
    }
</script>

<div class="pool">
    <div class="main">
        <div class="toolbar">
            <label class="search">
                <SearchOutline class="h-4 w-4" />
                <input class="field" placeholder="Buscar nombre, país…" bind:value={q} />
            </label>
            <select class="field" bind:value={sort} title="Ordenar">
                <option value="score">Por puntaje</option>
                <option value="name">Por nombre</option>
                <option value="id">Por número</option>
            </select>
            <span class="hint">Arrastra una tarjeta a una batalla</span>
            <div class="spacer"></div>
            <section
                class="trash"
                title="Suelta aquí un competidor de una batalla para quitarlo"
                use:dnd={{ items: trash, morphDisabled: true, dropTargetStyle: {}, dropTargetClasses: ["trash--over"] }}
                onconsider={trashConsider}
                onfinalize={trashFinalize}
            >
                {#each trash as t (t.id)}<span class="ghost">Soltar para quitar</span>{/each}
            </section>
            <button class="btn" onclick={() => (pasteOpen = !pasteOpen)}><ClipboardListOutline class="h-4 w-4" /> Pegar lista</button>
            <button class="btn btn--primary" onclick={addPlayer}><UserAddOutline class="h-4 w-4" /> Agregar</button>
        </div>

        {#if pasteOpen}
            <div class="paste">
                <textarea class="field" rows="4" bind:value={pasteText} placeholder={"Un competidor por línea:\nFigaro, Colombia, 12\nLa Pantera\tMéxico"}></textarea>
                <div class="paste__go">
                    <button class="btn" onclick={() => (pasteOpen = false)}>Cancelar</button>
                    <button class="btn btn--primary" disabled={!pasteText.trim()} onclick={importList}>Agregar {pasteText.split("\n").filter((l) => l.trim()).length}</button>
                </div>
            </div>
        {/if}

        <section
            class="grid"
            use:dnd={{ items, flipDurationMs: 150, dropFromOthersDisabled: true, dropAnimationDisabled: true, dropTargetStyle: {} }}
            onconsider={consider}
            onfinalize={finalize}
        >
            {#each items as item (item.id)}
                {@const p = $players.find((x) => x.id === item.player_id)}
                <div class="cell" animate:flip={{ duration: 150 }}>
                    {#if p}
                        <PlayerCard
                            player={p}
                            round={placed.get(p.id)}
                            depth={$depth}
                            selected={selected === p.id}
                            onselect={() => (selected = selected === p.id ? null : p.id)}
                        />
                    {/if}
                </div>
            {/each}
        </section>
        {#if !$players.length}
            <p class="empty">Sin competidores. Agrega uno o pega una lista.</p>
        {:else if !visible.length}
            <p class="empty">Nadie coincide con «{q}».</p>
        {/if}
    </div>

    {#if selected !== null && $players.some((p) => p.id === selected)}
        <PlayerInspector id={selected} onclose={() => (selected = null)} />
    {/if}
</div>

<style>
    .pool {
        display: flex;
        height: 100%;
    }
    .main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
    }
    .toolbar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        flex-wrap: wrap;
        flex: none;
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
        width: 220px;
    }
    .hint {
        font-size: 12px;
        color: var(--faint);
    }
    .spacer {
        flex: 1;
    }
    .trash {
        width: 120px;
        height: 32px;
        border-radius: 8px;
        border: 1px dashed var(--border-strong);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        color: var(--faint);
        font-size: 12px;
    }
    .trash:empty::before {
        content: "🗑  Quitar";
    }
    :global(.trash.trash--over) {
        border-color: var(--danger);
        background: color-mix(in srgb, var(--danger) 12%, transparent);
    }
    /* the drag library's placeholder while a card hovers here: must keep a
       real size, or the library thinks the card left the zone */
    .ghost {
        width: 100%;
        height: 100%;
        display: grid;
        place-items: center;
        color: var(--danger);
        font-weight: 600;
        visibility: visible !important;
    }
    .paste {
        margin: 0 12px 10px;
        display: flex;
        gap: 10px;
        align-items: flex-end;
    }
    .paste textarea {
        flex: 1;
        height: auto;
        padding: 8px 10px;
        resize: vertical;
        font-family: ui-monospace, SFMono-Regular, monospace;
    }
    .paste__go {
        display: flex;
        gap: 6px;
    }
    .grid {
        flex: 1;
        min-height: 0;
        overflow: auto;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
        grid-auto-rows: 64px;
        gap: 8px;
        padding: 2px 12px 12px;
        align-content: start;
    }
    .cell {
        min-width: 0;
    }
    .empty {
        padding: 24px;
        text-align: center;
        color: var(--muted);
    }
</style>
