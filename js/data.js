// App catalog, glyph codes and Windows 11 defaults.

export const G = {
  menu: '\uE700', wifi: '\uE701', bluetooth: '\uE702', devices: '\uE703', network: '\uE704',
  shield: '\uE705', brightness: '\uE706', pin: '\uE707', moon: '\uE708', airplane: '\uE709',
  quickNote: '\uE70B', recent: '\uE70C', chevronDown: '\uE70D', chevronUp: '\uE70E', edit: '\uE70F',
  add: '\uE710', close: '\uE711', more: '\uE712', settings: '\uE713', video: '\uE714', mail: '\uE715',
  people: '\uE716', phone: '\uE717', pin2: '\uE718', bag: '\uE719', link: '\uE71B', filter: '\uE71C',
  list: '\uE71D', search: '\uE721', camera: '\uE722', attach: '\uE723', send: '\uE724', sendFill: '\uE725',
  accessibility: '\uE726', security: '\uE727', pen: '\uE728', star: '\uE729', back: '\uE72A', forward: '\uE72B',
  refresh: '\uE72C', openExternal: '\uE72D', lock: '\uE72E', starFill: '\uE735', check: '\uE73E',
  up: '\uE74A', down: '\uE74B', upload: '\uE752', cloud: '\uE753', volume: '\uE767', play: '\uE768',
  pause: '\uE769', chevronLeft: '\uE76B', chevronRight: '\uE76C', display: '\uE770', brush: '\uE771',
  globe: '\uE774', person: '\uE77B', paste: '\uE77F', calendar: '\uE787', warning: '\uE7BA',
  power: '\uE7E8', file: '\uE8A5', folder: '\uE8B7', closeSmall: '\uE8BB', chat: '\uE8BD', cut: '\uE8C6',
  copy: '\uE8C8', sort: '\uE8CB', rename: '\uE8AC', library: '\uE8F1', wrench: '\uE90F', info: '\uE946',
  minimize: '\uE921', maximize: '\uE922', restore: '\uE923', bell: '\uEA8F', home: '\uE80F', quick: '\uE70A',
  ethernet: '\uE968', checkedBox: '\uE73A', checkbox: '\uE739', mute: '\uE74F', save: '\uE74E', delete: '\uE74D',
  game: '\uE7FC', time: '\uE917', clock: '\uE916', language: '\uE774', keyboard: '\uE765', search2: '\uE71E',
  share: '\uE72D', views: '\uE8A9', gallery: '\uE7F4', lock2: '\uE72E', download: '\uE896', zoomIn: '\uE8A3',
  zoomOut: '\uE71F', rotate: '\uE7AD', undo: '\uE7A7', redo: '\uE7A6', world: '\uE909', stopwatch: '\uE916',
  timer: '\uE916', alarm: '\uE7BA', camera2: '\uE722', microphone: '\uE720', send2: '\uE724', sidebar: '\uE8A0',
  newFolder: '\uE8F4', filter2: '\uE71C', info2: '\uE946', shield2: '\uE727', privacy: '\uE72E',
};

export const WALLPAPERS = [
  { id: 'bloom-light', name: 'Bloom', label: 'Windows 11 Bloom', file: 'assets/wallpapers/bloom-light.jpg', thumb: 'assets/wallpapers/bloom-light.jpg', mode: 'light' },
  { id: 'bloom-dark', name: 'Bloom Dark', label: 'Bloom (Dark)', file: 'assets/wallpapers/bloom-dark.jpg', thumb: 'assets/wallpapers/bloom-dark.jpg', mode: 'dark' },
  { id: 'spotlight', name: 'Spotlight', label: 'Windows Spotlight', file: 'assets/wallpapers/spotlight.jpg', thumb: 'assets/wallpapers/spotlight.jpg', mode: 'auto' },
];

export const ACCENTS = [
  { name: 'Windows blue', value: '#0078d4' },
  { name: 'Teal', value: '#038387' },
  { name: 'Green', value: '#107c10' },
  { name: 'Purple', value: '#8764b8' },
  { name: 'Pink', value: '#c239b3' },
  { name: 'Red', value: '#d13438' },
  { name: 'Orange', value: '#ca5010' },
  { name: 'Graphite', value: '#69797e' },
  { name: 'Gold', value: '#986f0b' },
  { name: 'Blue gray', value: '#4a6b8a' },
];

const ic = name => `assets/icons/${name}.png`;

