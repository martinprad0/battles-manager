<!-- Settings of one battle (cog next to the microphone): its name, and delete. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { CloseOutline, TrashBinOutline } from "flowbite-svelte-icons";
  import { matches, depth, meta, settingsFor } from "$lib/global";
  import { layout, deleteMatch, roundLabel, childrenOf } from "$lib/bracket";

  let { id }: { id: string } = $props();
  const close = () => settingsFor.set(null);

  const match = $derived($matches.find((m) => m.id === id));
  const placed = $derived(layout($matches, $depth).placed);
  const auto = $derived(match ? roundLabel({ label: undefined }, placed.get(id)) : "");
  const feeders = $derived(childrenOf($matches).get(id)?.length ?? 0);

  function setLabel(v: string) {
    $matches = $matches.map((m) => (m.id === id ? { ...m, label: v.trim() ? v.slice(0, 40) : undefined } : m));
  }

  function remove() {
    const what = feeders
      ? `¿Eliminar esta batalla? Las ${feeders} batallas que llegan a ella pasan a la siguiente.`
      : "¿Eliminar esta batalla?";
    if (!confirm(what)) return;
    $matches = deleteMatch($matches, placed, id);
    if ($meta.current === id) $meta.current = null;
    close();
  }

  onMount(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  });
</script>

{#if match}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
    <div class="panel" role="dialog" aria-modal="true" aria-label="Ajustes de la batalla" tabindex="-1">
      <div class="head">
        <div>
          <h2>{match.label || auto}</h2>
          <p class="sub">{match.items.length === 1 ? "1 competidor" : `${match.items.length} competidores`}{match.next === null && id !== "0" ? " · sin conectar" : ""}</p>
        </div>
        <button class="btn btn--icon" title="Cerrar" onclick={close}><CloseOutline class="h-4 w-4" /></button>
      </div>

      <label class="f">
        <span class="label">Nombre</span>
        <input class="field" value={match.label ?? ""} placeholder={auto} oninput={(e) => setLabel(e.currentTarget.value)} />
      </label>

      <div class="danger">
        <div>
          <strong>Eliminar batalla</strong>
          <p class="sub">
            {id === "0" ? "La final no se puede eliminar." : feeders ? "Las batallas que llegan a esta pasan a la siguiente." : "Sus competidores siguen en la lista."}
          </p>
        </div>
        <button class="btn btn--danger" disabled={id === "0"} onclick={remove}><TrashBinOutline class="h-4 w-4" /> Eliminar</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgb(0 0 0 / 0.6);
    display: grid;
    place-items: start center;
    padding: 14vh 16px 16px;
  }
  .panel {
    width: min(420px, 100%);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 14px;
    box-shadow: 0 30px 80px rgb(0 0 0 / 0.5);
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }
  .sub {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 12px;
  }
  .f {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .danger {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--border));
  }
  .danger strong {
    font-size: 13px;
  }
</style>
