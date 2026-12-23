export type OpenFileKind =
  | 'unixSocket'
  | 'pipe'
  | 'regularFile'
  | 'folder'
  | 'nullDevice'
  | 'other';

export interface OpenFile {
  pid: number;
  fd: number;
  kind: OpenFileKind;
  name: string;
}

export interface ProcessInspector {
  openFiles(pids: readonly number[], lastFd: number): Promise<OpenFile[]>;
  mainThreadCall(pid: number): Promise<string | null>;
  pipeMetByGrep(pid: number): Promise<string | null>;
}
