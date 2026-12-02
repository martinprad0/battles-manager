<!-- Settings of one scene file: what every scene has (name, code, group,
     template, background, speed, logo), then the fields of its template (as
     the screen declares them). Every change is saved into the file a moment
     later; if the scene is on air, the screen changes with it. -->
<script lang="ts">
    import { caps, deleteScene, isMedia, library, saveScene, show, showGames, uploadMedia, type Scene } from "$lib/show";

    let { id, onselect }: { id: string; onselect: (id: string) => void } = $props();

    const source = $derived($library.scenes.find((s) => s.id === id));
    let draft = $state<Scene | null>(null);
    let dragKey = $state("");
    let pending: ReturnType<typeof setTimeout> | undefined;
    // follow the file (also when it's changed by hand), unless a save of ours is pending
    $effect(() => {
        const s = source;
        if (!pending) draft = s ? structuredClone($state.snapshot(s)) as Scene : null;
    });
    function changed() {
        clearTimeout(pending);
        pending = setTimeout(() => {
            pending = undefined;
            if (draft) saveScene($state.snapshot(draft) as Scene);
        }, 350);
    }
    function setField(key: string, v: unknown) {
        if (!draft) return;
        draft.content = { ...draft.content, [key]: v };
        changed();
    }

    const tpl = $derived(draft ? $caps?.templates[draft.template] : undefined);
    const categories = $derived([...new Set($library.teams.map((t) => t.category))]);
    const slug = (s: string) =>
        s
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 50) || "escena";
    function freeId(base: string) {
        let id = slug(base);
        for (let k = 2; $library.scenes.some((s) => s.id === id); k++) id = `${slug(base)}-${k}`;
        return id;
    }
    function duplicate() {
        if (!draft) return;
        const name = prompt("Nombre de la copia", `${draft.name} (copia)`);
        if (!name) return;
        const copy = { ...structuredClone($state.snapshot(draft) as Scene), id: freeId(name), name };
        saveScene(copy);
        onselect(copy.id);
    }
    function create() {
        const t = Object.keys($caps?.templates ?? {});
        const template = prompt(`Plantilla (${t.join(", ")})`, "title");
        if (!template || !t.includes(template)) return;
        const name = prompt("Nombre de la escena", "Nueva escena");
        if (!name) return;
        const s: Scene = { id: freeId(name), name, group: draft?.group ?? "", template, bg: "aurora", logo: "top", content: {} };
        saveScene(s);
        onselect(s.id);
    }
    function remove() {
        if (!draft || !confirm(`¿Borrar «${draft.name}»? (queda en show/scenes/.trash)`)) return;
        deleteScene(draft.id);
        onselect("");
    }
    const groups = $derived([...new Set($library.scenes.map((s) => s.group).filter(Boolean))].sort((a, b) => a!.localeCompare(b!, "es", { numeric: true })));
    let uploading = $state("");
    /** a file from the computer into show/media, then into the field */
    async function uploadTo(key: string, files: FileList | null | undefined) {
        const f = [...(files ?? [])].find(isMedia);
        if (!f) return;
        uploading = key;
        try {
            setField(key, await uploadMedia(f));
        } catch (e) {
            alert(`No se pudo subir ${f.name}: ${(e as Error).message}`);
        } finally {
            uploading = "";
        }
    }
    const previewUrl = $derived(draft ? `http://127.0.0.1:8101/live?show&scene=${encodeURIComponent(draft.id)}` : "");
    const val = (k: string) => draft?.content[k];
</script>

