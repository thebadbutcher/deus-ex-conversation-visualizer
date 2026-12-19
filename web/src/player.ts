// Playing lines: highlight the card, play it, and keep going until the next branch.
import { audio, autoBox, canvas, el, name, nowPlaying } from "./dom";
import { gameAudioUrl, isConnected, nudge, reconnect } from "./gameAudio";
import { nextLine } from "./graph";
import { currentConv, state } from "./state";
import { connectButton, hideToast, toast } from "./toast";
import { bringIntoView } from "./view";

const NO_AUDIO = "To hear the voices, click “Connect game audio” and choose your Deus Ex folder.";

let playing: string | null = null;
/** the box on screen being played: a line used in several branches has a copy in each, and only this one is lit */
let playingCard: string | null = null;

/** The box for a line down the branch from a box, following single arrows and "Back to" markers; null if none. */
function downBranch(line: string, from: string | null, includeFrom = false): string | null {
  const seen = new Set<string>();
  let at = from;
  while (at && !seen.has(at)) {
    seen.add(at);
    const n = state.cards[at];
    if (n?.orig === line && (includeFrom || at !== from)) return at;
    if (n?.kind === "goto" && n.target) {
      at = n.target;
      continue;
    }
    const out = state.arrows[at] || [];
    if (out.length !== 1) break;
    at = out[0];
  }
  return null;
}

/** The box for a line: down the branch from a box, otherwise the line's original box. */
function cardFor(line: string, from: string | null): string | null {
  const down = downBranch(line, from);
  if (down) return down;
  if (state.cards[line]) return line;
  return Object.values(state.cards).find((n) => n.orig === line)?.id ?? null;
}

/** Highlight the box being played and bring it into view. */
function mark(cardId: string | null): void {
  for (const e of canvas.querySelectorAll(".n.on")) e.classList.remove("on");
  if (cardId == null) return;
  const e = canvas.querySelector(`.k[data-node="${CSS.escape(cardId)}"] .n`);
  if (!e) return;
  e.classList.add("on");
  bringIntoView(e);
}

/**
 * Play a line.
 * @param card  the box it was started from; otherwise the copy down the branch from where play was, or its original
 */
export async function play(id: string, card?: string | null): Promise<void> {
  const n = currentConv().byId[id];
  if (!n?.a) return stop();
  playingCard = card && state.cards[card] ? card : cardFor(id, playingCard);
  playing = id;
  mark(playingCard);
  const caption = `${name(n.s)}: ${n.text}`;
  nowPlaying.textContent = caption;
  let url: string | null = null;
  try {
    if (await reconnect()) url = await gameAudioUrl(n.a);
  } catch (e) {
    console.warn(e);
  }
  if (playing !== id) return; // another line was started meanwhile
  if (!url) {
    audio.pause();
    nowPlaying.textContent = isConnected() ? "This line isn't in your game files" : NO_AUDIO;
    if (!isConnected()) {
      nudge();
      toast(
        "The voices come from your copy of Deus Ex",
        "Click “Connect game audio” and choose the Deus Ex folder (the one that contains System). " +
          "Nothing is uploaded: the lines are read from your own game files.",
        { label: "🎮 Connect game audio", run: () => connectButton().click() },
      );
    }
    return;
  }
  hideToast();
  nowPlaying.textContent = caption;
  audio.src = url;
  audio.play().catch(() => {
    if (playing === id) nowPlaying.textContent = "Couldn't play this line";
  });
}

export function stop(): void {
  audio.pause();
  playing = null;
  playingCard = null;
  mark(null);
  nowPlaying.textContent = "Nothing playing";
}

/** The 🎲 button on a random-pick box: play one of its lines, not the same one twice in a row. */
let lastRandom: string | null = null;
function playRandom(boxId: string, box: string | null): void {
  const pool = currentConv().randomLines[boxId] || [];
  const choices = pool.length > 1 ? pool.filter((l) => l !== lastRandom) : pool;
  if (!choices.length) return;
  lastRandom = choices[Math.floor(Math.random() * choices.length)];
  // the copy of the line under this box: down whichever of its arrows leads to it
  const line = lastRandom;
  const under = (state.arrows[box || ""] || []).map((to) => downBranch(line, to, true)).find(Boolean);
  void play(line, under ?? cardFor(line, null));
}

/** Play buttons toggle: pressing the one that's playing stops it. */
function onPlayClick(e: Event): void {
  const dice = (e.target as Element).closest<HTMLElement>(".dice");
  const box = (e.target as Element).closest<HTMLElement>(".k")?.dataset.node ?? null;
  if (dice?.dataset.random) return playRandom(dice.dataset.random, box);
  const b = (e.target as Element).closest<HTMLElement>(".play");
  if (!b?.dataset.id) return;
  if (playing === b.dataset.id && !audio.paused && (!box || box === playingCard)) stop();
  else void play(b.dataset.id, box);
}

export function initPlayer(): void {
  canvas.addEventListener("click", onPlayClick);
  el("info").addEventListener("click", onPlayClick);
  el("stop").addEventListener("click", stop);
  audio.addEventListener("ended", () => {
    const next = playing && autoBox.checked && state.conv ? nextLine(state.conv, playing) : null;
    if (next) void play(next);
    else stop();
  });
  audio.addEventListener("error", () => {
    if (playing) nowPlaying.textContent = isConnected() ? "Couldn't play this line" : NO_AUDIO;
  });
}
