"use client";

import { useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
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
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  function toggleMic() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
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

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) onTranscript(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={toggleMic}
        disabled={disabled}
        title={listening ? "Stop voice input" : "Speak your order (en-IN / Hinglish)"}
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
    </div>
  );
}
