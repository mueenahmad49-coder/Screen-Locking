"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "light" | "dark" | "system";
const storageKey = "proctorcontest.theme";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

function validTheme(value: unknown): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.pcTheme = dark ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("system");

  useEffect(() => {
    let preference: Theme = "system";
    try { preference = validTheme(localStorage.getItem(storageKey)); } catch {}
    updateTheme(preference);
    applyTheme(preference);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function syncSystem() { applyTheme(preference); }
    function syncStorage(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      preference = validTheme(event.newValue);
      updateTheme(preference);
      applyTheme(preference);
    }
    function syncPreference(event: Event) {
      preference = validTheme((event as CustomEvent).detail);
      applyTheme(preference);
    }
    media.addEventListener("change", syncSystem);
    window.addEventListener("storage", syncStorage);
    window.addEventListener("pc-theme-change", syncPreference);
    return () => {
      media.removeEventListener("change", syncSystem);
      window.removeEventListener("storage", syncStorage);
      window.removeEventListener("pc-theme-change", syncPreference);
    };
  }, []);

  function setTheme(next: Theme) {
    updateTheme(next);
    try { localStorage.setItem(storageKey, next); } catch {}
    applyTheme(next);
    window.dispatchEvent(new CustomEvent("pc-theme-change", { detail: next }));
  }

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeSwitch() {
  const context = useContext(ThemeContext);
  if (!context) return null;
  const { theme, setTheme } = context;
  return <label className="pc-theme-switch" title="Choose your appearance">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {theme === "dark" ? <path d="M20.8 14.3A9 9 0 0 1 9.7 3.2a9 9 0 1 0 11.1 11.1Z"/> : theme === "light" ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></> : <path d="M3 4h18v13H3zM8 21h8m-4-4v4"/>}
    </svg>
    <select aria-label="Appearance theme" value={theme} onChange={event => setTheme(validTheme(event.target.value))}>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="system">System</option>
    </select>
  </label>;
}
