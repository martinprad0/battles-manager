<!-- "En vivo" (show laptop only): drives the screen in OBS through the show
     channel. Three columns:
       Guion     the run of show (show/rundown.json): click a cue to put its
                 scene on air; "Siguiente" (Space) takes the next one. Cues
                 are dragged to reorder; a scene dragged in from Escenas
                 becomes a new cue; ✎ time and signal, ✕ removes
       Escenas   every scene file, by group; ▶ puts it on air, a click opens
                 it on the right to edit. Scenes are dragged to reorder or
                 into another group (saved as `order` / `group` in their
                 files); a group's ↑ ↓ moves it, ✎ renames it
       Editar    the selected scene's settings (saved into its file, so on
                 air it changes at once), or the teams
     Keys (not while typing): Space next cue, B black, S VS (battle). -->
<script lang="ts">
    import { onMount } from "svelte";
    import { caps, groupLabel, library, linked, oldScreens, reloadScreens, saveRundown, saveScene, sceneGroups, screens, set, show, sync, lastError, type Cue, type Scene } from "$lib/show";
    import SceneInspector from "./SceneInspector.svelte";
    import TeamsEditor from "./TeamsEditor.svelte";
    import Monitors from "./Monitors.svelte";

    let { full = false }: { full?: boolean } = $props();

    const scenes = $derived($library.scenes);
    const byId = $derived(new Map(scenes.map((s) => [s.id, s])));
    const onAir = $derived($show ? byId.get($show.scene) : undefined);
    let selected = $state("");
    let right = $state<"scene" | "teams">("scene");
    let filter = $state("");
    // the two small screens (cost a little GPU; can be hidden)
    let monitors = $state(localStorage.getItem("envivo.monitors") !== "0");
    $effect(() => localStorage.setItem("envivo.monitors", monitors ? "1" : "0"));

    const allGroups = $derived(sceneGroups(scenes));
    const groups = $derived.by(() => {
        const f = filter.trim().toLowerCase();
        if (!f) return allGroups;
        return allGroups.map(([g, l]) => [g, l.filter((s) => `${s.code ?? ""} ${s.name} ${s.id}`.toLowerCase().includes(f))] as [string, Scene[]]).filter(([, l]) => l.length);
    });

    // ---- scene list: drag to reorder / change group; groups: rename, move ----
    /** saves the scenes whose group or order changed */
    function saveChanged(next: Scene[]) {
        for (const s of next) {
            const old = byId.get(s.id);
            if (old && (old.group !== s.group || old.order !== s.order)) saveScene(s);
        }
    }
    /** puts scene `id` in `group`, before scene `before` (or at the end) */
    function moveScene(id: string, group: string, before: string | null) {
        const s = byId.get(id);
        if (!s || id === before) return;
        const list = (allGroups.find(([g]) => g === group)?.[1] ?? []).filter((x) => x.id !== id);
        const at = before ? list.findIndex((x) => x.id === before) : -1;
        list.splice(at < 0 ? list.length : at, 0, s);
        saveChanged(list.map((x, i) => ({ ...x, group, order: (i + 1) * 10 })));
    }
    /** the groups get their numbers again in the order given */
    function renumber(order: string[], rename: Record<string, string> = {}) {
        const next: Scene[] = [];
        let n = 0;
        for (const g of order) {
            const label = rename[g] ?? groupLabel(g);
            const name = g === "" && !rename[g] ? "" : `${++n} ${label}`;
            for (const s of allGroups.find(([x]) => x === g)?.[1] ?? []) next.push({ ...s, group: name });
        }
        saveChanged(next);
    }
    function moveGroup(g: string, d: number) {
        const order = allGroups.map(([x]) => x).filter((x) => x !== "");
        const i = order.indexOf(g);
        const j = i + d;
        if (i < 0 || j < 0 || j >= order.length) return;
        [order[i], order[j]] = [order[j], order[i]];
        renumber([...order, ...(allGroups.some(([x]) => x === "") ? [""] : [])]);
    }
    function renameGroup(g: string) {
        const label = prompt("Nombre del grupo (categoría)", groupLabel(g))?.trim();
        if (!label || label === groupLabel(g)) return;
        const order = allGroups.map(([x]) => x);
        renumber(order.filter((x) => x !== "").concat(order.includes("") ? [""] : []), { [g]: label.replace(/^\d+\s+/, "") });
    }
    function newGroup() {
        const s = byId.get(selected);
        if (!s) return alert("Elige primero una escena: el grupo nuevo se crea con ella.");
        const label = prompt(`Nombre del grupo nuevo (se mueve «${s.name}» ahí)`)?.trim();
        if (!label) return;
        const n = allGroups.filter(([g]) => g !== "").length + 1;
        saveScene({ ...s, group: `${n} ${label.replace(/^\d+\s+/, "")}`, order: 10 });
    }
    let dragId = $state("");
    let dropAt = $state(""); // "scene:<id>" | "group:<g>" | "cue:<i>" | "cue:end"
    const SCENE_MIME = "application/x-show-scene";
    const CUE_MIME = "application/x-show-cue";
    function sceneDragStart(e: DragEvent, id: string) {
        dragId = id;
        e.dataTransfer?.setData(SCENE_MIME, id);
        e.dataTransfer?.setData("text/plain", id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "copyMove";
    }
    const dragEnd = () => ((dragId = ""), (dropAt = ""), (dragCue = -1));
    function over(e: DragEvent, at: string, mimes: string[]) {
        if (!mimes.some((m) => e.dataTransfer?.types.includes(m))) return;
        e.preventDefault();
        dropAt = at;
    }
    function dropOnScene(e: DragEvent, target: Scene) {
        const id = e.dataTransfer?.getData(SCENE_MIME);
        dropAt = "";
        if (!id) return;
        e.preventDefault();
        moveScene(id, target.group || "", target.id);
    }
    function dropOnGroup(e: DragEvent, g: string) {
        const id = e.dataTransfer?.getData(SCENE_MIME);
        dropAt = "";
        if (!id) return;
        e.preventDefault();
        // on the group's name: first in that group
        moveScene(id, g, allGroups.find(([x]) => x === g)?.[1][0]?.id ?? null);
    }

    // ---- run of show: drag to reorder, scenes dropped in become cues ----
    let dragCue = $state(-1);
    function putRundown(next: Cue[], keep: Cue | undefined) {
        saveRundown(next);
        // the cue on air stays the same cue
        const i = keep ? next.indexOf(keep) : -1;
        if ($show && i !== $show.cue && (keep || $show.cue >= next.length)) set({ cue: i >= 0 ? i : Math.min($show.cue, next.length - 1) });
    }
    function dropOnCue(e: DragEvent, at: number) {
        const r = [...$library.rundown];
        const keep = $show ? r[$show.cue] : undefined;
        const sceneId = e.dataTransfer?.getData(SCENE_MIME);
        const from = Number(e.dataTransfer?.getData(CUE_MIME) || -1);
        dropAt = "";
        if (sceneId) {
            e.preventDefault();
            const time = r[Math.min(at, r.length - 1)]?.time ?? "";
            r.splice(at, 0, { time, scene: sceneId, cue: "" });
            putRundown(r, keep);
        } else if (from >= 0 && from !== at) {
            e.preventDefault();
            const [c] = r.splice(from, 1);
            r.splice(from < at ? at - 1 : at, 0, c);
            putRundown(r, keep);
        }
        dragCue = -1;
    }
    function editCue(i: number) {
        const r = $library.rundown.map((c) => ({ ...c }));
        const c = r[i];
        const time = prompt("Hora", c.time ?? "");
        if (time === null) return;
        const cue = prompt("Señal de entrada", c.cue ?? "");
        if (cue === null) return;
        r[i] = { ...c, time: time.trim(), cue: cue.trim() };
        saveRundown(r);
    }
    function removeCue(i: number) {
        const r = [...$library.rundown];
        const s = byId.get(r[i].scene);
        if (!confirm(`¿Quitar del guion «${r[i].time ?? ""} ${s?.name ?? r[i].scene}»? (la escena no se borra)`)) return;
        const keep = $show ? r[$show.cue] : undefined;
        r.splice(i, 1);
        putRundown(r, keep);
    }

    const take = (id: string, cue?: number) => set(cue === undefined ? { scene: id } : { scene: id, cue });
    function next() {
        const r = $library.rundown;
        if (!$show || !r.length) return;
        const i = Math.min(r.length - 1, $show.cue + 1);
        take(r[i].scene, i);
    }
    function prev() {
        const r = $library.rundown;
        if (!$show || !r.length) return;
        const i = Math.max(0, $show.cue - 1);
        take(r[i].scene, i);
    }
    let cueList: HTMLOListElement | undefined = $state();
    // keep the cue on air in view
    $effect(() => {
        const i = $show?.cue ?? -1;
        cueList?.children[i]?.scrollIntoView({ block: "center", behavior: "smooth" });
    });

    onMount(() => {
        const key = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement;
            if (e.ctrlKey || e.metaKey || e.altKey || el.closest("input, textarea, select, [contenteditable]")) return;
            if (e.key === " ") next();
            else if (e.key.toLowerCase() === "b") set({ black: !$show?.black });
            else if (e.key.toLowerCase() === "s" && onAir?.template === "battle") set({ turn: ($show?.turn ?? 0) + 1 });
            else return;
            e.preventDefault();
        };
        addEventListener("keydown", key);
        // a file dropped outside a drop zone must not open in place of the editor
        const guard = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
        addEventListener("dragover", guard);
        addEventListener("drop", guard);
        return () => (removeEventListener("keydown", key), removeEventListener("dragover", guard), removeEventListener("drop", guard));
    });

    const syncText = $derived.by(() => {
        const s = $sync;
        if (!s) return { tone: "warn", text: "Firebase: …" };
        if (!s.online) return { tone: "danger", text: `Firebase sin conexión${s.pending ? ` · ${s.pending} por subir` : ""}` };
        if (s.pending) return { tone: "warn", text: `Firebase: subiendo ${s.pending}…` };
        return { tone: "ok", text: "Firebase sincronizado" };
    });
    const tpl = (id: string) => $caps?.templates[id]?.label ?? id;
