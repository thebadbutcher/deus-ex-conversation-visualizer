// Voice audio read straight from the player's own copy of the game.
// Each line lives in System/DeusExConAudio<Pkg>.u as a Sound object that holds a plain MP3.
// Only a package's name table, its export table and the one sound being played are read,
// and nothing leaves the browser.
import { el, nowPlaying } from "./dom";

type FileGetter = () => Promise<File>;

interface Package {
  file: File;
  names: string[];
  /** lower-case object name -> where its data is in the file */
  objects: Record<string, { offset: number; size: number }>;
}

const UNREAL_TAG = 0x9e2a83c1;
const VOICE_FILE = /^DeusExConAudio.+\.u$/i;

let files: Record<string, FileGetter> | null = null;
let packages: Record<string, Promise<Package>> = {};
let savedFolder: FileSystemDirectoryHandle | null = null;
let currentUrl: string | null = null;

export const isConnected = (): boolean => files !== null;

// ---- remembering the chosen folder between visits (Chrome and Edge) ----
function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("dx-trees", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openStore();
    return await new Promise((resolve) => {
      const q = db.transaction("kv").objectStore("kv").get("gamedir");
      q.onsuccess = () => resolve((q.result as FileSystemDirectoryHandle) || null);
      q.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
async function saveFolder(dir: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openStore();
    await new Promise<void>((resolve) => {
      const t = db.transaction("kv", "readwrite");
      t.objectStore("kv").put(dir, "gamedir");
      t.oncomplete = t.onerror = () => resolve();
    });
  } catch {
    /* not remembered; the player picks the folder again next time */
  }
}

// ---- reading Unreal packages ----
/** Unreal's variable-length "compact index" integer. Returns the value and the next position. */
function compactIndex(b: Uint8Array, p: number): [number, number] {
  let x = b[p++];
  let v = x & 63;
  const negative = x & 128;
  if (x & 64) {
    let shift = 6;
    do {
      x = b[p++];
      v |= (x & 127) << shift;
      shift += 7;
    } while (x & 128 && shift < 34);
  }
  return [negative ? -v : v, p];
}

async function bytes(file: File, start: number, end?: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

export async function readPackage(file: File): Promise<Package> {
  const h = new DataView(await file.slice(0, 36).arrayBuffer());
  if (h.getUint32(0, true) !== UNREAL_TAG) throw new Error(file.name + " is not an Unreal package");
  const nameCount = h.getUint32(12, true);
  const nameOffset = h.getUint32(16, true);
  const exportCount = h.getUint32(20, true);
  const exportOffset = h.getUint32(24, true);
  const importOffset = h.getUint32(32, true);
  const latin1 = new TextDecoder("latin1");

  // names: length (with the trailing zero), the text, then 4 bytes of flags
  const parseNames = (nb: Uint8Array): string[] | null => {
    const out: string[] = [];
    let p = 0;
    for (let i = 0; i < nameCount; i++) {
      let n: number;
      [n, p] = compactIndex(nb, p);
      if (p + n + 4 > nb.length) return null;
      out.push(latin1.decode(nb.subarray(p, p + Math.max(0, n - 1))));
      p += n + 4;
    }
    return out;
  };
  // the name table is usually small: read a generous guess first, the whole region if that wasn't enough
  let names = parseNames(await bytes(file, nameOffset, Math.min(file.size, nameOffset + nameCount * 96 + 256)));
  names ||= parseNames(await bytes(file, nameOffset, Math.max(nameOffset, Math.min(importOffset, exportOffset))));
  if (!names) throw new Error("Couldn't read the names in " + file.name);

  // exports: class, super, package (4 bytes), name, flags (4 bytes), size, offset
  const eb = await bytes(file, exportOffset);
  const objects: Package["objects"] = {};
  let p = 0;
  for (let i = 0; i < exportCount; i++) {
    let nameIndex: number;
    let size: number;
    let offset = 0;
    [, p] = compactIndex(eb, p);
    [, p] = compactIndex(eb, p);
    p += 4;
    [nameIndex, p] = compactIndex(eb, p);
    p += 4;
    [size, p] = compactIndex(eb, p);
    if (size > 0) [offset, p] = compactIndex(eb, p);
    objects[names[nameIndex].toLowerCase()] = { offset, size };
  }
  return { file, names, objects };
}

/** The sound data of one Sound object: after its (empty) property list come its format name, a skip offset and the byte count. */
export function soundData(pkg: Package, raw: Uint8Array): { data: Uint8Array; type: string } | null {
  let p = 0;
  let n: number;
  do [n, p] = compactIndex(raw, p);
  while (pkg.names[n] && pkg.names[n] !== "None" && p < 64);
  let format: number;
  let length: number;
  [format, p] = compactIndex(raw, p);
  p += 4;
  [length, p] = compactIndex(raw, p);
  if (length <= 0 || p + length > raw.length) {
    // unexpected layout: fall back to the first MP3 frame
    const s = raw.findIndex((x, i) => x === 255 && (raw[i + 1] & 224) === 224);
    if (s < 0) return null;
    p = s;
    length = raw.length - s;
  }
  const type = /wav/i.test(pkg.names[format] || "") ? "audio/wav" : "audio/mpeg";
  return { data: raw.subarray(p, p + length), type };
}

/**
 * A playable URL for a line, from the connected game files.
 * @param path  the line's MP3 path, e.g. "DeusExConAudioMission01/ConAudioMission01_289.mp3"
 */
export async function gameAudioUrl(path: string): Promise<string | null> {
  const [dir, base] = path.split("/");
  const key = dir.toLowerCase() + ".u";
  const objectName = base.replace(/\.mp3$/i, "").toLowerCase();
  const get = files?.[key];
  if (!get) return null;
  packages[key] ||= get().then(readPackage);
  const pkg = await packages[key];
  const o = pkg.objects[objectName];
  if (!o || !o.size) return null;
  const sound = soundData(pkg, await bytes(pkg.file, o.offset, o.offset + o.size));
  if (!sound) return null;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(new Blob([sound.data as BlobPart], { type: sound.type }));
  return currentUrl;
}

// ---- connecting ----
const button = el("game");
const folderInput = el<HTMLInputElement>("gamein");

type ButtonState = "" | "ok" | "need";
function setButton(s: ButtonState, message?: string): void {
  button.classList.toggle("ok", s === "ok");
  button.classList.toggle("need", s === "need");
  button.textContent =
    s === "ok" ? "🎮 Game audio connected" : s === "need" ? "🎮 Allow game audio" : "🎮 Connect game audio";
  if (message) nowPlaying.textContent = message;
}

/** Point the button at itself when someone presses play without a game connected. */
export const nudge = (): void => button.classList.add("need");

function useFiles(found: Record<string, FileGetter>, folder: FileSystemDirectoryHandle | null = null): void {
  const n = Object.keys(found).length;
  if (!n) throw new Error("No DeusExConAudio files there. Choose the Deus Ex folder that contains System.");
  files = found;
  packages = {};
  savedFolder = folder;
  setButton("ok", `Game audio connected: ${n} voice package${n === 1 ? "" : "s"}`);
}

/** Accept either the game folder or its System folder. */
async function fromFolder(dir: FileSystemDirectoryHandle): Promise<void> {
  let system = dir;
  try {
    system = await dir.getDirectoryHandle("System");
  } catch {
    /* already the System folder */
  }
  const found: Record<string, FileGetter> = {};
  for await (const [n, h] of system.entries())
    if (h.kind === "file" && VOICE_FILE.test(n)) found[n.toLowerCase()] = () => (h as FileSystemFileHandle).getFile();
  useFiles(found, dir);
}

/** Ask again for a folder remembered from an earlier visit. Must run inside a click. */
export async function reconnect(): Promise<boolean> {
  if (files || !savedFolder) return isConnected();
  if ((await savedFolder.requestPermission({ mode: "read" })) !== "granted") return false;
  await fromFolder(savedFolder);
  return true;
}

async function connect(): Promise<void> {
  if (await reconnect()) return;
  if (window.showDirectoryPicker) {
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await window.showDirectoryPicker({ id: "deusex", mode: "read" });
    } catch {
      return; // cancelled
    }
    try {
      await fromFolder(dir);
      await saveFolder(dir);
    } catch (e) {
      setButton("", (e as Error).message);
    }
  } else folderInput.click(); // Firefox and Safari: the classic folder picker
}

export function initGameAudio(): void {
  button.addEventListener("click", connect);
  folderInput.addEventListener("change", () => {
    const found: Record<string, FileGetter> = {};
    for (const f of folderInput.files || []) {
      const inSystem = /(^|\/)System\/DeusExConAudio[^/]+\.u$/i.test(f.webkitRelativePath || f.name);
      if (inSystem || VOICE_FILE.test(f.name)) found[f.name.toLowerCase()] = () => Promise.resolve(f);
    }
    try {
      useFiles(found);
    } catch (e) {
      setButton("", (e as Error).message);
    }
  });
  // a folder chosen on an earlier visit: use it straight away if the browser still allows it
  void (async () => {
    const dir = await loadFolder();
    if (!dir?.queryPermission) return;
    savedFolder = dir;
    try {
      if ((await dir.queryPermission({ mode: "read" })) === "granted") await fromFolder(dir);
      else setButton("need");
    } catch {
      setButton("");
    }
  })();
}
