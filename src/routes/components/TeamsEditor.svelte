<!-- League of Giants teams (calicapitalfest/show/teams.json): name, school,
     city, category, in stage order. Saved a moment after each change; every
     scene that shows a team (by id) follows at once. -->
<script lang="ts">
    import { library, saveTeams, type Team } from "$lib/show";

    let draft = $state<Team[]>([]);
    let pending: ReturnType<typeof setTimeout> | undefined;
    $effect(() => {
        const t = $library.teams;
        if (!pending) draft = structuredClone(t);
    });
    function changed() {
        clearTimeout(pending);
        pending = setTimeout(() => {
            pending = undefined;
            saveTeams($state.snapshot(draft) as Team[]);
        }, 400);
    }
    const categories = $derived([...new Set(draft.map((t) => t.category).filter(Boolean))]);
    function move(i: number, d: number) {
        const j = i + d;
        if (j < 0 || j >= draft.length) return;
        [draft[i], draft[j]] = [draft[j], draft[i]];
        changed();
    }
    const slug = (s: string) =>
        s
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "equipo";
    function add() {
        const name = prompt("Nombre del equipo");
        if (!name) return;
        let id = slug(name);
        for (let k = 2; draft.some((t) => t.id === id); k++) id = `${slug(name)}-${k}`;
        draft.push({ id, name, school: "Independiente", city: "Cali", category: categories[0] ?? "" });
        changed();
    }
    function remove(i: number) {
        if (!confirm(`¿Quitar «${draft[i].name}»? Las escenas que lo muestran quedan sin equipo.`)) return;
        draft.splice(i, 1);
        changed();
    }
</script>

<div class="teams">
    <p class="muted">El orden es el de salida. El nombre cambia en todas las escenas que muestran el equipo.</p>
    <datalist id="team-cats">{#each categories as c (c)}<option value={c}></option>{/each}</datalist>
    {#each draft as t, i (t.id)}
        <div class="row">
            <span class="n">{String(i + 1).padStart(2, "0")}</span>
            <input class="field name" bind:value={t.name} oninput={changed} placeholder="Nombre" />
            <input class="field" bind:value={t.school} oninput={changed} placeholder="Escuela" />
            <input class="field city" bind:value={t.city} oninput={changed} placeholder="Ciudad" />
            <input class="field cat" bind:value={t.category} oninput={changed} list="team-cats" placeholder="Categoría" />
            <button class="btn" onclick={() => move(i, -1)} title="Subir">↑</button>
            <button class="btn" onclick={() => move(i, 1)} title="Bajar">↓</button>
            <button class="btn danger" onclick={() => remove(i)} title="Quitar">✕</button>
        </div>
    {/each}
    <button class="btn" onclick={add}>+ Equipo</button>
</div>

<style>
    .teams {
        padding: 10px 12px;
        display: grid;
        gap: 6px;
        align-content: start;
    }
    .muted {
        color: var(--muted);
        font-size: 12px;
        margin: 0 0 4px;
    }
    .row {
        display: grid;
        grid-template-columns: 22px 1.4fr 1.1fr 0.7fr 0.9fr auto auto auto;
        gap: 4px;
        align-items: center;
    }
    .n {
        color: var(--muted);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
    }
    .name {
        font-weight: 700;
    }
    .field {
        min-width: 0;
    }
    .danger {
        color: var(--danger);
    }
</style>
