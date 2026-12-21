"use client";

import React, { useId, useRef, useState } from "react";
import { Bot, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useParkTwin } from "@/context/ParkTwinContext";

interface ChatMessage {
  id: number;
  sender: "user" | "rovo";
  text: string;
  error?: boolean;
}

const STARTER_PROMPTS = [
  "What happens if we close row C?",
  "Friday",
  "Which bay type runs short?",
  "Is there a fix?",
  "What happens if we close row Z on Friday?",
];

/** Safe inline formatter for **bold** and `code` tokens without dangerouslySetInnerHTML. */
function renderFormattedLine(line: string, lineKey: number) {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <div key={lineKey} className={line.startsWith("- ") ? "pl-2" : undefined}>
      {tokens.map((tok, i) => {
        if (tok.startsWith("**") && tok.endsWith("**")) {
          return (
            <strong key={i} className="font-bold">
              {tok.slice(2, -2)}
            </strong>
          );
        }
        if (tok.startsWith("`") && tok.endsWith("`")) {
          return (
            <code
              key={i}
              className="rounded bg-black/5 px-1 py-0.2 font-mono text-[11px]"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={i}>{tok}</React.Fragment>;
      })}
    </div>
  );
}

export function RovoDrawer() {
  const { rovoOpen, setRovoOpen, role, panelDemandOverride } = useParkTwin();
  const baseUid = useId().replace(/:/g, "");
  const [sessionSeq, setSessionSeq] = useState(1);
  const sessionId = `rovo-${baseUid}-${sessionSeq}`;

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      sender: "rovo",
      text: "Hi, I'm the **ParkTwin Parking Planner** (Rovo Agent). Ask me about closing a row, which bay type runs short, or testing a fix. Every figure I report comes directly from the ParkTwin simulation engine.",
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(2);

  if (!rovoOpen) return null;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = { id: nextIdRef.current++, sender: "user", text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await api.rovoChat(
        {
          session_id: sessionId,
          message: trimmed,
          demand_override: panelDemandOverride,
        },
        role
      );
      setMessages((prev) => [
        ...prev,
        { id: nextIdRef.current++, sender: "rovo", text: res.reply, error: res.error },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "The simulation action failed. No numbers can be reported.";
      setMessages((prev) => [
        ...prev,
        { id: nextIdRef.current++, sender: "rovo", text: msg, error: true },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  };

  const resetChat = async () => {
    try {
      await api.resetRovoSession(sessionId, role);
    } catch {
      // ignore
    }
    setSessionSeq((n) => n + 1);
    setMessages([
      {
        id: nextIdRef.current++,
        sender: "rovo",
        text: "Session cleared. Ask me what happens if we close a row on a planned date, or ask to find a bay.",
      },
    ]);
  };

  return (
    <aside
      aria-label="Rovo Parking Planner Chat"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white border-l border-[#DCDFE4] shadow-2xl flex flex-col"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#DCDFE4] bg-[#F7F8F9]">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#5E4DB2] text-white flex items-center justify-center">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#172B4D]">Rovo Parking Planner</div>
            <div className="text-[11px] text-[#44546F]">
              Engine-grounded answers only · Zero invented numbers
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={resetChat}
            title="Reset conversation"
            aria-label="Reset Rovo conversation"
            className="p-1.5 rounded-md text-[#44546F] hover:bg-[#EBECF0]"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setRovoOpen(false)}
            aria-label="Close Rovo Chat"
            className="p-1.5 rounded-md text-[#44546F] hover:bg-[#EBECF0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {panelDemandOverride && (
        <div className="px-4 py-1.5 bg-[#E9F2FF] border-b border-[#CCE0FF] text-[11px] text-[#0055CC] font-medium">
          Synced with active Work Item panel demand (seed {panelDemandOverride.seed},{" "}
          {panelDemandOverride.total_drivers} drivers).
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-2 ${m.sender === "user" ? "justify-end" : "justify-start"}`}
          >
            {m.sender === "rovo" && (
              <div className="w-7 h-7 rounded-full bg-[#F3F0FF] text-[#5E4DB2] flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4" aria-hidden="true" />
              </div>
            )}
            <div
              className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed space-y-1 ${
                m.sender === "user"
                  ? "bg-[#0C66E4] text-white"
                  : m.error
                  ? "bg-[#FFECEB] border border-[#F87168] text-[#AE2E24]"
                  : "bg-[#F7F8F9] border border-[#DCDFE4] text-[#172B4D]"
              }`}
            >
              {m.text.split("\n").map((line, idx) => renderFormattedLine(line, idx))}
            </div>
          </div>
        ))}
        {sending && (
          <div className="text-xs text-[#44546F] italic pl-9">
            Running ParkTwin simulation engine...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="px-4 py-2 border-t border-[#DCDFE4] bg-[#F7F8F9]">
        <div className="text-[11px] font-semibold text-[#44546F] mb-1.5">Try Journey D prompts:</div>
        <div className="flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              disabled={sending}
              onClick={() => void sendMessage(p)}
              className="rounded-full border border-[#DCDFE4] bg-white px-2.5 py-1 text-[11px] text-[#172B4D] hover:bg-[#E9F2FF] hover:border-[#0C66E4] transition"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-2 p-3 border-t border-[#DCDFE4] bg-white"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask ParkTwin Planner (e.g. close row C on Friday)..."
          className="flex-1 rounded-lg border border-[#DCDFE4] px-3 py-2 text-sm text-[#172B4D] bg-white"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="inline-flex items-center justify-center rounded-lg bg-[#0C66E4] px-3 py-2 text-white hover:bg-[#0055CC] disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
