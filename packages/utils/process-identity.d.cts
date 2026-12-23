export declare function isProcessAlive(pid: number): boolean
export declare function readProcessStartTime(pid: number): number | null
export declare function isSameProcessInstance(
  pid: number,
  expectedStartedAt: number,
  options?: {
    toleranceMs?: number
    isAlive?: (pid: number) => boolean
    readStartTime?: (pid: number) => number | null
  }
): boolean
