<!-- Announcements (Firestore global/messages), newest first. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { messages, pushMessage, loadMessages } from "$lib/global";
  let title = $state("");
  let subtitle = $state("");
  let error = $state("");
  let busy = $state(false);

  onMount(() => {
    loadMessages().catch((e) => (error = e.message));
  });

  async function addMessage(e: SubmitEvent) {
    e.preventDefault();
    if (!title.trim() || !subtitle.trim()) return;
    error = "";
    busy = true;
    try {
      await pushMessage(title.trim(), subtitle.trim());
      title = "";
      subtitle = "";
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
  const when = (d: string) => new Date(d).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
</script>

<div class="box">
  <form class="new" onsubmit={addMessage}>
    <input class="field" bind:value={title} placeholder="Título (p. ej. Semifinales)" />
    <input class="field grow" bind:value={subtitle} placeholder="Detalle (p. ej. Soul Train, en 10 minutos)" />
    <button class="btn btn--primary" disabled={busy || !title.trim() || !subtitle.trim()}>Publicar</button>
  </form>
  {#if error}<p class="error">{error}</p>{/if}
  <ul>
    {#each $messages as m (m.id)}
      <li>
        <strong>{m.title}</strong>
        <span class="sub">{m.subtitle}</span>
        <time>{when(m.date)}</time>
      </li>
    {:else}
      <li class="empty">Sin mensajes.</li>
    {/each}
  </ul>
</div>

<style>
  .box {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .new {
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    flex-wrap: wrap;
  }
  .new .field {
    width: 220px;
  }
  .new .grow {
    flex: 1;
    min-width: 200px;
  }
  .error {
    margin: 0 12px 8px;
    color: var(--danger);
    font-size: 13px;
  }
  ul {
    flex: 1;
    overflow: auto;
    margin: 0;
    padding: 0 12px 12px;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 220px 1fr auto;
    gap: 12px;
    padding: 9px 10px;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
  }
  .sub {
    color: var(--muted);
  }
  time {
    color: var(--faint);
    font-size: 12px;
  }
  .empty {
    display: block;
    color: var(--muted);
    text-align: center;
    border: 0;
  }
</style>
