import { create } from "zustand";

interface ThemeState {
  dark: boolean;
  toggle: () => void;
}

const THEME_KEY = "frida-web-theme";

function getInitialTheme(): boolean {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return saved !== "light";
  } catch {
    // localStorage may be unavailable in sandboxed frames.
  }
  // Frida Web opens in the dark Frida theme by default.
  return true;
}

if (typeof document !== "undefined") {
  document.documentElement.classList.toggle("dark", getInitialTheme());
}

export const useThemeStore = create<ThemeState>((set) => ({
  dark: getInitialTheme(),
  toggle: () =>
    set((state) => {
      const next = !state.dark;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem(THEME_KEY, next ? "dark" : "light");
      } catch {
        // ignore storage failures
      }
      return { dark: next };
    }),
}));
