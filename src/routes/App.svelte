<!-- /src/routes/App.svelte: top bar, then the bracket (top) and the players /
     messages panel (bottom), split by a handle that can be dragged. -->
<script lang="ts">
	import { onMount } from "svelte";
	import GameBar from "./components/GameBar.svelte";
	import ProjectPicker from "./components/ProjectPicker.svelte";
	import TournamentBracket from "./components/TournamentBracket.svelte";
	import BottomPanel from "./components/BottomPanel.svelte";
	import BattleSettings from "./components/BattleSettings.svelte";
	import { gameId, meta, settingsFor, loadGame } from "$lib/global";
	import { isGameId } from "$lib/game";

	const KEY = "battles-manager:split";
	const DEFAULT = 62;
	let top = $state(DEFAULT); // % of the split area given to the bracket
	let splitEl: HTMLDivElement | undefined = $state();
	let resizing = $state(false);
	let pickerOpen = $state(false);

	onMount(() => {
		try {
			const v = Number(localStorage.getItem(KEY));
			if (v >= 15 && v <= 88) top = v;
		} catch {}
		// ?game=<id> opens that tournament directly (a link an operator can share or bookmark)
		const id = new URLSearchParams(location.search).get("game");
		if (id && isGameId(id)) loadGame(id).catch(() => {});
	});

	function startResize(e: PointerEvent) {
		if (!splitEl) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		resizing = true;
	}
	function moveResize(e: PointerEvent) {
		if (!resizing || !splitEl) return;
		const r = splitEl.getBoundingClientRect();
		top = Math.min(88, Math.max(15, ((e.clientY - r.top) / r.height) * 100));
	}
	function endResize() {
		resizing = false;
		try {
			localStorage.setItem(KEY, String(Math.round(top)));
		} catch {}
	}
	function keyResize(e: KeyboardEvent) {
		const step = e.shiftKey ? 10 : 3;
		if (e.key === "ArrowUp") top = Math.max(15, top - step);
		else if (e.key === "ArrowDown") top = Math.min(88, top + step);
		else return;
		e.preventDefault();
		endResize();
	}
</script>

<div class="app" style="--accent: {$gameId ? $meta.color : '#7c6cff'}" class:resizing>
	<GameBar onprojects={() => (pickerOpen = true)} />

	{#if $gameId}
		<div class="split" bind:this={splitEl}>
			<section class="pane" style="flex-basis: {top}%">
				<TournamentBracket />
			</section>
			<!-- a focusable separator is the ARIA pattern for a resizable split -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				class="gutter"
				role="separator"
				aria-orientation="horizontal"
				aria-valuenow={Math.round(top)}
				aria-valuemin={15}
				aria-valuemax={88}
				aria-label="Cambiar el tamaño del cuadro y del panel de competidores"
				tabindex="0"
				title="Arrastra para cambiar el tamaño · doble clic para restablecer"
				onpointerdown={startResize}
				onpointermove={moveResize}
				onpointerup={endResize}
				onpointercancel={endResize}
				ondblclick={() => ((top = DEFAULT), endResize())}
				onkeydown={keyResize}
			>
				<span></span>
			</div>
			<section class="pane pane--bottom">
				<BottomPanel />
			</section>
		</div>
	{:else}
		<main class="home">
			<ProjectPicker inline />
		</main>
	{/if}
</div>

{#if $settingsFor}
	<BattleSettings id={$settingsFor} />
{/if}

{#if pickerOpen}
	<ProjectPicker onclose={() => (pickerOpen = false)} />
{/if}

<style>
	:global(*) {
		box-sizing: border-box;
	}
	.app {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
	}
	.app.resizing {
		cursor: row-resize;
		user-select: none;
	}
	.split {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		padding: 0 12px 12px;
	}
	.pane {
		min-height: 0;
		flex-shrink: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		overflow: hidden;
		position: relative;
	}
	.pane--bottom {
		flex: 1 1 0;
	}
	.gutter {
		flex: none;
		height: 12px;
		display: grid;
		place-items: center;
		cursor: row-resize;
		touch-action: none;
		outline: none;
	}
	.gutter span {
		width: 48px;
		height: 4px;
		border-radius: 4px;
		background: var(--border-strong);
		transition: background 0.12s, width 0.12s;
	}
	.gutter:hover span,
	.gutter:focus-visible span,
	.resizing .gutter span {
		background: var(--accent);
		width: 72px;
	}
	.home {
		flex: 1;
		overflow: auto;
		padding: 32px 16px;
	}
</style>
