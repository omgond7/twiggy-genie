"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Plug, X } from "lucide-react";

export function McpConfigModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;

  async function generateToken() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/mcp-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "MCP Client Token" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Failed to create MCP token.");
      } else {
        setToken(json.token);
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }

  function copy(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  const displayToken = token ?? "<YOUR_MCP_BEARER_TOKEN>";
  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          command: "npx",
          args: [
            "-y",
            "mcp-remote",
            mcpUrl,
            "--header",
            `Authorization: Bearer ${displayToken}`,
          ],
        },
      },
    },
    null,
    2,
  );

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${displayToken}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#e5ded3] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff1eb] text-[#f2541b]">
              <Plug className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#141414]">Connect any AI Assistant via MCP</h2>
              <p className="text-xs text-[#6e665c]">
                Streamable HTTP endpoint: <code className="font-mono text-[#d9430d]">{mcpUrl}</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#7a7267] hover:bg-[#f4efe8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-[#ebe4da] bg-[#faf7f2] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1f1c18]">
              <KeyRound className="h-4 w-4 text-[#f2541b]" />
              Personal MCP Bearer Token
            </div>
            <button
              type="button"
              onClick={generateToken}
              disabled={loading}
              className="rounded-xl bg-[#f2541b] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#d9430d] disabled:opacity-50"
            >
              {loading ? "Generating..." : token ? "Regenerate Token" : "Generate Token"}
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
          {token && (
            <div className="mt-3 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-xs text-[#181614] ring-1 ring-[#e2dad0]">
                {token}
              </code>
              <button
                type="button"
                onClick={() => copy("token", token)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cc] bg-white px-3 py-2 text-xs font-medium hover:bg-[#f4efe8]"
              >
                {copiedKey === "token" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                Copy
              </button>
            </div>
          )}
          <p className="mt-2 text-[11px] text-[#756d63]">
            Tokens are SHA-256 hashed in Postgres. Every MCP call runs under your exact diet, allergen, and address profile.
          </p>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#3f3a34]">Cursor / MCP Inspector (Direct HTTP)</span>
              <button
                type="button"
                onClick={() => copy("cursor", cursorConfig)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#d9430d] hover:underline"
              >
                {copiedKey === "cursor" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy JSON
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[#1a1816] p-3 font-mono text-[11px] text-[#f5efe8]">
              {cursorConfig}
            </pre>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#3f3a34]">Claude Desktop (<code className="font-mono">mcp-remote</code>)</span>
              <button
                type="button"
                onClick={() => copy("claude", claudeConfig)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#d9430d] hover:underline"
              >
                {copiedKey === "claude" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy JSON
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[#1a1816] p-3 font-mono text-[11px] text-[#f5efe8]">
              {claudeConfig}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
