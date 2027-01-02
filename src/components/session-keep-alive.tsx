"use client";
import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { rememberReturnPath } from "@/lib/login-return";

const CHECK_MS = 10 * 60_000, MIN_GAP_MS = 60_000;
/**
 * Verlängert die Anmeldung bei Nutzung und führt zur Anmeldung, sobald sie nicht mehr gilt.
 * Ob eine Verlängerung fällig ist (höchstens einmal je Tag), entscheidet der Server.
 */
export function SessionKeepAlive() {
  const pathname = usePathname();
  const last = useRef(0), left = useRef(false);
  const check = useCallback(async () => {
    if (document.visibilityState !== "visible" || Date.now() - last.current < MIN_GAP_MS) return;
    last.current = Date.now();
    try {
      const response = await fetch("/api/auth/get-session", { method: "POST", cache: "no-store" });
      // Nur die eindeutige Antwort „keine Sitzung“ zählt; Störung, Neustart oder Wartungsseite melden niemanden ab.
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
      if (await response.json() !== null) { left.current = false; return; }
      // Vollständiger Seitenwechsel, damit die Warnung vor ungespeicherten Änderungen greift. Wer bleibt, wird nicht erneut gefragt.
      if (left.current) return;
      left.current = true;
      window.location.assign("/login");
    } catch { /* Nächste Prüfung folgt. */ }
  }, []);
  useEffect(() => { rememberReturnPath(); void check(); }, [pathname, check]);
  useEffect(() => {
    const due = () => void check(), timer = window.setInterval(due, CHECK_MS);
    document.addEventListener("visibilitychange", due);
    // Auch Reiter (#…) und Filter (?…) der Seite merken, bevor ein Neuladen zur Anmeldung führt.
    window.addEventListener("pagehide", rememberReturnPath);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", due); window.removeEventListener("pagehide", rememberReturnPath); };
  }, [check]);
  return null;
}
