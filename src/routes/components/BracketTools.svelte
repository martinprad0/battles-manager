<!-- Seeding of the bracket (next to the Competidores / Mensajes tabs). -->
<script lang="ts">
  import * as utils from "$lib/tournamentUtils.js";
  import { Item } from "$lib/types/Item";
  import { players, matches, depth } from "$lib/global";
  import { firstRound } from "$lib/bracket";

  const first = () => firstRound($matches, $depth);
  const hasResults = () => {
    const f = new Set(first());
    return $matches.some((m) => m.winner || (!f.has(m.id) && m.items.length));
  };

  /** Fills the shown first round with `ids` in bracket order and empties every other battle. */
  function fillFirstRound(ids: number[]) {
    const order = first();
    $matches = $matches.map((m) => {
      const j = order.indexOf(m.id);
      if (j < 0) return { ...m, items: [], winner: 0 };
      return {
        ...m,
        winner: 0,
        items: [ids[2 * j], ids[2 * j + 1]].filter((p) => p !== undefined).map((p) => new Item(crypto.randomUUID(), p)),
      };
    });
  }

  function spots() {
    const n = first().length * 2;
    if (n > $players.length) {
      alert(`Faltan competidores: la primera ronda tiene ${n} puestos, hay ${$players.length}.`);
      return 0;
    }
    if (hasResults() && !confirm("Esto rehace el cuadro y borra los resultados. ¿Seguir?")) return 0;
    return n;
  }
  const byScore = (n: number) =>
    $players
      .slice()
      .sort((a, b) => Number(b.info.score ?? 0) - Number(a.info.score ?? 0))
      .slice(0, n)
      .map((p) => p.id);

  // Seeded by score: 1 v 16, 8 v 9… (snake), so the best meet as late as possible
  function seedPlayers() {
    const n = spots();
    if (!n) return;
    const top = byScore(n);
    const order: number[] = n === 2 ** $depth ? utils.seedingGenerator($depth + 1) : top.map((_, i) => i);
    fillFirstRound(order.map((i) => top[i]));
  }

  // Random draw among the top `n` by score (reglamento: por sorteo)
  function drawPlayers() {
    const n = spots();
    if (!n) return;
    const pool = byScore(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    fillFirstRound(pool);
  }

</script>

<div class="tools">
  <button class="btn" onclick={seedPlayers} title="Por puntaje: 1 contra el último, etc.">Organizar</button>
  <button class="btn" onclick={drawPlayers} title="Al azar entre los mejores por puntaje">Sortear</button>
</div>

<style>
  .tools {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
</style>
