<!-- Edits the selected competitor: name and every info field. -->
<script lang="ts">
    import { CloseOutline, TrashBinOutline, PlusOutline } from "flowbite-svelte-icons";
    import { players, matches } from "$lib/global";
    import { photoOf } from "$lib/game";

    let { id, onclose }: { id: number; onclose: () => void } = $props();

    const i = $derived($players.findIndex((p) => p.id === id));
    const p = $derived($players[i]);
    let newKey = $state("");

    const battles = $derived(
        $matches
            .filter((m) => m.items.some((it) => it.player_id === id))
            .map((m) => ({ id: m.id, won: m.winner === id, lost: m.winner !== 0 && m.winner !== id })),
    );

    // players are replaced, not changed in place, so every card sees the edit
    function setName(name: string) {
        $players = $players.map((x) => (x.id === id ? { ...x, name } : x));
    }
    function setInfo(k: string, raw: string) {
        const v = k === "score" && raw !== "" && !isNaN(Number(raw)) ? Number(raw) : raw;
        $players = $players.map((x) => (x.id === id ? { ...x, info: { ...x.info, [k]: v } } : x));
    }

    function addField() {
        const k = newKey.trim();
        if (!k || k in p.info) return;
        // every competitor gets the field, so the cards stay comparable
        $players = $players.map((x) => ({ ...x, info: { ...x.info, [k]: "" } }));
        newKey = "";
    }

    function removeField(k: string) {
        if (!confirm(`¿Quitar el campo «${k}» de todos los competidores?`)) return;
        $players = $players.map((x) => {
            const { [k]: _, ...info } = x.info;
            return { ...x, info };
        });
    }

    function removePlayer() {
        if (!confirm(`¿Eliminar a ${p.name}? También sale del cuadro.`)) return;
        $matches = $matches.map((m) => ({
            ...m,
            items: m.items.filter((it) => it.player_id !== id),
            winner: m.winner === id ? 0 : m.winner,
        }));
        $players = $players.filter((x) => x.id !== id);
        onclose();
    }
</script>

{#if p}
    <aside class="insp">
        <div class="top">
            <span class="label">Competidor #{p.id}</span>
            <button class="btn btn--icon" title="Cerrar" onclick={onclose}><CloseOutline class="h-4 w-4" /></button>
        </div>

        <div class="who">
            {#if photoOf(p)}<img class="photo" src={photoOf(p)} alt="" />{/if}
            {#if !("photo" in p.info)}
                <button class="btn" onclick={() => setInfo("photo", "")} title="Agrega el campo photo (dirección web de una imagen)">Agregar foto</button>
            {/if}
        </div>

        <label class="f">
            <span class="label">Nombre</span>
            <input class="field" value={p.name} oninput={(e) => setName(e.currentTarget.value)} />
        </label>

        {#each Object.keys(p.info) as k (k)}
            <div class="f">
                <span class="label">{k}</span>
                <div class="row">
                    <input
                        class="field"
                        type={k === "score" ? "number" : k === "photo" ? "url" : "text"}
                        placeholder={k === "photo" ? "https://… (dirección de la imagen)" : ""}
                        value={p.info[k]}
                        oninput={(e) => setInfo(k, e.currentTarget.value)}
                    />
                    <button class="btn btn--icon" title="Quitar el campo de todos" onclick={() => removeField(k)}><CloseOutline class="h-3 w-3" /></button>
                </div>
            </div>
        {/each}

        <form class="row" onsubmit={(e) => (e.preventDefault(), addField())}>
            <input class="field" placeholder="Nuevo campo (p. ej. style)" bind:value={newKey} />
            <button class="btn btn--icon" title="Agregar campo" disabled={!newKey.trim()}><PlusOutline class="h-4 w-4" /></button>
        </form>

        <div class="f">
            <span class="label">En el cuadro</span>
            {#if battles.length}
                <p class="battles">
                    {#each battles as b (b.id)}
                        <span class="pill" class:pill--done={b.won} class:lost={b.lost}>{b.id === "0" ? "Final" : `Batalla ${b.id}`}{b.won ? " ✓" : ""}</span>
                    {/each}
                </p>
            {:else}
                <p class="muted">Todavía no está en ninguna batalla.</p>
            {/if}
        </div>

        <button class="btn btn--danger del" onclick={removePlayer}><TrashBinOutline class="h-4 w-4" /> Eliminar competidor</button>
    </aside>
{/if}

<style>
    .insp {
        width: 280px;
        flex: none;
        border-left: 1px solid var(--border);
        padding: 12px;
        overflow: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
        background: var(--surface);
    }
    .top {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }
    .f {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .f > .field,
    .row .field {
        width: 100%;
    }
    .who:empty {
        display: none;
    }
    .photo {
        width: 96px;
        height: 96px;
        border-radius: 12px;
        object-fit: cover;
        border: 1px solid var(--border-strong);
    }
    .row {
        display: flex;
        gap: 6px;
    }
    .battles {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 0;
    }
    .lost {
        text-decoration: line-through;
    }
    .muted {
        margin: 0;
        color: var(--muted);
        font-size: 12px;
    }
    .del {
        margin-top: auto;
        justify-content: center;
    }
</style>