export const APPS = {
  edge: {
    name: 'Microsoft Edge', icon: ic('applications-edge'), w: 1120, h: 720, minW: 700, minH: 460,
    category: 'Other', desc: 'Browse the web', keywords: 'browser internet web microsoft edge',
  },
  word: {
    name: 'Word', icon: ic('applications-word'), w: 1060, h: 720, minW: 760, minH: 500,
    category: 'Productivity', desc: 'Rich text documents', keywords: 'document writing docx microsoft word',
  },
  excel: {
    name: 'Excel', icon: ic('applications-excel'), w: 1100, h: 720, minW: 780, minH: 500,
    category: 'Productivity', desc: 'Spreadsheets', keywords: 'spreadsheet cells csv xlsx microsoft excel',
  },
  powerpoint: {
    name: 'PowerPoint', icon: ic('applications-powerpoint'), w: 1080, h: 720, minW: 760, minH: 500,
    category: 'Productivity', desc: 'Slideshow presentations', keywords: 'slides presentation pptx microsoft powerpoint',
  },
  outlook: {
    name: 'Outlook', icon: ic('applications-outlook'), w: 1100, h: 720, minW: 780, minH: 500,
    category: 'Productivity', desc: 'Mail and calendar', keywords: 'email mail inbox microsoft outlook',
  },
  onenote: {
    name: 'OneNote', icon: ic('applications-onenote'), w: 1020, h: 700, minW: 740, minH: 500,
    category: 'Productivity', desc: 'Digital notebook', keywords: 'notes notebook microsoft onenote',
  },
  store: {
    name: 'Microsoft Store', icon: ic('applications-store3'), w: 1060, h: 720, minW: 780, minH: 520,
    category: 'Other', desc: 'Apps, games and more', keywords: 'store apps download install shop',
  },
  explorer: {
    name: 'File Explorer', icon: ic('folders-explorer2'), w: 1080, h: 690, minW: 780, minH: 480,
    category: 'Utilities & Tools', desc: 'Manage your files', keywords: 'files folders documents explorer this pc', multi: true,
  },
  settings: {
    name: 'Settings', icon: ic('applications-settings'), w: 1080, h: 720, minW: 840, minH: 580,
    category: 'Utilities & Tools', desc: 'PC settings', keywords: 'settings system personalization accounts display network', multi: true,
  },
  photos: {
    name: 'Photos', icon: ic('applications-photos'), w: 1000, h: 690, minW: 700, minH: 480,
    category: 'Creativity', desc: 'View and manage photos', keywords: 'photos images pictures gallery viewer',
  },
  xbox: {
    name: 'Xbox', icon: 'assets/icons/app-xbox.svg', w: 1020, h: 690, minW: 740, minH: 500,
    category: 'Entertainment', desc: 'Games and Game Pass', keywords: 'xbox games play cloud gaming',
  },
  solitaire: {
    name: 'Solitaire & Casual Games', icon: ic('applications-solitaire'), w: 1000, h: 690, minW: 740, minH: 520,
    category: 'Entertainment', desc: 'Classic card and puzzle games', keywords: 'solitaire games cards casual spider freecell',
  },
  paint: {
    name: 'Paint', icon: ic('applications-paint'), w: 1080, h: 720, minW: 760, minH: 520,
    category: 'Creativity', desc: 'Draw and edit pictures', keywords: 'paint draw brush canvas image ms paint',
  },
  clock: {
    name: 'Clock', icon: 'assets/icons/app-clock.svg', w: 900, h: 630, minW: 680, minH: 480,
    category: 'Utilities & Tools', desc: 'Alarms, timer and stopwatch', keywords: 'clock alarm timer stopwatch world time',
  },
  calculator: {
    name: 'Calculator', icon: ic('applications-calculator'), w: 356, h: 600, minW: 320, minH: 520,
    category: 'Utilities & Tools', desc: 'Standard calculator', keywords: 'calculator math numbers calculate',
  },
  notepad: {
    name: 'Notepad', icon: ic('applications-notepad'), w: 960, h: 650, minW: 640, minH: 420,
    category: 'Productivity', desc: 'Plain text editor', keywords: 'notepad text editor txt notes',
  },
  terminal: {
    name: 'Terminal', icon: ic('applications-terminal'), w: 920, h: 580, minW: 620, minH: 380,
    category: 'Utilities & Tools', desc: 'Command line', keywords: 'terminal powershell cmd command prompt console',
  },
  copilot: {
    name: 'Copilot', icon: 'assets/icons/app-copilot.svg', w: 440, h: 700, minW: 380, minH: 480,
    category: 'Other', desc: 'Your AI companion', keywords: 'copilot ai assistant chat bing',
  },
  linkedin: {
    name: 'LinkedIn', icon: 'assets/icons/app-linkedin.svg', w: 980, h: 680, minW: 720, minH: 500,
    category: 'Other', desc: 'Professional network', keywords: 'linkedin jobs network feed social',
  },
  getstarted: {
    name: 'Get Started', icon: ic('applications-tips'), w: 860, h: 640, minW: 640, minH: 480,
    category: 'Other', desc: 'Tips for Windows 11', keywords: 'get started tips welcome help', hidden: true,
  },
  retdec: {
    name: 'RetDec', icon: 'assets/icons/app-retdec.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Decompile binaries in the browser', keywords: 'retdec decompiler reverse engineering github branch wasm binary',
  },
  rizin: {
    name: 'Rizin', icon: 'assets/icons/app-rizin.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Reverse engineering with Rizin', keywords: 'rizin rzweb reverse engineering disassembly github branch',
  },
  angr: {
    name: 'angr', icon: 'assets/icons/app-angr.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Binary analysis platform', keywords: 'angr binary analysis symbolic execution decompiler github branch',
  },
  ghidra: {
    name: 'Ghidra', icon: 'assets/icons/app-ghidra.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Software reverse engineering suite', keywords: 'ghidra reverse engineering java suite github branch',
  },
  mindustry: {
    name: 'Mindustry', icon: 'assets/icons/app-mindustry.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Factory tower-defense RTS game', keywords: 'mindustry game rts factory tower defense github branch',
  },
  frida: {
    name: 'Frida', icon: 'assets/icons/app-frida.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Dynamic instrumentation toolkit in the browser', keywords: 'frida dynamic instrumentation hooking reverse engineering security frida-server cli repl github branch',
  },
  binwalk: {
    name: 'Binwalk', icon: 'assets/icons/app-binwalk.svg', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Firmware analysis and extraction in the browser', keywords: 'binwalk firmware analysis extraction reverse engineering gzip romfs squashfs entropy wasm github branch',
  },
  wireshark: {
    name: 'Wireshark', icon: 'assets/icons/app-wireshark.png', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Network protocol analyzer', keywords: 'wireshark network packet capture pcap analyzer protocol sniffer dissector display filter github branch',
  },
  jadx: {
    name: 'JADX', icon: 'assets/icons/app-jadx.webp', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: 'Dex to Java decompiler in the browser', keywords: 'jadx dex apk java decompiler android reverse engineering smali github branch cheerpj',
  },
  ilspy: {
    name: 'ILSpy', icon: 'assets/icons/app-ilspy.png', w: 1180, h: 740, minW: 780, minH: 520,
    category: 'GitHub Apps', desc: '.NET assembly browser and decompiler', keywords: 'ilspy .net dotnet assembly decompiler dll c# il metadata browser reverse engineering wasm github branch',
  },
};

