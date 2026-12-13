import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Dictado por voz con la Web Speech API del navegador (SpeechRecognition).
 * - Chrome (Android y computadora) y Edge: disponible; envía el audio al servicio de reconocimiento
 *   del navegador, así que necesita conexión a internet.
 * - Safari (iPhone/iPad/Mac): disponible desde iOS 14.5 con Siri/dictado habilitado.
 * - Firefox: no disponible.
 * No se simula nada: si no está disponible se informa y se puede usar el micrófono del teclado.
 */

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function dictationSupported() {
  return Boolean(ctor());
}

const ERRORS: Record<string, string> = {
  "not-allowed":
    "No se otorgó permiso para usar el micrófono. Habilitalo en la configuración del navegador.",
  "service-not-allowed":
    "El navegador no permite el dictado en este momento. Probá con el micrófono del teclado.",
  "no-speech": "No se escuchó nada. Probá de nuevo hablando cerca del micrófono.",
  "audio-capture": "No se encontró un micrófono disponible.",
  network: "El dictado necesita conexión a internet.",
  "language-not-supported": "El navegador no reconoce español para el dictado.",
};

export function useDictation(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  useEffect(() => () => recRef.current?.abort(), []);

  const start = useCallback(() => {
    const Ctor = ctor();
    setError(null);
    if (!Ctor) {
      setError(
        "Este navegador no tiene dictado por voz. Usá Chrome o Safari, o el micrófono del teclado del celular.",
      );
      return false;
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("El dictado solo funciona con conexión segura (https).");
      return false;
    }
    const rec = new Ctor();
    rec.lang = "es-AR";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      cb.current((finalText + interim).trim(), false);
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") setError(ERRORS[e.error] ?? "No se pudo usar el dictado.");
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      if (finalText.trim()) cb.current(finalText.trim(), true);
    };
    try {
      rec.start();
    } catch {
      setError("No se pudo iniciar el dictado.");
      return false;
    }
    recRef.current = rec;
    setListening(true);
    return true;
  }, []);

  const stop = useCallback(() => recRef.current?.stop(), []);

  return { listening, error, start, stop, clearError: () => setError(null) };
}
