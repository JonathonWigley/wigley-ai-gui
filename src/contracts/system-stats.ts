// One process in a `SystemSample`.
export interface ProcessSample {
  pid: number;
  ppid: number;
  name: string; // the executable's name, as shown in a row
  path: string; // full executable path ('' when the OS gives none)
  cpuTimeMs: number; // cumulative CPU time
  rssBytes: number;
  gpuTimeNs: number | null; // cumulative GPU time; null where the OS has no per-process GPU
}

// A process as the list alone reads it.
export type ProcessReading = Omit<ProcessSample, 'gpuTimeNs'>;

export type MemoryPressure = 'normal' | 'warning' | 'critical';

// One reading of the machine: cumulative counters taken at one instant.
export interface SystemSample {
  cores: number;
  cpuBusyMs: number; // cumulative, all cores (os.cpus() user+nice+sys+irq)
  cpuTotalMs: number; // cumulative, all cores, idle included
  memory: {
    totalBytes: number;
    usedBytes: number;
    swapUsedBytes: number;
    pressure: MemoryPressure | null;
  };
  gpuPercent: number | null; // instantaneous device utilisation; null when unreadable
  network: { receivedBytes: number; sentBytes: number }; // cumulative, physical interfaces
  disk: { readBytes: number; writtenBytes: number }; // cumulative
  processes: ProcessSample[];
}

export interface SystemStats {
  // One reading of the machine. Rejects when a required command fails; a reading the OS
  // lacks is null in its field instead.
  sample(): Promise<SystemSample>;
  // One reading of the running processes and nothing else; rejects when it cannot be read.
  processes(): Promise<ProcessReading[]>;
  // The machine's total time asleep since it started, in ms; null when the OS gives none. Rejects when it cannot be
  // read.
  asleepMs(): Promise<number | null>;
}
