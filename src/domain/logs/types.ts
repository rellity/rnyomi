/** Logs kept on the device (SET-04): the last crash, rnyomi's own log, and Android's log for rnyomi. */
export interface DeviceLogs {
  crash: string;
  app: string;
  system: string;
}

/** Port for Settings → Logs. */
export interface LogService {
  read(): Promise<DeviceLogs>;
  clear(): Promise<void>;
}
