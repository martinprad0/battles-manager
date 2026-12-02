<!-- /envivo: the "En vivo" controls on their own, full window (show laptop). -->
<script lang="ts">
    import LivePanel from "../components/LivePanel.svelte";
    import { showMode } from "$lib/show";
</script>

<svelte:head><title>En vivo · Battles manager</title></svelte:head>

<div class="page">
    {#if $showMode}
        <LivePanel full />
    {:else}
        <p>Esta vista solo funciona en el portátil del evento (servidor de show).</p>
    {/if}
</div>

<style>
    .page {
        height: 100vh;
        background: var(--bg);
        color: var(--text);
    }
    p {
        padding: 2rem;
        color: var(--muted);
    }
</style>