</script>

<div class="live" class:full>
    <header>
        <span class="chip" class:ok={$linked && $screens > 0} class:danger={!$linked || !$screens}>
            {!$linked ? "Sin conexión con el servidor local" : $screens ? `Pantalla conectada${$screens > 1 ? ` (${$screens})` : ""}` : "Ninguna pantalla conectada"}
        </span>
        {#if $oldScreens > 0}
            <button class="chip danger" onclick={() => confirm("¿Recargar la pantalla ahora? Se ve negro un segundo; mejor entre escenas.") && reloadScreens()} title="La pantalla corre una versión vieja de la página (no ve los cambios nuevos, p. ej. lo movido en la vista previa)">
                Pantalla con versión vieja · Recargar
            </button>
        {/if}
        <span class="chip {syncText.tone}" title={$sync?.error || ""}>{syncText.text}</span>
        {#if $library.errors.length}<span class="chip danger" title={$library.errors.join("\n")}>{$library.errors.length} archivo(s) con error</span>{/if}
        {#if $lastError}<button class="chip danger" onclick={() => lastError.set("")} title="Cerrar">{$lastError}</button>{/if}
        <span class="air">
            <b>Al aire:</b>
            {onAir ? `${onAir.code ? `${onAir.code} · ` : ""}${onAir.name}` : ($show?.scene ?? "—")}
        </span>
        {#if onAir?.template === "battle"}
            <button class="btn" onclick={() => set({ turn: ($show?.turn ?? 0) + 1 })}><kbd>S</kbd> VS</button>
        {/if}
        <button class="btn black" class:on={$show?.black} onclick={() => set({ black: !$show?.black })}><kbd>B</kbd> {$show?.black ? "Volver" : "Negro"}</button>
        <button class="btn" class:on={monitors} onclick={() => (monitors = !monitors)} title="Vista previa y programa">Monitores</button>
        {#if !full}<a class="btn" href="/envivo" target="_blank">Pantalla completa ↗</a>{/if}
    </header>

    {#if monitors}<Monitors {selected} />{/if}

    <div class="cols">
        <!-- run of show -->
        <section class="col rundown">
            <div class="colhead">
                <h3>Guion</h3>
                <button class="btn" onclick={prev} title="Anterior">◀</button>
                <button class="btn next" onclick={next} title="Espacio"><kbd>Espacio</kbd> Siguiente ▶</button>
            </div>
            <ol
                bind:this={cueList}
                ondragover={(e) => over(e, "cue:end", [SCENE_MIME, CUE_MIME])}
                ondrop={(e) => dropOnCue(e, $library.rundown.length)}
                class:dropend={dropAt === "cue:end"}
            >
                {#each $library.rundown as c, i (i)}
                    {@const s = byId.get(c.scene)}
                    <li
                        draggable="true"
                        ondragstart={(e) => ((dragCue = i), e.dataTransfer?.setData(CUE_MIME, String(i)), e.dataTransfer && (e.dataTransfer.effectAllowed = "move"))}
                        ondragend={dragEnd}
                        ondragover={(e) => (e.stopPropagation(), over(e, `cue:${i}`, [SCENE_MIME, CUE_MIME]))}
                        ondrop={(e) => (e.stopPropagation(), dropOnCue(e, i))}
                        class:dropbefore={dropAt === `cue:${i}`}
                        class:dragging={dragCue === i}
                    >
                        <button class="cue" class:on={$show?.cue === i} class:missing={!s} onclick={() => take(c.scene, i)} title={c.cue}>
                            <span class="time">{c.time ?? ""}</span>
                            <span class="what"><b>{s?.code ?? ""}</b> {s?.name ?? `¿${c.scene}?`}</span>
                            {#if c.cue}<span class="sig">{c.cue}</span>{/if}
                        </button>
                        <span class="cueops">
                            <button class="mini" onclick={() => editCue(i)} title="Hora y señal">✎</button>
                            <button class="mini danger" onclick={() => removeCue(i)} title="Quitar del guion">✕</button>
                        </span>
                    </li>
                {/each}
            </ol>
        </section>

        <!-- scene files -->
        <section class="col library">
            <div class="colhead">
                <h3>Escenas <span class="muted">{scenes.length}</span></h3>
                <button class="btn" onclick={newGroup} title="Grupo nuevo, con la escena elegida">+ Grupo</button>
                <input class="field search" placeholder="Buscar…" bind:value={filter} />
            </div>
            <div class="scroll">
                {#each groups as [g, list], gi (g)}
                    <div class="group" class:drop={dropAt === `group:${g}`} ondragover={(e) => over(e, `group:${g}`, [SCENE_MIME])} ondrop={(e) => dropOnGroup(e, g)} role="group">
                        <span class="gname" ondblclick={() => g && renameGroup(g)} role="heading" aria-level="4">{g ? groupLabel(g) : "Sin grupo"}</span>
                        {#if g && !filter}
                            <span class="gops">
                                <button class="mini" onclick={() => moveGroup(g, -1)} disabled={gi === 0} title="Subir el grupo">↑</button>
                                <button class="mini" onclick={() => moveGroup(g, 1)} disabled={gi >= groups.filter(([x]) => x !== "").length - 1} title="Bajar el grupo">↓</button>
                                <button class="mini" onclick={() => renameGroup(g)} title="Cambiar el nombre (doble clic también)">✎</button>
                            </span>
                        {/if}
                    </div>
                    {#each list as s (s.id)}
                        <div
                            class="scene"
                            class:sel={s.id === selected}
                            class:air={s.id === $show?.scene}
                            class:dropbefore={dropAt === `scene:${s.id}`}
                            class:dragging={dragId === s.id}
                            draggable="true"
                            ondragstart={(e) => sceneDragStart(e, s.id)}
                            ondragend={dragEnd}
                            ondragover={(e) => over(e, `scene:${s.id}`, [SCENE_MIME])}
                            ondrop={(e) => dropOnScene(e, s)}
                            role="listitem"
                        >
                            <button class="go" onclick={() => take(s.id)} title="Al aire">▶</button>
                            <button class="pick" onclick={() => ((selected = s.id), (right = "scene"))}>
                                <span class="code">{s.code ?? ""}</span>
                                <span class="name">{s.name}</span>
                                <span class="tpl">{tpl(s.template)} · {s.bg}</span>
                            </button>
                        </div>
                    {/each}
                {/each}
            </div>
        </section>

        <!-- edit -->
        <section class="col edit">
            <div class="colhead tabs">
                <button class:on={right === "scene"} onclick={() => (right = "scene")}>Escena</button>
                <button class:on={right === "teams"} onclick={() => (right = "teams")}>Equipos <span class="muted">{$library.teams.length}</span></button>
            </div>
            <div class="scroll">
                {#if right === "teams"}
                    <TeamsEditor />
                {:else}
                    <SceneInspector id={selected} onselect={(id) => (selected = id)} />
                {/if}
            </div>
        </section>
    </div>
</div>

<style>
    .live {
        height: 100%;
        display: flex;
        flex-direction: column;
        min-height: 0;
    }
    header {
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
        padding: 8px 12px;
        border-bottom: 1px solid var(--border);
        font-size: 12px;
    }
    .chip {
        padding: 3px 10px;
        border-radius: 999px;
        background: var(--surface-3);
        font-weight: 600;
        max-width: 40ch;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .chip.ok {
        color: var(--ok);
    }
    .chip.warn {
        color: var(--warn);
    }
    .chip.danger {
        color: var(--danger);
    }
    .air {
        margin-left: auto;
        font-size: 14px;
        padding: 4px 12px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--live) 18%, transparent);
        color: var(--live);
    }
    .black.on {
        background: #000;
        color: var(--danger);
        border-color: var(--danger);
    }
    kbd {
        font-size: 10px;
        padding: 1px 4px;
        border-radius: 4px;
        background: rgb(0 0 0 / 0.3);
        font-family: inherit;
    }
    .cols {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(260px, 1fr) minmax(280px, 1.1fr) minmax(320px, 1.3fr);
    }
    .col {
        display: flex;
        flex-direction: column;
        min-height: 0;
        border-right: 1px solid var(--border);
    }
    .col:last-child {
        border-right: 0;
    }
    .colhead {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 10px;
        border-bottom: 1px solid var(--border);
    }
    h3 {
        margin: 0 auto 0 0;
        font-size: 13px;
        font-weight: 700;
    }
    .muted {
        color: var(--muted);
        font-weight: 400;
    }
    .search {
        width: 14ch;
    }
    .next {
        background: var(--accent);
        color: #000;
        border-color: var(--accent);
        font-weight: 700;
    }
    .scroll,
    ol {
        flex: 1;
        min-height: 0;
        overflow: auto;
    }
    ol {
        list-style: none;
        margin: 0;
        padding: 4px;
    }
    .cue {
        width: 100%;
        display: grid;
        grid-template-columns: 62px 1fr;
        gap: 2px 8px;
        text-align: left;
        padding: 6px 8px;
        border-radius: 6px;
        cursor: pointer;
        font-size: 13px;
    }
    .cue:hover {
        background: var(--surface-2);
    }
    .cue.on {
        background: color-mix(in srgb, var(--live) 22%, transparent);
        outline: 1px solid var(--live);
    }
    .cue.missing .what {
        color: var(--danger);
    }
    .time {
        color: var(--muted);
        font-variant-numeric: tabular-nums;
    }
    .sig {
        grid-column: 2;
        color: var(--faint);
        font-size: 11px;
    }
    .group {
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 10px 6px 4px;
        padding: 2px 4px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--muted);
        border: 1px dashed transparent;
    }
    .group.drop {
        border-color: var(--accent);
        color: var(--accent);
    }
    .gname {
        flex: 1;
        min-width: 0;
        cursor: text;
    }
    .gops {
        display: flex;
        gap: 2px;
        opacity: 0;
    }
    .group:hover .gops {
        opacity: 1;
    }
    .mini {
        font-size: 11px;
        min-width: 22px;
        height: 22px;
        padding: 0 4px;
        border-radius: 5px;
        background: var(--surface-3);
        cursor: pointer;
        color: var(--text);
    }
    .mini:disabled {
        opacity: 0.3;
        cursor: default;
    }
    .mini.danger {
        color: var(--danger);
    }
    .scene[draggable="true"],
    li[draggable="true"] {
        cursor: grab;
    }
    .dragging {
        opacity: 0.4;
    }
    .dropbefore {
        box-shadow: 0 -3px 0 var(--accent);
    }
    ol.dropend {
        box-shadow: inset 0 -3px 0 var(--accent);
    }
    ol li {
        position: relative;
    }
    .cueops {
        position: absolute;
        right: 6px;
        top: 5px;
        display: flex;
        gap: 2px;
        opacity: 0;
    }
    ol li:hover .cueops {
        opacity: 1;
    }
    .scene {
        display: flex;
        align-items: stretch;
        margin: 2px 6px;
        border-radius: 6px;
        border: 1px solid transparent;
    }
    .scene.sel {
        border-color: var(--accent);
        background: var(--surface-2);
    }
    .scene.air .go {
        background: var(--live);
        color: #000;
    }
    .go {
        width: 34px;
        flex: none;
        border-radius: 6px;
        background: var(--surface-3);
        cursor: pointer;
        font-size: 12px;
    }
    .go:hover {
        background: var(--live);
        color: #000;
    }
    .pick {
        flex: 1;
        min-width: 0;
        display: grid;
        grid-template-columns: 58px 1fr;
        gap: 0 6px;
        text-align: left;
        padding: 5px 8px;
        cursor: pointer;
        font-size: 13px;
    }
    .code {
        color: var(--muted);
        font-variant-numeric: tabular-nums;
    }
    .name {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .tpl {
        grid-column: 2;
        font-size: 11px;
        color: var(--faint);
    }
    .tabs button {
        padding: 4px 10px;
        border-radius: 6px;
        font-weight: 600;
        font-size: 13px;
        color: var(--muted);
        cursor: pointer;
    }
    .tabs button.on {
        background: var(--surface-3);
        color: var(--text);
    }
</style>
