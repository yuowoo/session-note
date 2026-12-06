import { writable } from "svelte/store";

// A short success message shown at the bottom of the screen. Errors stay next to their forms.
export type Toast = { id: number; message: string; action?: { label: string; run: () => void }; ms: number };
export const currentToast = writable<Toast | null>(null);
let next = 0;
/** Shows a message for 3 seconds (5 with an action). A new toast replaces the one on screen. */
export function toast(message: string, action?: Toast["action"]) {
  currentToast.set({ id: ++next, message, action, ms: action ? 5000 : 3000 });
}
export const dismissToast = () => currentToast.set(null);