<div class="insp">
    <div class="actions">
        <button class="btn" onclick={create}>+ Nueva</button>
        {#if draft}
            <button class="btn" onclick={duplicate}>Duplicar</button>
            <a class="btn" href={previewUrl} target="preview">Vista previa ↗</a>
            <button class="btn danger" onclick={remove}>Borrar</button>
        {/if}
    </div>

    {#if !draft}
        <p class="muted">Elige una escena de la lista para editarla.</p>
    {:else}
        {#if draft.id === $show?.scene}<p class="onair">Al aire: los cambios se ven en pantalla.</p>{/if}
        <p class="file">show/scenes/{draft.id}.json</p>
        <div class="grid">
            <label class="wide">Nombre <input class="field" bind:value={draft.name} oninput={changed} /></label>
            <label>Código <input class="field" value={draft.code ?? ""} oninput={(e) => draft && ((draft.code = e.currentTarget.value), changed())} /></label>
            <label>Grupo <input class="field" list="scene-groups" value={draft.group ?? ""} oninput={(e) => draft && ((draft.group = e.currentTarget.value), changed())} /></label>
            <datalist id="scene-groups">{#each groups as g (g)}<option value={g}></option>{/each}</datalist>
            <label>
                Plantilla
                <select class="field" bind:value={draft.template} onchange={changed}>
                    {#each Object.entries($caps?.templates ?? {}) as [k, t] (k)}<option value={k}>{t.label}</option>{/each}
                </select>
            </label>
            <label>
                Fondo
                <select class="field" bind:value={draft.bg} onchange={changed}>
                    {#each $caps?.bgStyles ?? [] as b (b)}<option value={b}>{b}</option>{/each}
                </select>
            </label>
            <label>
                Logo
                <select class="field" value={draft.logo ?? "none"} onchange={(e) => draft && ((draft.logo = e.currentTarget.value), changed())}>
                    {#each $caps?.logos ?? [] as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
                </select>
            </label>
            <label>
                Velocidad del fondo {(draft.speed ?? 1).toFixed(2)}
                <input type="range" min="0" max="3" step="0.05" value={draft.speed ?? 1} oninput={(e) => draft && ((draft.speed = Number(e.currentTarget.value)), changed())} />
            </label>
        </div>

        {#if tpl}
            <p class="hint">{tpl.hint}</p>
            <div class="grid">
                {#each tpl.fields as f (f.key)}
                    <label class:wide={f.type === "textarea" || f.type === "sponsors" || f.type === "text"}>
                        {f.label}
                        {#if f.type === "text"}
                            <input class="field" value={String(val(f.key) ?? "")} oninput={(e) => setField(f.key, e.currentTarget.value)} />
                        {:else if f.type === "textarea"}
                            <textarea class="field" rows="4" value={String(val(f.key) ?? "")} oninput={(e) => setField(f.key, e.currentTarget.value)}></textarea>
                        {:else if f.type === "time"}
                            <input class="field" type="time" value={String(val(f.key) ?? "")} oninput={(e) => setField(f.key, e.currentTarget.value)} />
                        {:else if f.type === "number"}
                            <input class="field" type="number" min="0" value={Number(val(f.key) ?? 0) || ""} oninput={(e) => setField(f.key, Number(e.currentTarget.value) || 0)} />
                        {:else if f.type === "bool"}
                            <input type="checkbox" checked={!!val(f.key)} onchange={(e) => setField(f.key, e.currentTarget.checked)} />
                        {:else if f.type === "select"}
                            <select class="field" value={String(val(f.key) ?? f.options?.[0] ?? "")} onchange={(e) => setField(f.key, e.currentTarget.value)}>
                                {#each f.options ?? [] as o (o)}<option value={o}>{o}</option>{/each}
                            </select>
                        {:else if f.type === "team"}
                            <select class="field big" value={String(val(f.key) ?? "")} onchange={(e) => setField(f.key, e.currentTarget.value)}>
                                <option value="">—</option>
                                {#each $library.teams as t (t.id)}<option value={t.id}>{t.name} · {t.category}</option>{/each}
                            </select>
                        {:else if f.type === "category"}
                            <select class="field" value={String(val(f.key) ?? "all")} onchange={(e) => setField(f.key, e.currentTarget.value)}>
                                <option value="all">Todas</option>
                                {#each categories as c (c)}<option value={c}>{c}</option>{/each}
                            </select>
                        {:else if f.type === "tournament"}
                            <select class="field big" value={String(val(f.key) ?? "")} onchange={(e) => setField(f.key, e.currentTarget.value)}>
                                <option value="">El primero «En vivo»</option>
                                {#each $showGames as g (g.id)}<option value={g.id}>{g.name}{g.status === "live" ? " · en vivo" : g.status === "draft" ? " · borrador" : ""}</option>{/each}
                            </select>
                        {:else if f.type === "media"}
                            <span
                                class="mediarow"
                                class:over={dragKey === f.key}
                                ondragover={(e) => e.dataTransfer?.types.includes("Files") && (e.preventDefault(), (dragKey = f.key))}
                                ondragleave={() => (dragKey = "")}
                                ondrop={(e) => (e.preventDefault(), (dragKey = ""), uploadTo(f.key, e.dataTransfer?.files))}
                                role="group"
                            >
                                <select class="field" value={String(val(f.key) ?? "")} onchange={(e) => setField(f.key, e.currentTarget.value)}>
                                    <option value="">—</option>
                                    {#each $library.media as m (m)}<option value={m}>{m}</option>{/each}
                                </select>
                                <button class="btn up" type="button" onclick={(e) => (e.preventDefault(), (e.currentTarget.nextElementSibling as HTMLInputElement).click())} title="Elegir un archivo del computador (o soltarlo aquí)">
                                    {uploading === f.key ? "Subiendo…" : "Subir…"}
                                </button>
                                <input type="file" accept="image/*,video/*" hidden onchange={(e) => (uploadTo(f.key, e.currentTarget.files), (e.currentTarget.value = ""))} />
                            </span>
                            <span class="small">Archivos en calicapitalfest/show/media · suelta un archivo aquí para subirlo</span>
                        {:else if f.type === "sponsors"}
                            {@const on = Array.isArray(val(f.key)) ? (val(f.key) as string[]) : []}
                            <span class="checks">
                                {#each $caps?.sponsors ?? [] as sp (sp)}
                                    <label class="check">
                                        <input type="checkbox" checked={on.includes(sp)} onchange={(e) => setField(f.key, e.currentTarget.checked ? [...on, sp] : on.filter((x) => x !== sp))} />
                                        {sp}
                                    </label>
                                {/each}
                            </span>
                        {/if}
                    </label>
                {/each}
            </div>
        {:else}
            <p class="muted">Abre la pantalla (OBS) una vez para cargar las plantillas.</p>
        {/if}
    {/if}
</div>

<style>
    .insp {
        padding: 10px 12px;
        display: grid;
        gap: 10px;
        align-content: start;
    }
    .actions {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
    }
    .danger {
        color: var(--danger);
    }
    .muted,
    .hint,
    .file,
    .small {
        color: var(--muted);
        font-size: 12px;
        margin: 0;
    }
    .file {
        font-family: monospace;
        color: var(--faint);
    }
    .onair {
        margin: 0;
        font-size: 12px;
        font-weight: 700;
        color: var(--live);
    }
    .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px 10px;
    }
    label {
        display: grid;
        gap: 4px;
        font-size: 12px;
        color: var(--muted);
        align-content: start;
    }
    .wide {
        grid-column: 1 / -1;
    }
    textarea {
        resize: vertical;
        font-family: inherit;
    }
    .big {
        font-size: 15px;
        font-weight: 600;
    }
    .checks {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
    }
    .mediarow {
        display: flex;
        gap: 4px;
        border-radius: 6px;
        outline: 2px dashed transparent;
    }
    .mediarow.over {
        outline-color: var(--accent);
    }
    .mediarow select {
        flex: 1;
        min-width: 0;
    }
    .up {
        display: inline-flex;
        align-items: center;
        cursor: pointer;
        color: var(--text);
        white-space: nowrap;
    }
    .check {
        display: flex;
        align-items: center;
        gap: 5px;
        color: var(--text);
        font-size: 13px;
    }
</style>
