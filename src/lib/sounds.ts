/**
 * Motor de sonidos con Web Audio API.
 * Los sonidos predefinidos se sintetizan en el navegador (no hay archivos que descargar).
 * Los navegadores bloquean el audio hasta que el usuario interactúa con la página:
 * `unlockAudio()` se llama en el primer toque/clic.
 */

export const SOUNDS = [
  { id: "campanilla", label: "Campanilla" },
  { id: "suave", label: "Sonido suave" },
  { id: "clasica", label: "Alerta clásica" },
  { id: "digital", label: "Notificación digital" },
  { id: "despertador", label: "Despertador" },
  { id: "personalizado", label: "Sonido personalizado" },
] as const;

export type SoundId = (typeof SOUNDS)[number]["id"];

let ctx: AudioContext | null = null;
const customCache = new Map<string, AudioBuffer>();

function getCtx() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === "suspended") void c.resume();
}

export function isAudioUnlocked() {
  return ctx?.state === "running";
}

type Note = {
  f: number;
  t: number;
  d: number;
  type: OscillatorType;
  g?: number;
  partials?: number[];
};

function pattern(id: string): { notes: Note[]; length: number } {
  switch (id) {
    case "suave":
      return {
        length: 2.2,
        notes: [
          { f: 523.25, t: 0, d: 1.4, type: "triangle", g: 0.5 },
          { f: 659.25, t: 0.35, d: 1.4, type: "triangle", g: 0.45 },
          { f: 783.99, t: 0.7, d: 1.5, type: "triangle", g: 0.4 },
        ],
      };
    case "clasica":
      return {
        length: 1.3,
        notes: [0, 0.25, 0.5].map((t) => ({
          f: 880,
          t,
          d: 0.16,
          type: "square" as OscillatorType,
          g: 0.25,
        })),
      };
    case "digital":
      return {
        length: 1,
        notes: [
          { f: 1318.5, t: 0, d: 0.12, type: "sine", g: 0.6 },
          { f: 1760, t: 0.14, d: 0.2, type: "sine", g: 0.6 },
        ],
      };
    case "despertador":
      return {
        length: 1.2,
        notes: [0, 0.12, 0.24, 0.36, 0.6, 0.72, 0.84, 0.96].map((t, i) => ({
          f: i % 2 ? 1200 : 1000,
          t,
          d: 0.09,
          type: "square" as OscillatorType,
          g: 0.28,
        })),
      };
    case "campanilla":
    default:
      return {
        length: 2,
        notes: [
          { f: 1318.5, t: 0, d: 1.6, type: "sine", g: 0.5, partials: [1, 2.76, 5.4] },
          { f: 987.77, t: 0.45, d: 1.6, type: "sine", g: 0.45, partials: [1, 2.76, 5.4] },
        ],
      };
  }
}

function scheduleNote(c: AudioContext, out: AudioNode, n: Note, start: number) {
  for (const [i, mult] of (n.partials ?? [1]).entries()) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = n.type;
    osc.frequency.value = n.f * mult;
    const peak = (n.g ?? 0.4) / (i + 1);
    gain.gain.setValueAtTime(0.0001, start + n.t);
    gain.gain.exponentialRampToValueAtTime(peak, start + n.t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + n.t + n.d);
    osc.connect(gain).connect(out);
    osc.start(start + n.t);
    osc.stop(start + n.t + n.d + 0.05);
  }
}

async function loadCustom(c: AudioContext, url: string) {
  const cached = customCache.get(url);
  if (cached) return cached;
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("No se pudo cargar el sonido personalizado.");
  const buffer = await c.decodeAudioData(await res.arrayBuffer());
  customCache.set(url, buffer);
  return buffer;
}

export type PlayOptions = {
  /** 0 a 100 */
  volume: number;
  /** cantidad de repeticiones (ignorado si loop) */
  repeat?: number;
  /** repetir hasta que se llame a stop() (máx. maxSeconds) */
  loop?: boolean;
  maxSeconds?: number;
  customUrl?: string | null;
};

/** Reproduce un sonido. Devuelve una función para detenerlo. */
export async function playSound(id: string, opts: PlayOptions): Promise<() => void> {
  const c = getCtx();
  if (!c) return () => {};
  if (c.state === "suspended") await c.resume().catch(() => {});
  const master = c.createGain();
  const v = Math.max(0, Math.min(100, opts.volume)) / 100;
  master.gain.value = v * v; // curva perceptual
  master.connect(c.destination);

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sources: AudioBufferSourceNode[] = [];
  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    sources.forEach((s) => {
      try {
        s.stop();
      } catch {
        /* ya detenido */
      }
    });
    master.gain.cancelScheduledValues(c.currentTime);
    master.gain.setValueAtTime(master.gain.value, c.currentTime);
    master.gain.linearRampToValueAtTime(0, c.currentTime + 0.05);
    setTimeout(() => master.disconnect(), 200);
  };

  let custom: AudioBuffer | null = null;
  if (id === "personalizado") {
    if (!opts.customUrl) id = "campanilla";
    else {
      try {
        custom = await loadCustom(c, opts.customUrl);
      } catch {
        id = "campanilla";
      }
    }
  }

  const total = opts.loop ? Infinity : Math.max(1, opts.repeat ?? 1);
  const deadline = Date.now() + (opts.maxSeconds ?? 300) * 1000;
  let count = 0;
  const playOnce = () => {
    if (stopped || count >= total || Date.now() > deadline) return;
    count++;
    let length: number;
    if (custom) {
      const src = c.createBufferSource();
      src.buffer = custom;
      src.connect(master);
      src.start();
      sources.push(src);
      length = Math.min(custom.duration, 30) + 0.6;
    } else {
      const p = pattern(id);
      for (const n of p.notes) scheduleNote(c, master, n, c.currentTime + 0.02);
      length = p.length + 0.35;
    }
    timer = setTimeout(playOnce, length * 1000);
  };
  playOnce();
  return stop;
}

export function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator)
      return navigator.vibrate(pattern);
  } catch {
    /* no soportado */
  }
  return false;
}

export function vibrationSupported() {
  return typeof navigator !== "undefined" && "vibrate" in navigator;
}
