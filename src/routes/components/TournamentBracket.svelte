<!-- The bracket canvas. Battles are laid out from the tree (src/lib/bracket.ts);
     in move mode they can be dragged: drop one next to a round to connect it
     there, far from everything to disconnect it. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteFlow, Controls, Panel, type Node, type Edge } from "@xyflow/svelte";
  import MatchNode from "./MatchNode.svelte";
  import FlowTools from "./FlowTools.svelte";
  import "@xyflow/svelte/dist/style.css";
  import { matches, depth, moveMode, snapHint } from "$lib/global";
  import { layout, snapTarget, applySnap, levels, firstRound } from "$lib/bracket";

  const nodeTypes = { matchNode: MatchNode };

  const lay = $derived(layout($matches, $depth));
  // nodes are only rebuilt when the drawing changes (not when players move
  // between battles), and after every battle drag so a drop always lands
  // where the tree says
  let relayout = $state(0);
  const key = $derived(JSON.stringify([...lay.placed.values()]) + JSON.stringify(lay.edges) + $moveMode + relayout);

  let nodes = $state.raw<Node[]>([]);
  let edges = $state.raw<Edge[]>([]);
  $effect(() => {
    key;
    untrack(() => {
      nodes = [...lay.placed.values()].map((p) => ({
        id: p.id,
        type: "matchNode",
        position: { x: p.x, y: p.y },
        draggable: $moveMode && p.id !== "0",
        data: { id: p.id, level: p.level, floating: p.floating },
      }));
      edges = lay.edges.map((e) => ({ ...e, type: "step" }));
    });
  });

  function ondrag({ targetNode }: { targetNode: Node | null }) {
    if (!targetNode) return;
    snapHint.set({ id: targetNode.id, snap: snapTarget($matches, lay.placed, targetNode.id, targetNode.position) });
  }
  function ondragstop({ targetNode }: { targetNode: Node | null }) {
    snapHint.set(null);
    if (!targetNode) return;
    const id = targetNode.id;
    const at = targetNode.position;
    const snap = snapTarget($matches, lay.placed, id, at);
    const next = applySnap($matches, lay.placed, id, snap, at);
    // connected deeper than the rounds shown: show that round too
    const level = levels(next).get(id);
    if (level !== undefined && level >= $depth) $depth = level + 1;
    $matches = next;
    relayout++;
  }

  const shown = $derived([...lay.placed.values()]);
  const firstIds = $derived(new Set(firstRound($matches, $depth)));
  const placedCount = $derived($matches.reduce((n, m) => n + (firstIds.has(m.id) ? m.items.length : 0), 0));
  const decided = $derived(shown.filter((p) => $matches.find((m) => m.id === p.id)?.winner).length);
  const extra = $derived(shown.filter((p) => p.floating).length);
</script>

<div class="wrap" class:moving={$moveMode}>
  <SvelteFlow
    bind:nodes
    bind:edges
    {nodeTypes}
    colorMode="dark"
    proOptions={{ hideAttribution: true }}
    fitView
    minZoom={0.2}
    maxZoom={2}
    panOnScroll
    zoomOnDoubleClick={false}
    onnodedrag={ondrag}
    onnodedragstop={ondragstop}
  >
    <Controls showLock={false} position="bottom-left" />
    <Panel position="top-left" style="max-width: 45%">
      <div class="stats">
        <span class="label">Cuadro</span>
        <strong>Top {2 ** $depth}</strong>
        <span class="sep"></span>
        <span>{placedCount}/{firstIds.size * 2} en primera ronda</span>
        <span class="sep"></span>
        <span>{decided}/{shown.length} batallas</span>
        {#if extra}
          <span class="sep"></span>
          <span class="extra">{extra} sin conectar</span>
        {/if}
      </div>
    </Panel>
    <FlowTools />
  </SvelteFlow>
</div>

<style>
  .wrap {
    width: 100%;
    height: 100%;
    background: radial-gradient(var(--border) 1px, transparent 1px) 0 0 / 22px 22px;
  }
  .wrap :global(.svelte-flow) {
    background: transparent !important;
  }
  .wrap :global(.svelte-flow__node) {
    cursor: default;
  }
  .moving :global(.svelte-flow__node.draggable) {
    cursor: grab;
  }
  .wrap :global(.svelte-flow__edge-path) {
    stroke: var(--border-strong);
    stroke-width: 1.5;
  }
  .wrap :global(.svelte-flow__controls) {
    box-shadow: none;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    overflow: hidden;
  }
  .wrap :global(.svelte-flow__controls-button) {
    background: var(--surface-2);
    border-color: var(--border);
    color: var(--muted);
    fill: var(--muted);
  }
  .wrap :global(.svelte-flow__controls-button:hover) {
    background: var(--surface-3);
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface-2) 92%, transparent);
    border: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
  }
  .stats strong {
    color: var(--text);
  }
  .extra {
    color: var(--warn);
  }
  .sep {
    width: 1px;
    height: 14px;
    background: var(--border-strong);
  }
</style>
