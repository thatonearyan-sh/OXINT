"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface HumanProof {
  mode: "turnstile" | "challenge";
  turnstileToken?: string;
  challengeToken?: string;
  challengeAnswer?: string;
}

interface HumanCheckProps {
  siteKey?: string;
  action?: string;
  resetSignal?: number;
  onProofChange: (proof: HumanProof | null) => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export function HumanCheck({
  siteKey = "",
  action = "register",
  resetSignal = 0,
  onProofChange,
}: HumanCheckProps) {
  const [mode, setMode] = useState<"loading" | "turnstile" | "challenge">(
    siteKey ? "turnstile" : "loading"
  );
  const [resolvedSiteKey, setResolvedSiteKey] = useState(siteKey);
  const [prompt, setPrompt] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [answer, setAnswer] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  const loadChallenge = useCallback(async () => {
    onProofChange(null);
    setAnswer("");
    try {
      const res = await fetch("/api/captcha", { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: "turnstile" | "challenge";
        siteKey?: string;
        prompt?: string;
        challengeToken?: string;
      };
      if (!data?.ok) return;
      if (data.mode === "turnstile" && data.siteKey) {
        setResolvedSiteKey(data.siteKey);
        setMode("turnstile");
      } else if (data.prompt && data.challengeToken) {
        setPrompt(data.prompt);
        setChallengeToken(data.challengeToken);
        setMode("challenge");
      }
    } catch {
      // ignore transient error
    }
  }, [onProofChange]);

  useEffect(() => {
    if (siteKey) {
      setResolvedSiteKey(siteKey);
      setMode("turnstile");
    } else {
      void loadChallenge();
    }
  }, [siteKey, loadChallenge]);

  // Reset on parent signal after failed submit
  useEffect(() => {
    if (resetSignal === 0) return;
    if (mode === "turnstile" && widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      onProofChange(null);
    } else if (mode === "challenge") {
      void loadChallenge();
    }
  }, [resetSignal, mode, loadChallenge, onProofChange]);

  // Render Cloudflare Turnstile when siteKey is active
  useEffect(() => {
    if (mode !== "turnstile" || !resolvedSiteKey || !containerRef.current) return;

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: resolvedSiteKey,
        action,
        theme: "light",
        callback: (token: string) => onProofChange({ mode: "turnstile", turnstileToken: token }),
        "expired-callback": () => onProofChange(null),
        "error-callback": () => onProofChange(null),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[data-oxint-turnstile="1"]'
      );
      if (existingScript) {
        existingScript.addEventListener("load", renderWidget, { once: true });
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.oxintTurnstile = "1";
        script.addEventListener("load", renderWidget, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [mode, resolvedSiteKey, action, onProofChange]);

  if (mode === "loading") {
    return (
      <div
        style={{
          padding: "0.7rem 0.85rem",
          borderRadius: "0.55rem",
          border: "1px solid var(--border-paper)",
          backgroundColor: "var(--paper)",
          fontSize: "0.8rem",
          color: "var(--slate-muted)",
        }}
      >
        Loading human verification...
      </div>
    );
  }

  if (mode === "turnstile") {
    return (
      <div style={{ display: "grid", gap: "0.35rem" }}>
        <span style={{ fontSize: "0.76rem", fontWeight: 700 }}>
          Confirm you are not a robot
        </span>
        <div ref={containerRef} />
      </div>
    );
  }

  return (
    <div
      style={{
        padding: "0.75rem 0.9rem",
        borderRadius: "0.6rem",
        border: "1px solid var(--border-paper)",
        backgroundColor: "var(--paper)",
        display: "grid",
        gap: "0.45rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <label
          htmlFor="oxint-human-answer"
          style={{ fontSize: "0.78rem", fontWeight: 700 }}
        >
          Confirm you are not a robot: <span className="font-mono" style={{ color: "var(--pine)" }}>{prompt}</span>
        </label>
        <button
          type="button"
          className="paper-btn"
          style={{ fontSize: "0.7rem", padding: "0.18rem 0.5rem" }}
          onClick={() => void loadChallenge()}
        >
          New Check
        </button>
      </div>
      <input
        id="oxint-human-answer"
        type="text"
        inputMode="numeric"
        className="ivory-input font-mono"
        placeholder="Enter answer"
        value={answer}
        onChange={(e) => {
          const val = e.target.value;
          setAnswer(val);
          if (val.trim()) {
            onProofChange({
              mode: "challenge",
              challengeToken,
              challengeAnswer: val.trim(),
            });
          } else {
            onProofChange(null);
          }
        }}
      />
    </div>
  );
}
