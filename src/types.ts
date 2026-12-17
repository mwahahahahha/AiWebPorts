export interface FrameRow {
  number: number;
  columns: string[];
  bg: number;
  fg: number;
  marked: boolean;
  ignored: boolean;
  comments: string[];
}

export interface FramesResult {
  frames: FrameRow[];
  matched: number;
}

export interface LoadSummary {
  filename: string;
  file_type: string;
  file_length: number;
  file_encap_type: string;
  packet_count: number;
  start_time: number;
  stop_time: number;
  elapsed_time: number;
}

export interface LoadResult {
  code: number;
  error: string;
  summary: LoadSummary;
}

export type TreeNodeType = '' | 'proto' | 'url' | 'framenum';

export interface TreeNode {
  label: string;
  filter: string;
  start: number;
  length: number;
  data_source_idx: number;
  type: TreeNodeType;
  url?: string;
  fnum?: number;
  tree: TreeNode[];
}

export interface DataSource {
  name: string;
  data: string;
}

export interface FrameDetail {
  number: number;
  comments: string[];
  data_sources: DataSource[];
  tree: TreeNode[];
  follow: [string, string][];
}

export interface FollowPayload {
  number: number;
  server: number;
  data: string;
}

export interface FollowResult {
  shost: string;
  sport: string;
  sbytes: number;
  chost: string;
  cport: string;
  cbytes: number;
  payloads: FollowPayload[];
}

export interface Conversation {
  saddr: string;
  daddr: string;
  sport: string;
  dport: string;
  txf: number;
  txb: number;
  rxf: number;
  rxb: number;
  start: number;
  stop: number;
  filter: string;
  tx_bytes_total: number;
  tx_frames_total: number;
  rx_bytes_total: number;
  rx_frames_total: number;
  filtered: boolean;
  conv_id: number;
  start_abs_time: number;
}

export interface Host {
  host: string;
  port: string;
  txf: number;
  txb: number;
  rxf: number;
  rxb: number;
  filter: string;
  tx_bytes_total: number;
  tx_frames_total: number;
  rx_bytes_total: number;
  rx_frames_total: number;
  filtered: boolean;
}

export interface ExportObject {
  hostname: string;
  pkt: number;
  type: string;
  filename: string;
  _download: string;
  len: number;
}

export interface TapValue {
  type: string;
  tap: string;
  proto: string;
  convs?: Conversation[];
  hosts?: Host[];
  objects?: ExportObject[];
  geoip?: boolean;
}

export interface TapResult {
  error: string;
  taps: TapValue[];
}

export interface IoGraphResult {
  error: string;
  iograph: { items: number[] }[];
}

export interface CompleteField {
  field: string;
  type: string;
  name: string;
}

export interface ProtocolInfo {
  id: number;
  name: string;
  long_name: string;
  enabled: boolean;
  enabled_by_default: boolean;
  can_toggle: boolean;
}

export interface PrefModule {
  name: string;
  title: string;
  description: string;
  submodules: PrefModule[];
}

export interface PrefEnumOption {
  name: string;
  description: string;
  value: number;
  selected: boolean;
}

export interface Pref {
  name: string;
  title: string;
  description: string;
  type: number;
  uint_value: number;
  uint_base_value: number;
  bool_value: boolean;
  string_value: string;
  range_value: string;
  enum_value: PrefEnumOption[];
}

export interface DownloadResult {
  error: string;
  download: { file: string; mime: string; data: string };
}

export interface SelectedField {
  node: TreeNode;
  path: string;
}

export interface FindRequest {
  kind: 'hex' | 'string' | 'regex';
  pattern: string;
  scope: 'list' | 'details' | 'bytes';
  caseSensitive: boolean;
  from: number;
  direction: 1 | -1;
}

export interface FindResponse {
  found: number | null;
  wrapped: boolean;
  packetsSearched: number;
}
