import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start: () => void;
  stop: () => void;
};

const RecognitionCtor: (new () => Recognition) | undefined =
  typeof window !== "undefined" ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : undefined;

export const voiceInputSupported = !!RecognitionCtor;
export const voiceOutputSupported = typeof window !== "undefined" && "speechSynthesis" in window;

export function useVoiceInput(onFinal: (text: string) => void, onInterim: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const rec = useRef<Recognition | null>(null);

  const stop = useCallback(() => rec.current?.stop(), []);

  const start = useCallback(() => {
    if (!RecognitionCtor || listening) return;
    const r = new RecognitionCtor();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let text = "";
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      if (final) onFinal(text.trim());
      else onInterim(text);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  }, [lang, listening, onFinal, onInterim]);

  useEffect(() => () => rec.current?.stop(), []);
  return { listening, start, stop, lang, setLang };
}

function plain(text: string) {
  return text
    .replace(/\*\*|__|`|#+\s/g, "")
    .replace(/₹\s?(\d[\d,]*)/g, "$1 rupees")
    .replace(/\bETA\b/g, "arrival time")
    .replace(/[•\-–]\s/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

export function speak(text: string, lang = "en-IN") {
  if (!voiceOutputSupported || !text.trim()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(plain(text));
  u.lang = lang;
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (voiceOutputSupported) window.speechSynthesis.cancel();
}
