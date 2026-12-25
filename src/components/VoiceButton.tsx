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
    <div className="relative flex items-center gap-1.5">
      {/* Floating live listening / interim transcript bubble */}
      {(listening || interim) && (
        <div className="absolute -top-11 left-0 flex items-center gap-2 rounded-xl bg-[#181614] px-3 py-1.5 text-[11px] font-medium text-white shadow-lg animate-fade-up whitespace-nowrap">
          <span className="flex items-center gap-[2px] h-4">
            {[0, 120, 240, 160, 80].map((delay, i) => (
              <span
                key={i}
                style={{ animationDelay: `${delay}ms` }}
                className="w-[3px] rounded-full bg-[#ff7a3d] animate-eq-bar"
              />
            ))}
          </span>
          <span className="max-w-[220px] truncate">
            {interim ? `${interim}…` : `Listening (${lang === "en-IN" ? "English-IN" : "Hindi/Hinglish"})…`}
          </span>
        </div>
      )}

      {/* Sliding EN / HI language pill toggle */}
      <button
        type="button"
        onClick={() => setLang((prev) => (prev === "en-IN" ? "hi-IN" : "en-IN"))}
        title="Switch speech language between English (India) and Hindi/Hinglish"
        className="relative flex h-9 w-[54px] items-center rounded-xl border border-[#e3dbd0] bg-[#f4efe7] p-0.5 transition hover:border-[#f2541b]/50 active:scale-95"
      >
        <span
          className={`absolute top-0.5 h-[30px] w-[24px] rounded-[9px] bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-200 ease-out ${
            lang === "hi-IN" ? "translate-x-[24px]" : "translate-x-0"
          }`}
        />
        <span
          className={`relative z-10 flex-1 text-center font-mono text-[10px] font-extrabold transition-colors ${
            lang === "en-IN" ? "text-[#d9430d]" : "text-[#8a8074]"
          }`}
        >
          EN
        </span>
        <span
          className={`relative z-10 flex-1 text-center font-mono text-[10px] font-extrabold transition-colors ${
            lang === "hi-IN" ? "text-[#d9430d]" : "text-[#8a8074]"
          }`}
        >
          HI
        </span>
      </button>

      {/* Mic button with concentric radar pulse rings while active */}
      <div className="relative flex items-center justify-center">
        {listening && (
          <>
            <span className="pointer-events-none absolute inset-0 rounded-xl bg-[#f2541b]/45 animate-radar-ring" />
            <span className="pointer-events-none absolute inset-0 rounded-xl bg-[#f2541b]/30 animate-radar-ring-delay" />
          </>
        )}
        <button
          type="button"
          onClick={toggleMic}
          disabled={disabled}
          title={listening ? "Stop voice input" : `Speak your order (${lang})`}
          className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 active:scale-90 ${
            listening
              ? "border-[#f2541b] bg-gradient-to-br from-[#f2541b] to-[#ff7a3d] text-white shadow-md shadow-[#f2541b]/30 scale-105"
              : "border-[#e3dbd0] bg-white text-[#5d564e] hover:border-[#f2541b] hover:text-[#f2541b] hover:shadow-sm"
          } disabled:opacity-40`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
      </div>

      {/* TTS toggle with animated active sound dot */}
      <button
        type="button"
        onClick={onToggleTts}
        title={ttsEnabled ? "Mute Genie voice replies" : "Read Genie replies aloud"}
        className={`relative flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 active:scale-90 ${
          ttsEnabled
            ? "border-emerald-300 bg-emerald-50 text-emerald-700 shadow-sm"
            : "border-[#e3dbd0] bg-white text-[#5d564e] hover:border-[#c9bfb2]"
        }`}
      >
        {ttsEnabled && (
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse ring-2 ring-white" />
        )}
        {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>

      {ttsEnabled && (
        <button
          type="button"
          onClick={stopSpeaking}
          title="Stop speaking"
          className="hidden h-9 w-7 items-center justify-center rounded-xl border border-[#e3dbd0] bg-white text-[#5d564e] transition hover:bg-red-50 hover:text-red-600 active:scale-90 animate-scale-in sm:flex"
        >
          <Square className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
