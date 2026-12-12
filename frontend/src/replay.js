// Replay engine: steps the whole dashboard through the REAL readings in the dataset at the chosen
// refresh rate (2s / 5s / 10s, default 2s), looping after the last one. Every request then carries
// X-Replay-At, so the API answers with the data exactly as it stood at that reading. Nothing is
// interpolated, generated or randomised: when the dataset gains rows, the timeline grows.
import { api, setReplayAt } from "./api.js";

export const REFRESH_OPTIONS = [2000, 5000, 10000];
const DEFAULT_REFRESH = 2000;
const LS_RATE = "tg-refresh-ms";
const LS_LIVE = "tg-live";

export const replay = {
  timestamps: [],
  index: -1,
  refreshMs: DEFAULT_REFRESH,
  live: false,
  storedIn: "browser",
  ready: false,
};

const listeners = new Set();
let onTick = async () => {};
let timer = null;
let running = false;

export const onReplayChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(replay));

export const isAtLatest = () => replay.index === replay.timestamps.length - 1;
export const currentTimestamp = () => replay.timestamps[replay.index] ?? null;

function applyHeader() {
  // At the newest reading no header is needed: "now" is already the latest timestamp.
  setReplayAt(isAtLatest() ? null : currentTimestamp());
}

function readLocal() {
  const rate = Number(localStorage.getItem(LS_RATE));
  if (REFRESH_OPTIONS.includes(rate)) replay.refreshMs = rate;
  const live = localStorage.getItem(LS_LIVE);
  if (live !== null) replay.live = live === "1";
}

function writeLocal() {
  localStorage.setItem(LS_RATE, String(replay.refreshMs));
  localStorage.setItem(LS_LIVE, replay.live ? "1" : "0");
}

/** Load the timeline and saved preferences. Starts on the newest reading. */
export async function initReplay(tickHandler) {
  onTick = tickHandler;
  readLocal();
  try {
    const s = await api.settings();
    replay.refreshMs = s.refresh_ms;
    replay.live = s.live_enabled;
    replay.storedIn = s.stored_in;
    writeLocal();
  } catch {
    /* API asleep or offline: keep the browser's saved choice */
  }
  await reloadTimeline(true);
  schedule();
}

/** Re-read the list of readings (e.g. after new rows arrive). Stays on the newest when it was there. */
export async function reloadTimeline(jumpToLatest = false) {
  try {
    const t = await api.timeline();
    const wasLatest = replay.ready && isAtLatest();
    const keep = currentTimestamp();
    replay.timestamps = t.timestamps;
    replay.index = jumpToLatest || wasLatest || !keep
      ? t.timestamps.length - 1
      : Math.max(0, t.timestamps.indexOf(keep));
    replay.ready = t.timestamps.length > 0;
  } catch {
    replay.ready = false;
  }
  applyHeader();
  emit();
}

function schedule() {
  clearTimeout(timer);
  if (!replay.live || !replay.ready || replay.timestamps.length < 2) return;
  timer = setTimeout(advance, replay.refreshMs);
}

async function advance() {
  if (running) return;
  running = true;
  replay.index = (replay.index + 1) % replay.timestamps.length;
  applyHeader();
  emit();
  try {
    await onTick();
  } finally {
    running = false;
    schedule(); // the next step waits for this refresh to finish, so slow responses never pile up
  }
}

export async function goTo(index) {
  if (!replay.ready) return;
  const n = replay.timestamps.length;
  replay.index = ((index % n) + n) % n;
  applyHeader();
  emit();
  await onTick();
  schedule();
}

export const step = (delta) => goTo(replay.index + delta);
export const goLatest = () => goTo(replay.timestamps.length - 1);

async function save(body) {
  writeLocal();
  try {
    const s = await api.saveSettings(body);
    replay.storedIn = s.stored_in;
  } catch {
    replay.storedIn = "browser";
  }
  emit();
}

export function setLive(on) {
  replay.live = on;
  schedule();
  emit();
  return save({ live_enabled: on });
}

export function setRefreshMs(ms) {
  if (!REFRESH_OPTIONS.includes(ms)) return;
  replay.refreshMs = ms;
  schedule();
  emit();
  return save({ refresh_ms: ms });
}
