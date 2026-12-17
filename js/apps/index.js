// App registry: maps app ids to mount functions.
import { mountExplorer } from './explorer.js';
import { mountSettings } from './settings.js';
import { mountNotepad } from './notepad.js';
import { mountPhotos } from './photos.js';
import { mountCalculator } from './calculator.js';
import { mountTerminal } from './terminal.js';
import { mountEdge } from './edge.js';
import { mountStore } from './store.js';
import { mountPaint } from './paint.js';
import { mountClock } from './clock.js';
import { mountCopilot } from './copilot.js';
import { mountWord, mountExcel, mountPowerPoint, mountOutlook, mountOneNote } from './office.js';
import { mountXbox, mountSolitaire, mountLinkedIn, mountGetStarted } from './extras.js';
import { mountRetDec, mountRizin, mountAngr, mountGhidra, mountMindustry, mountFrida, mountBinwalk, mountWireshark, mountBranchApp, mountIlspy } from './branch.js';

const MOUNTS = {
  explorer: mountExplorer,
  settings: mountSettings,
  notepad: mountNotepad,
  photos: mountPhotos,
  calculator: mountCalculator,
  terminal: mountTerminal,
  edge: mountEdge,
  store: mountStore,
  paint: mountPaint,
  clock: mountClock,
  copilot: mountCopilot,
  word: mountWord,
  excel: mountExcel,
  powerpoint: mountPowerPoint,
  outlook: mountOutlook,
  onenote: mountOneNote,
  xbox: mountXbox,
  solitaire: mountSolitaire,
  linkedin: mountLinkedIn,
  getstarted: mountGetStarted,
  retdec: mountRetDec,
  rizin: mountRizin,
  angr: mountAngr,
  ghidra: mountGhidra,
  mindustry: mountMindustry,
  frida: mountFrida,
  binwalk: mountBinwalk,
  wireshark: mountWireshark,
  jadx: ctx => mountBranchApp(ctx, 'jadx'),
  ilspy: mountIlspy,
};

export async function mountApp(appId, ctx) {
  const fn = MOUNTS[appId];
  if (!fn) return {};
  return fn(ctx);
}
