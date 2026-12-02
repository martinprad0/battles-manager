<!-- Two small screens, like OBS Studio Mode:
       Vista previa  the scene picked in the list (or, with none picked, the
                     next cue of the run of show). "Al aire ▶" takes it.
                     It can be edited right there, like an Instagram story:
                     drag a part to move it, wheel to resize (Shift: rotate),
                     double click a text to write in it; "+ Texto" / "+ Imagen"
                     add free layers ("+ Imagen" also from a file of the
                     computer). A picture file dropped on the preview is
                     uploaded to show/media and put where it was dropped
                     (on a picture: replaces it). Every change is saved into the scene file
                     (if the scene is on air, the screen follows).
       Programa      what the screen in OBS is showing, black included.
     Both are the real screen page drawn at 1920×1080 and scaled down (like
     OBS does), so they look exactly like the output, also the parts laid out
     in pixels (the brackets). The preview frame is loaded once and re-pinned
     by postMessage; it does the editing itself (StoryEdit in calicapitalfest)
     and sends the whole scene back here to be saved. -->
<script lang="ts">
    import { onMount, untrack } from "svelte";
    import { isMedia, library, saveScene, set, show, uploadMedia, type Scene } from "$lib/show";

    let { selected }: { selected: string } = $props();

    const byId = $derived(new Map($library.scenes.map((s) => [s.id, s])));
    const nextCue = $derived.by(() => {
        const r = $library.rundown;
        if (!r.length) return -1;
        return Math.min(r.length - 1, ($show?.cue ?? -1) + 1);
    });
    /** the preview follows the selection, else the next cue */
    const pv = $derived(selected || $library.rundown[nextCue]?.scene || $show?.scene || "");
    const pvScene = $derived(byId.get(pv));
    const onAir = $derived($show ? byId.get($show.scene) : undefined);
    const label = (s?: { code?: string; name: string }) => (s ? `${s.code ? `${s.code} · ` : ""}${s.name}` : "—");

    const base = `http://${location.hostname}:8101/live?show`;
    // first scene only for the iframe's first load; afterwards it's re-pinned
    const firstPv = untrack(() => pv);
    let pvFrame: HTMLIFrameElement | undefined = $state();
    let pvReady = $state(false);
    const cmd = (m: Record<string, unknown>) => {
        // keys (typing, arrows, Supr) go to the preview after using its toolbar
        if (m.t === "cmd") pvFrame?.focus();
        pvFrame?.contentWindow?.postMessage(m, "*");
    };
    $effect(() => {
        const id = pv;
        if (pvReady && id) cmd({ t: "pin", scene: id });
    });

    // big preview for editing (remembered)
    // the frames are 1920×1080 pages scaled to the box
    let pvW = $state(640);
    let pgW = $state(640);
    let big = $state(localStorage.getItem("envivo.bigPreview") === "1");
    $effect(() => localStorage.setItem("envivo.bigPreview", big ? "1" : "0"));

    type Layer = NonNullable<Scene["layers"]>[number];
    /** what's selected in the preview */
    let sel = $state<{ key: string; layer: Layer | null } | null>(null);
    const NAMES: Record<string, string> = {
        kicker: "Antetítulo",
        title: "Título",
        subtitle: "Subtítulo",
        photo: "Foto",
        image: "Imagen",
        lines: "Lista",
        count: "Cuenta regresiva",
        strip: "Patrocinadores",
        name: "Nombre",
        sub: "Escuela · ciudad",
        list: "Lista",
        category: "Categoría",
        place: "Puesto",
        prize: "Premio",
        logos: "Logos",
        domains: "Criterios",
        note: "Nota"
    };
    const selName = $derived(!sel?.key ? "" : sel.layer ? (sel.layer.kind === "text" ? `Texto «${(sel.layer.text ?? "").slice(0, 24)}»` : `Imagen ${sel.layer.src ?? ""}`) : (NAMES[sel.key] ?? (sel.key.startsWith("logo-") ? `Logo ${sel.key.slice(5).replace(/-/g, " ")}` : sel.key)));
    const editable = $derived(!!sel?.key && (sel.layer?.kind === "text" || ["kicker", "title", "subtitle", "lines", "prize", "category", "name", "sub", "domains", "note"].includes(sel.key)));
    const images = $derived($library.media.filter((m) => /\.(png|webp|jpe?g|gif|svg|avif)$/i.test(m)));
    const people = $derived(images.filter((m) => m.startsWith("persona_")));
    const others = $derived(images.filter((m) => !m.startsWith("persona_")));
    const pretty = (m: string) => m.replace(/^persona_/, "").replace(/\.\w+$/, "").replace(/[-_]/g, " ");
    const hasPlace = $derived(Object.keys(pvScene?.place ?? {}).some((k) => !k.startsWith("layer-")));

    let fileIn: HTMLInputElement | undefined = $state();
    let upMsg = $state("");
    /** files from the computer -> show/media -> into the preview */
    async function addFiles(files: File[], at?: { key?: string; x?: number; y?: number }) {
        const list = files.filter(isMedia);
        if (!list.length) return void (upMsg = files.length ? "Solo imágenes o videos" : "");
        for (const [i, f] of list.entries()) {
            upMsg = `Subiendo ${f.name}…`;
            try {
                const src = await uploadMedia(f);
                // several files dropped at once: a little apart
                cmd({ t: "cmd", op: "dropped", src, key: i ? "" : at?.key, x: (at?.x ?? 0) + i * 3, y: (at?.y ?? 0) + i * 3 });
                upMsg = "";
            } catch (e) {
                upMsg = `No se pudo subir ${f.name}: ${(e as Error).message}`;
            }
        }
    }

    function take() {
        if (!pv) return;
        // taking the next cue's scene moves the run of show along with it
        if (!selected && nextCue >= 0 && $library.rundown[nextCue]?.scene === pv) set({ scene: pv, cue: nextCue });
        else set({ scene: pv });
    }

    onMount(() => {
        const onMsg = (e: MessageEvent) => {
            if (!pvFrame || e.source !== pvFrame.contentWindow) return;
            const m = e.data;
            if (m?.t === "ready") ((pvReady = true), cmd({ t: "pin", scene: pv }));
            else if (m?.t === "save" && m.scene?.id && m.scene.id === pv && typeof m.scene.template === "string") saveScene(m.scene as Scene);
            else if (m?.t === "selected") sel = m.key ? { key: m.key, layer: m.layer } : null;
            else if (m?.t === "drop" && Array.isArray(m.files)) addFiles(m.files.filter((f: unknown) => f instanceof File), m);
            else if (m?.t === "key" && typeof m.key === "string")
                // the editor's own keys (Space, B, S) also work with the preview focused
                document.body.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, shiftKey: !!m.shift, bubbles: true, cancelable: true }));
        };
        addEventListener("message", onMsg);
        return () => removeEventListener("message", onMsg);
    });
