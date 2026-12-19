export type ContainerHealth = "healthy" | "unhealthy" | "starting" | "none";

export interface ContainerStatus {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  health: ContainerHealth;
  created: number;
  networks: string[];
  autoUpdateEnabled: boolean;
}

export interface HostInfo {
  hostName: string;
  cpus: number;
  memTotalBytes: number;
  dockerVersion: string;
  os: string;
  containersRunning: number;
  containersTotal: number;
}

export interface ProbeResult {
  id: string;
  url: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}

export interface BackupFileStatus {
  db: string;
  filename: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface GitHubRunStatus {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  event: string;
  headSha: string;
  commitMessage: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface RemoteNodeStatus {
  id: string;
  name: string;
  tailscaleIp: string;
  online: boolean;
  error?: string;
  host: HostInfo | null;
  containers: ContainerStatus[];
}

export interface HomelabStatusResponse {
  generatedAt: string;
  domain: string;
  tailscaleIp: string;
  githubRepo: string;
  dockerAvailable: boolean;
  dockerError?: string;
  host: HostInfo | null;
  containers: ContainerStatus[];
  remoteNodes: RemoteNodeStatus[];
  probes: Record<string, ProbeResult>;
  backups: BackupFileStatus[];
  githubRuns: GitHubRunStatus[];
  githubFetchedAt: string | null;
  githubError?: string;
}
