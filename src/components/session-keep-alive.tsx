"use client";
import { useEffect } from "react";

const CHECK_MS = 60 * 60 * 1000;
/** Verlängert die Anmeldung bei Nutzung. Ob eine Verlängerung fällig ist (höchstens einmal je Tag), entscheidet der Server. */
export function SessionKeepAlive() {
  useEffect(() => {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < CHECK_MS) return;
      last = Date.now();
      void fetch("/api/auth/get-session", { method: "POST", cache: "no-store" }).catch(() => { /* Nächste Prüfung folgt. */ });
    };
    check();
    const timer = window.setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);
  return null;
}