export const PINNED_START = ['edge', 'word', 'excel', 'powerpoint', 'outlook', 'onenote', 'store', 'explorer', 'settings', 'photos', 'xbox', 'solitaire', 'paint', 'clock', 'calculator', 'notepad'];
export const PINNED_TASKBAR = ['explorer', 'edge', 'store', 'notepad', 'paint'];

export const START_CATEGORIES = [
  { name: 'Productivity', apps: ['word', 'excel', 'powerpoint', 'outlook', 'onenote', 'notepad'] },
  { name: 'Utilities & Tools', apps: ['settings', 'explorer', 'calculator', 'clock', 'terminal'] },
  { name: 'Creativity', apps: ['photos', 'paint'] },
  { name: 'Entertainment', apps: ['solitaire', 'xbox'] },
  { name: 'Other', apps: ['edge', 'store', 'copilot', 'linkedin', 'getstarted'] },
  { name: 'GitHub Apps', apps: ['ilspy', 'wireshark', 'frida', 'retdec', 'rizin', 'angr', 'ghidra', 'mindustry', 'binwalk', 'jadx'] },
];

export const ALL_APPS = Object.entries(APPS).filter(([, a]) => !a.hidden).map(([id, a]) => ({ id, ...a })).sort((a, b) => a.name.localeCompare(b.name));

export function appMeta(id) {
  return APPS[id] || { name: id, icon: ic('applications-run'), w: 800, h: 560, minW: 480, minH: 360, category: 'Other', desc: '' };
}

