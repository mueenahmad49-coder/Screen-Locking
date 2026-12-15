export type Glyph = "home" | "calendar" | "questions" | "monitor" | "results" | "history" | "review" | "person" | "logout" | "arrow" | "menu" | "shield" | "check" | "clock";

const paths: Record<Glyph, string> = {
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  calendar: "M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",
  questions: "M6 3h9l4 4v14H6z M15 3v5h4 M9 12h7 M9 16h7",
  monitor: "M3 4h18v13H3z M8 21h8 M12 17v4 M7 12l3-3 3 3 4-5",
  results: "M4 20h16 M7 17v-5 M12 17V7 M17 17V4",
  history: "M4 5v6h6 M4 11a8 8 0 1 1 2 7 M12 7v5l3 2",
  review: "M4 4h16v13H9l-5 4z M8 9h8 M8 13h5",
  person: "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-2a8 6 0 0 1 16 0v2",
  logout: "M10 4H4v16h6 M14 8l5 4-5 4 M9 12h10",
  arrow: "M4 12h15 M13 6l6 6-6 6",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  shield: "M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6",
  check: "M5 12l4 4L19 6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2",
};

export function UiIcon({ name, size = 21 }: { name: Glyph; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

export function Brand({ light = false }: { light?: boolean }) {
  return <span className={`pc-brand ${light ? "pc-brand-light" : ""}`}><span className="pc-mark"><UiIcon name="shield" size={24}/></span><span>Proctor<span className="pc-brand-accent">Contest</span><small>Assessment platform</small></span></span>;
}

