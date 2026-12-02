// src/lib/types/Match.ts
import type { Item } from '$lib/types/Item'

/** A battle. Same fields as GameMatch in $lib/game (see there). */
export type Match = {
    id: string
    items: Item[]
    winner: number
    next?: string | null
    pos?: { x: number; y: number }
    side?: "L" | "R"
    label?: string
    lvl?: number
}