// File-type associations for VFS icons and Open With.
export const DOC_KINDS = {
  word: { ext: 'docx', name: 'Microsoft Word Document', icon: 'applications-word' },
  excel: { ext: 'csv', name: 'CSV File', icon: 'applications-excel' },
  powerpoint: { ext: 'pptx', name: 'Microsoft PowerPoint Presentation', icon: 'applications-powerpoint' },
  onenote: { ext: 'one', name: 'OneNote Notebook', icon: 'applications-onenote' },
};

export const NEWS = [
  { title: 'Windows 11 gets a refreshed Start menu with new views', source: 'Windows Blog', time: '2h', color: '#0b5cab', tag: 'Technology' },
  { title: 'Fluent design: how Mica and Acrylic make windows feel alive', source: 'Design Central', time: '4h', color: '#3a5f9f', tag: 'Design' },
  { title: '10 keyboard shortcuts that make you faster in File Explorer', source: 'PC Daily', time: '6h', color: '#1c7c6b', tag: 'Tips' },
  { title: 'The story behind the Bloom wallpaper', source: 'Six N. Five', time: '1d', color: '#5b54c4', tag: 'Culture' },
  { title: 'Cloud PC: what changes when Windows moves to the browser', source: 'The Verge', time: '1d', color: '#b0472f', tag: 'Features' },
];

export const STORE_APPS = [
  { id: 'whatsapp', name: 'WhatsApp', category: 'Social', rating: 4.4, price: 'Free', bg: 'linear-gradient(135deg,#25d366,#0c8a45)', glyph: 'W', desc: 'Simple, reliable, private messaging' },
  { id: 'spotify', name: 'Spotify', category: 'Music', rating: 4.5, price: 'Free', bg: 'linear-gradient(135deg,#1ed760,#0b6b2f)', glyph: 'S', desc: 'Music for everyone' },
  { id: 'netflix', name: 'Netflix', category: 'Entertainment', rating: 4.6, price: 'Free', bg: 'linear-gradient(135deg,#2b0b0b,#b20710)', glyph: 'N', desc: 'Watch TV shows and movies' },
  { id: 'discord', name: 'Discord', category: 'Social', rating: 4.5, price: 'Free', bg: 'linear-gradient(135deg,#7b8cff,#5865f2)', glyph: 'D', desc: 'Group chat that is all fun and games' },
  { id: 'vlc', name: 'VLC Media Player', category: 'Multimedia', rating: 4.6, price: 'Free', bg: 'linear-gradient(135deg,#ff8f1f,#c94c00)', glyph: '▶', desc: 'Play any media file' },
  { id: 'notion', name: 'Notion', category: 'Productivity', rating: 4.4, price: 'Free', bg: 'linear-gradient(135deg,#f7f7f5,#d8d8d2)', glyph: 'N', desc: 'Notes, docs, wikis and projects' },
  { id: 'canva', name: 'Canva', category: 'Design', rating: 4.6, price: 'Free', bg: 'linear-gradient(135deg,#00c4cc,#7d2ae8)', glyph: 'C', desc: 'Design anything, publish anywhere' },
  { id: 'dropbox', name: 'Dropbox', category: 'Productivity', rating: 4.2, price: 'Free', bg: 'linear-gradient(135deg,#3d9bff,#0061ff)', glyph: 'D', desc: 'Keep files safe and in sync' },
  { id: 'firefox', name: 'Firefox', category: 'Browser', rating: 4.4, price: 'Free', bg: 'linear-gradient(135deg,#ff9640,#e5432d 55%,#7a2be2)', glyph: 'F', desc: 'Fast, private browser' },
  { id: 'minesweeper', name: 'Minesweeper', category: 'Games', rating: 4.3, price: 'Free', bg: 'linear-gradient(135deg,#90a4c4,#4c6a92)', glyph: '✹', desc: 'The classic puzzle game' },
  { id: 'todo', name: 'Microsoft To Do', category: 'Productivity', rating: 4.5, price: 'Free', bg: 'linear-gradient(135deg,#3b7cff,#143f9e)', glyph: '✓', desc: 'Plan your day and manage tasks' },
  { id: 'whiteboard', name: 'Microsoft Whiteboard', category: 'Creativity', rating: 4.3, price: 'Free', bg: 'linear-gradient(135deg,#f6b73c,#e2672a)', glyph: '✎', desc: 'Freeform canvas for teams' },
];
