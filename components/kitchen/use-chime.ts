"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";

/**
 * Short chimes for the kitchen and pickup screens, made with Web Audio (no
 * sound files). Browsers only allow sound after someone taps the page, so the
 * screen shows a "Turn on sound" button once; the choice is remembered on the
 * device and the first tap after a reload switches it back on.
 */

export type ChimeKind = "ticket" | "ready" | "test";

interface Note {
  freq: number;
  /** Seconds after the start. */
  at: number;
  /** Seconds. */
  length: number;
}

const PATTERNS: Record<ChimeKind, { wave: OscillatorType; notes: Note[] }> = {
  // Two bright rising pairs: cuts through a noisy kitchen.
  ticket: {
    wave: "triangle",
    notes: [
      { freq: 880, at: 0, length: 0.16 },
      { freq: 1319, at: 0.17, length: 0.22 },
      { freq: 880, at: 0.5, length: 0.16 },
      { freq: 1319, at: 0.67, length: 0.3 },
    ],
  },
  // A friendly three-note "ding-ding-ding" for the guests' screen.
  ready: {
    wave: "sine",
    notes: [
      { freq: 659, at: 0, length: 0.32 },
      { freq: 880, at: 0.24, length: 0.32 },
      { freq: 1319, at: 0.48, length: 0.7 },
    ],
  },
  test: { wave: "sine", notes: [{ freq: 1047, at: 0, length: 0.18 }] },
};

function readPref(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}

function writePref(key: string, on: boolean) {
  try {
    window.localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // Private windows may refuse storage: sound still works until the page is closed.
  }
}

type AudioCtor = typeof AudioContext;

function audioCtor(): AudioCtor | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext ?? null;
}

function ensureContext(ref: RefObject<AudioContext | null>, onState: (running: boolean) => void): AudioContext | null {
  const existing = ref.current;
  if (existing && existing.state !== "closed") return existing;
  const Ctor = audioCtor();
  if (!Ctor) return null;
  try {
    const audio = new Ctor();
    // Phones suspend audio during a call or when the screen locks: keep the button honest.
    audio.onstatechange = () => onState(audio.state === "running");
    ref.current = audio;
    return audio;
  } catch {
    return null;
  }
}

function playOn(audio: AudioContext, kind: ChimeKind) {
  const { wave, notes } = PATTERNS[kind];
  const t0 = audio.currentTime + 0.02;
  const master = audio.createGain();
  master.gain.value = 0.9;
  master.connect(audio.destination);
  for (const note of notes) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wave;
    osc.frequency.value = note.freq;
    const start = t0 + note.at;
    const end = start + note.length;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.7, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(end + 0.05);
  }
}

export interface Chime {
  /** Sound is switched on and the browser lets the page play it. */
  on: boolean;
  /** Call from a tap: unlocks audio, plays a short test note and remembers the choice. */
  enable: () => void;
  disable: () => void;
  /** Plays when sound is on; silently does nothing otherwise. */
  play: (kind: ChimeKind) => void;
}

/** `prefKey`: where the on/off choice is remembered on this device (e.g. one key per screen). */
export function useChime(prefKey: string): Chime {
  const audioRef = useRef<AudioContext | null>(null);
  const [on, setOn] = useState(false);

  // Sound was on last time: the first tap or key press anywhere switches it back on.
  useEffect(() => {
    if (!readPref(prefKey)) return;
    let disposed = false;
    const events = ["pointerdown", "keydown"] as const;
    const stop = () => {
      for (const name of events) window.removeEventListener(name, onGesture, true);
    };
    function onGesture() {
      if (!readPref(prefKey)) return stop();
      const audio = ensureContext(audioRef, (running) => !disposed && setOn(running));
      if (!audio) return stop();
      audio
        .resume()
        .then(() => {
          if (disposed || audio.state !== "running") return;
          setOn(true);
          stop();
        })
        .catch(() => {});
    }
    for (const name of events) window.addEventListener(name, onGesture, true);
    return () => {
      disposed = true;
      stop();
    };
  }, [prefKey]);

  useEffect(
    () => () => {
      const audio = audioRef.current;
      audioRef.current = null;
      if (audio && audio.state !== "closed") void audio.close().catch(() => {});
    },
    [],
  );

  function enable() {
    const audio = ensureContext(audioRef, setOn);
    if (!audio) {
      toast.error("This browser can't play sounds. Try Chrome on this device.");
      return;
    }
    writePref(prefKey, true);
    audio
      .resume()
      .then(() => {
        const running = audio.state === "running";
        setOn(running);
        if (running) playOn(audio, "test");
      })
      .catch(() => toast.error("The browser blocked the sound. Tap the button again."));
  }

  function disable() {
    writePref(prefKey, false);
    setOn(false);
    const audio = audioRef.current;
    if (audio && audio.state === "running") void audio.suspend().catch(() => {});
  }

  function play(kind: ChimeKind) {
    const audio = audioRef.current;
    if (!audio || audio.state !== "running" || !readPref(prefKey)) return;
    try {
      playOn(audio, kind);
    } catch {
      // A sound that fails to play must never break the screen.
    }
  }

  return { on, enable, disable, play };
}
