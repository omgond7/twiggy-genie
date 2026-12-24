"use client";

import { useRef, useState } from "react";
import { Mic, MicOff, Square, Volume2, VolumeX } from "lucide-react";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function VoiceButton({
  onTranscript,
  ttsEnabled,
  onToggleTts,
  disabled,
}: {
  onTranscript: (text: string) => void;
  ttsEnabled: boolean;
  onToggleTts: () => void;
  disabled?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [interim, setInterim] = useState("");
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  function stopSpeaking() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function toggleMic() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      setInterim("");
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Voice input works in Chrome, Edge, and Safari (Web Speech API).");
      return;
    }

    stopSpeaking();
    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      let finalChunk = "";
      let liveChunk = "";
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const text = res?.[0]?.transcript ?? "";
        if (res.isFinal) finalChunk += text;
        else liveChunk += text;
      }
      setInterim(liveChunk.trim());
      if (finalChunk.trim()) {
        setInterim("");
        onTranscript(finalChunk.trim());
      }
    };
    rec.onerror = () => {
      setListening(false);
      setInterim("");
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
    };

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="relative flex items-center gap-1">
      {interim && (
        <div className="absolute -top-9 left-0 max-w-xs truncate rounded-lg bg-[#181614] px-2.5 py-1 text-[11px] font-medium text-white shadow-md">
          {interim}...
        </div>
      )}
      <button
        type="button"
        onClick={() => setLang((prev) => (prev === "en-IN" ? "hi-IN" : "en-IN"))}
        title="Toggle speech language: English (India) / Hinglish-Hindi"
        className="flex h-9 items-center justify-center rounded-xl border border-[#e3dbd0] bg-[#faf7f2] px-2 font-mono text-[10px] font-bold text-[#5d564e] transition hover:border-[#f2541b] hover:text-[#d9430d]"
      >
        {lang === "en-IN" ? "EN" : "HI"}
      </button>
      <button
        type="button"
        onClick={toggleMic}
        disabled={disabled}
        title={listening ? "Stop voice input" : `Speak your order (${lang})`}
        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
          listening
            ? "border-[#f2541b] bg-[#f2541b] text-white animate-pulse"
            : "border-[#e3dbd0] bg-white text-[#5d564e] hover:border-[#f2541b] hover:text-[#f2541b]"
        } disabled:opacity-40`}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={onToggleTts}
        title={ttsEnabled ? "Mute Genie voice replies" : "Read Genie replies aloud"}
        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${
          ttsEnabled
            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
            : "border-[#e3dbd0] bg-white text-[#5d564e] hover:border-[#c9bfb2]"
        }`}
      >
        {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
      {ttsEnabled && (
        <button
          type="button"
          onClick={stopSpeaking}
          title="Stop speaking"
          className="hidden h-9 w-7 items-center justify-center rounded-xl border border-[#e3dbd0] bg-white text-[#5d564e] hover:bg-red-50 hover:text-red-600 sm:flex"
        >
          <Square className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
