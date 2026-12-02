<!-- Top-right of the bracket: size, clear, new battle and move mode (which
     swaps them for Reset and Listo). Also: double-click on
     empty space fits the whole bracket in view. Lives inside <SvelteFlow> to
     reach its viewport. -->
<script lang="ts">
  import { Panel, useSvelteFlow } from "@xyflow/svelte";
  import { onMount } from "svelte";
  import { ExpandOutline, PlusOutline, CheckOutline, RefreshOutline, AdjustmentsHorizontalOutline, ChevronRightOutline } from "flowbite-svelte-icons";
  import { matches, depth, meta, moveMode, setDepth } from "$lib/global";
  import { levels, resetMatches } from "$lib/bracket";
  import { MAX_DEPTH } from "$lib/game";

  let select: HTMLSelectElement | undefined = $state();

  // the options can be folded away to free the view (remembered per browser);
  // on a narrow bracket (a phone) they start folded so they don't cover the battles
  const KEY = "battles-manager:tools-open";
  const NARROW = 640;
  let open = $state(true);
  onMount(() => {
    try {
      const saved = localStorage.getItem(KEY);
      const width = el?.closest(".svelte-flow")?.clientWidth ?? innerWidth;
      open = saved === null ? width >= NARROW : saved !== "0";
    } catch {}
  });
  function toggle() {
    open = !open;
    try {
      localStorage.setItem(KEY, open ? "1" : "0");
    } catch {}
  }
  const have = $derived(Math.max(0, ...levels($matches).values()) + 1);

  function changeSize(e: Event) {
    const d = Number((e.currentTarget as HTMLSelectElement).value);
    if (!setDepth(d) && select) select.value = String($depth);
  }

  function clearAll() {
    if (!confirm("¿Vaciar todo el cuadro? Las batallas se quedan donde están; solo se sacan los competidores y resultados.")) return;
    $matches = $matches.map((m) => ({ ...m, items: [], winner: 0 }));
    $meta.current = null;
  }

  function reset() {
    const extra = $matches.filter((m) => !/^\d+$/.test(m.id)).length;
    const msg =
      "¿Volver al cuadro binario? Cada batalla vuelve a su lugar original con sus competidores" +
      (extra ? ` y se eliminan las ${extra} batallas agregadas.` : ".");
    if (!confirm(msg)) return;
    $matches = resetMatches($matches, $depth);
  }

  const { fitView, screenToFlowPosition } = useSvelteFlow();
  let el: HTMLDivElement | undefined = $state();

  $effect(() => {
    const flow = el?.closest(".svelte-flow");
    if (!flow) return;
    const dbl = (e: MouseEvent) => {
      const t = e.target as Element;
      if (t.closest(".svelte-flow__node, .svelte-flow__panel, .svelte-flow__controls")) return;
      fitView({ duration: 250, padding: 0.1 });
    };
    flow.addEventListener("dblclick", dbl as EventListener);
    return () => flow.removeEventListener("dblclick", dbl as EventListener);
  });

  /** A battle connected to nothing, in the middle of the view; move mode turns on to place it. */
  function newBattle() {
    const flow = el?.closest(".svelte-flow")?.getBoundingClientRect();
    const c = flow ? screenToFlowPosition({ x: flow.left + flow.width / 2, y: flow.top + flow.height / 2 }) : { x: 0, y: 0 };
    const id = `x${Date.now().toString(36)}`;
    $matches = [...$matches, { id, items: [], winner: 0, next: null, pos: { x: Math.round(c.x - 105), y: Math.round(c.y - 48) } }];
    $moveMode = true;
  }
</script>

<!-- max-width: the stats on the left get the rest; buttons that don't fit wrap to a new line -->
<Panel position="top-right" style="max-width: calc(55% - 20px)">
  <div class="tools" class:folded={!open && !$moveMode} bind:this={el}>
    {#if !$moveMode}
      <button class="btn btn--icon" onclick={toggle} title={open ? "Ocultar opciones" : "Mostrar opciones del cuadro"} aria-expanded={open}>
        {#if open}<ChevronRightOutline class="h-4 w-4" />{:else}<AdjustmentsHorizontalOutline class="h-4 w-4" />{/if}
      </button>
    {/if}
    {#if !open && !$moveMode}
      <!-- folded: only the toggle -->
    {:else if $moveMode}
      <span class="tip">Arrastra una batalla junto a una ronda para conectarla, lejos para desconectarla</span>
      <button class="btn btn--danger" onclick={reset} title="Todas las batallas vuelven al cuadro binario">
        <RefreshOutline class="h-4 w-4" /> Reset
      </button>
      <button class="btn btn--primary" onclick={() => ($moveMode = false)}><CheckOutline class="h-4 w-4" /> Listo</button>
    {:else}
      <label class="rounds" title="Cuántas rondas se ven. Las que ya existen solo se muestran u ocultan.">
        <span class="label">Tamaño</span>
        <select class="field" bind:this={select} value={$depth} onchange={changeSize}>
          {#each Array.from({ length: MAX_DEPTH }, (_, i) => i + 1) as r (r)}
            <option value={r}>Top {2 ** r}{r > have ? " · nuevo" : ""}</option>
          {/each}
        </select>
      </label>
      <button class="btn btn--danger" onclick={clearAll} title="Saca a todos los competidores del cuadro">Vaciar</button>
      <button class="btn" onclick={newBattle} title="Una batalla suelta: muévela junto a una ronda para conectarla">
        <PlusOutline class="h-4 w-4" /> Nueva batalla
      </button>
      <button class="btn" onclick={() => ($moveMode = true)} title="Mover, conectar y desconectar batallas">
        <ExpandOutline class="h-4 w-4" /> Mover
      </button>
    {/if}
  </div>
</Panel>

<style>
  .tools {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    padding: 6px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface-2) 92%, transparent);
    border: 1px solid var(--border);
  }
  .rounds {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .tip {
    max-width: 260px;
    font-size: 11px;
    line-height: 1.3;
    color: var(--muted);
  }
</style>
