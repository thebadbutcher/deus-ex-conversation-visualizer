// A short message at the bottom of the page, with an optional action button. One at a time.
import { el } from "./dom";

const box = document.createElement("div");
box.className = "toast";
box.setAttribute("role", "status");
box.setAttribute("aria-live", "polite");
box.hidden = true;
let timer = 0;

/** Hide the toast. */
export function hideToast(): void {
  clearTimeout(timer);
  box.hidden = true;
}

/**
 * Show a message for a while (longer when it has a button).
 * @param action  a button: its text and what it does (the toast closes first)
 */
export function toast(title: string, text: string, action?: { label: string; run: () => void }): void {
  if (!box.isConnected) document.body.append(box);
  box.innerHTML =
    `<div class="toast-text"><b></b><span></span></div>` +
    (action ? `<button type="button" class="toast-act"></button>` : "") +
    `<button type="button" class="toast-x" aria-label="Close">✕</button>`;
  box.querySelector("b")!.textContent = title;
  box.querySelector("span")!.textContent = text;
  const act = box.querySelector<HTMLButtonElement>(".toast-act");
  if (act && action) {
    act.textContent = action.label;
    act.addEventListener("click", () => {
      hideToast();
      action.run();
    });
  }
  box.querySelector(".toast-x")!.addEventListener("click", hideToast);
  box.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(hideToast, action ? 12000 : 6000);
}

// keep it up while the pointer or keyboard focus is on it
box.addEventListener("pointerenter", () => clearTimeout(timer));
box.addEventListener("focusin", () => clearTimeout(timer));
box.addEventListener("pointerleave", () => {
  if (!box.hidden) timer = window.setTimeout(hideToast, 4000);
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !box.hidden) hideToast();
});

/** The "Connect game audio" button, for toasts that point at it. */
export const connectButton = (): HTMLElement => el("game");
