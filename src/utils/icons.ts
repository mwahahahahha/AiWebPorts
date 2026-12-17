// Original Wireshark SVG icons (copied unmodified from wireshark/wireshark
// resources/svg_icons) live in public/icons/ws. Relative base URL keeps them
// reachable when the static app is mounted under a sub-path.
export function iconUrl(name: string): string {
  return `${import.meta.env.BASE_URL}icons/ws/${name}.svg`;
}

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
}
