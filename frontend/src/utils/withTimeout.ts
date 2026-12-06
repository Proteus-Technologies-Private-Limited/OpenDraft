/**
 * A promise that gives up after `ms`. For the filesystem calls a slow or
 * disconnected network share can block for minutes (issue #135): the caller
 * reports the problem instead of waiting with nothing on screen.
 */
export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

/** How long a file or folder on a share may take before it is reported. */
export const FILE_TIMEOUT_MS = 10_000;

/** The message a timed-out file read gives. */
export const timedOutMessage = (label: string) => `${label} timed out — is the drive connected?`;
