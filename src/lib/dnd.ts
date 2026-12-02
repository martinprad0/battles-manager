// svelte-dnd-action's `dndzone`, made safe for Svelte 5.
//
// The library wires up a zone's children (mouse/touch listeners) when the
// action runs or its options change, and only the children that exist at that
// moment. Svelte 5 calls the action's update *before* it renders the new
// {#each} rows, so cards that appear after a load or a drop were never wired
// and couldn't be dragged. This wrapper re-runs the library's configure
// whenever the zone's children change.
import { dndzone, type DndZoneAttributes, type Item, type Options } from "svelte-dnd-action";
import type { ActionReturn } from "svelte/action";

export function dnd<T extends Item>(node: HTMLElement, options: Options<T>): ActionReturn<Options<T>, DndZoneAttributes<T>> {
	let current = options;
	const inner = dndzone(node, current);
	const observer = new MutationObserver(() => inner.update?.(current));
	observer.observe(node, { childList: true });
	return {
		update(next: Options<T>) {
			current = next;
			inner.update?.(next);
		},
		destroy() {
			observer.disconnect();
			inner.destroy?.();
		}
	};
}

/**
 * svelte/animate's flip for rows inside the zoomed bracket. Svelte's flip
 * measures on screen but moves in the element's own pixels, so at any zoom
 * other than 100 % rows overshot or fell short and then jumped into place.
 * This one divides by the zoom of the bracket around them.
 */
export function scaledFlip(node: HTMLElement, { from, to }: { from: DOMRect; to: DOMRect }, { duration = 120 } = {}) {
	const scale = node.offsetWidth ? to.width / node.offsetWidth : 1;
	const dx = (from.left - to.left) / (scale || 1);
	const dy = (from.top - to.top) / (scale || 1);
	if (!dx && !dy) return { duration: 0 };
	return {
		duration,
		easing: (t: number) => 1 - (1 - t) ** 3,
		css: (_t: number, u: number) => `transform: translate(${u * dx}px, ${u * dy}px);`
	};
}
