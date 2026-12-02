<!-- Lower half of the manager: competitors (drag them into the bracket) or
     messages; on the show laptop the second tab controls the screen instead. -->
<script lang="ts">
    import { UsersGroupOutline, MessagesOutline, DesktopPcOutline } from "flowbite-svelte-icons";
    import LivePanel from "./LivePanel.svelte";
    import { showMode, screens } from "$lib/show";
    import PlayerPool from "./PlayerPool.svelte";
    import MessageBox from "./MessageBox.svelte";
    import BracketTools from "./BracketTools.svelte";
    import { players, messages } from "$lib/global";

    let tab = $state<"players" | "messages">("players");
</script>

<div class="panel">
    <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "players"} class:on={tab === "players"} onclick={() => (tab = "players")}>
            <UsersGroupOutline class="h-4 w-4" /> Competidores <span class="count">{$players.length}</span>
        </button>
        {#if $showMode}
            <button role="tab" aria-selected={tab === "messages"} class:on={tab === "messages"} onclick={() => (tab = "messages")}>
                <DesktopPcOutline class="h-4 w-4" /> En vivo <span class="count" class:live={$screens > 0}>{$screens}</span>
            </button>
        {:else}
            <button role="tab" aria-selected={tab === "messages"} class:on={tab === "messages"} onclick={() => (tab = "messages")}>
                <MessagesOutline class="h-4 w-4" /> Mensajes <span class="count">{$messages.length}</span>
            </button>
        {/if}
        <div class="spacer"></div>
        {#if tab === "players"}<BracketTools />{/if}
    </div>
    <div class="body">
        {#if tab === "players"}
            <PlayerPool />
        {:else if $showMode}
            <LivePanel />
        {:else}
            <MessageBox />
        {/if}
    </div>
</div>

<style>
    .panel {
        display: flex;
        flex-direction: column;
        height: 100%;
    }
    .tabs {
        display: flex;
        gap: 2px;
        padding: 0 10px;
        border-bottom: 1px solid var(--border);
        flex: none;
        align-items: center;
        flex-wrap: wrap;
    }
    .spacer {
        flex: 1;
    }
    .tabs button {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 40px;
        padding: 0 12px;
        border-bottom: 2px solid transparent;
        margin-bottom: -1px;
        font-weight: 600;
        font-size: 13px;
        color: var(--muted);
        cursor: pointer;
    }
    .tabs button:hover {
        color: var(--text);
    }
    .tabs button.on {
        color: var(--text);
        border-bottom-color: var(--accent);
    }
    .count {
        min-width: 20px;
        height: 18px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--surface-3);
        font-size: 11px;
        display: inline-grid;
        place-items: center;
    }
    .count.live {
        background: var(--live);
        color: #000;
    }
    .body {
        flex: 1;
        min-height: 0;
    }
</style>