</script>

<div class="mon" class:big>
    <figure class="pv">
        <figcaption>
            <b>Vista previa</b>
            <span class="what">{label(pvScene)}{!selected && pvScene ? " (siguiente)" : ""}</span>
            <button class="btn" onclick={() => (big = !big)} title="Tamaño de la vista previa">{big ? "Achicar" : "Agrandar"}</button>
            <button class="btn take" onclick={take} disabled={!pv || pv === $show?.scene} title="Poner esta escena al aire">Al aire ▶</button>
        </figcaption>
        <div class="frame" bind:clientWidth={pvW} style:--k={pvW / 1920}>
            <iframe
                bind:this={pvFrame}
                title="Vista previa"
                src="{base}&monitor&edit&scene={encodeURIComponent(firstPv)}"
                onload={() => ((pvReady = true), cmd({ t: "pin", scene: pv }))}
            ></iframe>
        </div>
        <div class="tools">
            <button class="btn" onclick={() => cmd({ t: "cmd", op: "addText" })} title="Texto libre (doble clic para escribir)">+ Texto</button>
            <select
                class="field"
                value=""
                onchange={(e) => {
                    const src = e.currentTarget.value;
                    e.currentTarget.value = "";
                    if (src === "__file") fileIn?.click();
                    else if (src) cmd({ t: "cmd", op: "addImage", src });
                }}
            >
                <option value="">+ Imagen…</option>
                <option value="__file">Desde el computador…</option>
                {#if people.length}<optgroup label="Personas">{#each people as m (m)}<option value={m}>{pretty(m)}</option>{/each}</optgroup>{/if}
                {#if others.length}<optgroup label="Media">{#each others as m (m)}<option value={m}>{m}</option>{/each}</optgroup>{/if}
            </select>
            <input type="file" accept="image/*,video/*" multiple hidden bind:this={fileIn} onchange={(e) => (addFiles([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ""))} />
            {#if upMsg}<span class="up">{upMsg}</span>{/if}
            {#if sel?.key}
                <span class="sel">{selName}</span>
                {#if editable}<button class="btn" onclick={() => cmd({ t: "cmd", op: "edit" })} title="Doble clic en el texto también">Escribir</button>{/if}
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "scale", f: 1 / 1.1 })} title="Más pequeño (rueda)">−</button>
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "scale", f: 1.1 })} title="Más grande (rueda)">+</button>
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "rotate", d: -3 })} title="Girar (Shift + rueda)">⟲</button>
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "rotate", d: 3 })} title="Girar (Shift + rueda)">⟳</button>
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "center" })} title="Al centro (horizontal)">Centrar</button>
                <button class="btn" onclick={() => cmd({ t: "cmd", op: "reset" })} title="Donde la pone la plantilla">Restablecer</button>
                {#if sel.layer?.kind === "text"}
                    <input type="color" value={sel.layer.color || "#ffffe9"} oninput={(e) => cmd({ t: "cmd", op: "layer", set: { color: e.currentTarget.value } })} title="Color" />
                    <button class="btn" onclick={() => cmd({ t: "cmd", op: "layer", set: { font: sel?.layer?.font === "body" ? "display" : "body" } })} title="Letra de título o de texto">
                        {sel.layer.font === "body" ? "Letra: texto" : "Letra: título"}
                    </button>
                {/if}
                {#if sel.layer}<button class="btn danger" onclick={() => cmd({ t: "cmd", op: "remove" })} title="Supr">Quitar</button>{/if}
            {:else}
                <span class="hint">Suelta una imagen del computador para ponerla · arrastra para mover · rueda: tamaño · Shift+rueda: girar · doble clic: escribir (Enter guarda) · flechas: mover fino · Supr: quitar</span>
                {#if hasPlace}<button class="btn" onclick={() => cmd({ t: "cmd", op: "resetAll" })} title="Todo donde lo pone la plantilla">Restablecer todo</button>{/if}
            {/if}
        </div>
    </figure>
    <figure class="pgm">
        <figcaption>
            <b>Programa</b>
            <span class="what">{label(onAir)}{$show?.black ? " · NEGRO" : ""}</span>
        </figcaption>
        <div class="frame" bind:clientWidth={pgW} style:--k={pgW / 1920}>
            <iframe title="Programa" src="{base}&monitor"></iframe>
        </div>
    </figure>
</div>

<style>
    .mon {
        display: flex;
        gap: 12px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--border);
        justify-content: center;
        align-items: flex-start;
        flex-wrap: wrap;
    }
    figure {
        margin: 0;
        width: min(640px, calc(50% - 6px));
        min-width: 320px;
        display: grid;
        gap: 4px;
    }
    .big .pv {
        width: min(1024px, calc(62% - 6px));
    }
    .big .pgm {
        width: min(480px, calc(38% - 6px));
    }
    figcaption {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        min-height: 26px;
    }
    .what {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--muted);
    }
    .frame {
        aspect-ratio: 16 / 9;
        background: #000;
        border-radius: 4px;
        overflow: hidden;
        outline: 2px solid var(--border);
    }
    .pv .frame {
        outline-color: var(--accent);
    }
    .pgm .frame {
        outline-color: var(--danger);
    }
    .pgm b {
        color: var(--danger);
    }
    .frame {
        position: relative;
    }
    iframe {
        position: absolute;
        left: 0;
        top: 0;
        width: 1920px;
        height: 1080px;
        border: 0;
        display: block;
        transform: scale(var(--k));
        transform-origin: 0 0;
    }
    .pgm iframe {
        pointer-events: none;
    }
    .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        min-height: 30px;
    }
    .tools select {
        width: 13ch;
    }
    .tools input[type="color"] {
        width: 30px;
        height: 26px;
        padding: 0;
        border: 0;
        background: none;
    }
    .sel {
        font-weight: 700;
        color: #00e5ff;
        margin: 0 4px;
        max-width: 22ch;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .up {
        color: var(--warn);
    }
    .hint {
        color: var(--faint);
        margin-left: 4px;
    }
    .danger {
        color: var(--danger);
    }
    .take {
        background: var(--live);
        color: #000;
        border-color: var(--live);
        font-weight: 700;
    }
    .take:disabled {
        opacity: 0.4;
    }
</style>
