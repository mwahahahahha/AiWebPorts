import { create } from "zustand";
import { getItem, setItem } from "@/lib/storage.ts";

export type Activity = "scripts" | "settings" | "modules" | "memory" | "search" | "bookmarks" | "monitors" | "crashes" | "stalker" | "interceptor";
export type ViewMode = "ide" | "terminal";

interface LayoutState {
  activeActivity: Activity;
  viewMode: ViewMode;
  sidePanelVisible: boolean;
  sidePanelWidth: number;
  bottomPanelVisible: boolean;
  commandPaletteOpen: boolean;
  connectionDialogOpen: boolean;
  processPickerOpen: boolean;
  aboutOpen: boolean;
  welcomeOpen: boolean;
  templateBrowserOpen: boolean;
  serverInfoOpen: boolean;
  setActiveActivity: (activity: Activity) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleActivity: (activity: Activity) => void;
  setSidePanelVisible: (v: boolean) => void;
  setSidePanelWidth: (w: number) => void;
  setBottomPanelVisible: (v: boolean) => void;
  toggleSidePanel: () => void;
  toggleBottomPanel: () => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setConnectionDialogOpen: (v: boolean) => void;
  setProcessPickerOpen: (v: boolean) => void;
  setAboutOpen: (v: boolean) => void;
  setWelcomeOpen: (v: boolean) => void;
  setTemplateBrowserOpen: (v: boolean) => void;
  setServerInfoOpen: (v: boolean) => void;
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  activeActivity: "scripts",
  viewMode: getItem<ViewMode>("frida-web-view-mode", "ide"),
  sidePanelVisible: getItem("frida-web-side-panel-visible", false),
  sidePanelWidth: getItem("frida-web-side-panel-width", 300),
  bottomPanelVisible: getItem("frida-web-bottom-panel-visible", true),
  commandPaletteOpen: false,
  connectionDialogOpen: false,
  processPickerOpen: false,
  aboutOpen: false,
  // The integrated app opens straight into the live Browser Lab session.
  welcomeOpen: getItem("frida-web-welcome-open", false),
  templateBrowserOpen: false,
  serverInfoOpen: false,

  setActiveActivity: (activeActivity) => set({ activeActivity }),

  setViewMode: (viewMode) => {
    set({ viewMode });
    setItem("frida-web-view-mode", viewMode);
  },

  toggleActivity: (activity) => {
    const { activeActivity, sidePanelVisible } = get();
    if (activeActivity === activity && sidePanelVisible) {
      set({ sidePanelVisible: false });
      setItem("frida-web-side-panel-visible", false);
    } else {
      set({ activeActivity: activity, sidePanelVisible: true });
      setItem("frida-web-side-panel-visible", true);
    }
  },

  setSidePanelVisible: (sidePanelVisible) => {
    set({ sidePanelVisible });
    setItem("frida-web-side-panel-visible", sidePanelVisible);
  },

  setSidePanelWidth: (sidePanelWidth) => {
    set({ sidePanelWidth });
    setItem("frida-web-side-panel-width", sidePanelWidth);
  },

  setBottomPanelVisible: (bottomPanelVisible) => {
    set({ bottomPanelVisible });
    setItem("frida-web-bottom-panel-visible", bottomPanelVisible);
  },

  toggleSidePanel: () => {
    const next = !get().sidePanelVisible;
    set({ sidePanelVisible: next });
    setItem("frida-web-side-panel-visible", next);
  },

  toggleBottomPanel: () => {
    const next = !get().bottomPanelVisible;
    set({ bottomPanelVisible: next });
    setItem("frida-web-bottom-panel-visible", next);
  },

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setConnectionDialogOpen: (connectionDialogOpen) =>
    set({ connectionDialogOpen }),
  setProcessPickerOpen: (processPickerOpen) => set({ processPickerOpen }),
  setAboutOpen: (aboutOpen) => set({ aboutOpen }),
  setTemplateBrowserOpen: (templateBrowserOpen) => set({ templateBrowserOpen }),
  setWelcomeOpen: (welcomeOpen) => {
    set({ welcomeOpen });
    setItem("frida-web-welcome-open", welcomeOpen);
  },
  setServerInfoOpen: (serverInfoOpen) => set({ serverInfoOpen }),
}));
