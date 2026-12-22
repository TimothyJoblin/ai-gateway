export type GatewayLog = {
  readonly callerId: string | null;
  readonly alias: string | null;
  readonly upstreamModel: string | null;
  readonly status: number;
  readonly input: number;
  readonly output: number;
  readonly ms: number;
  readonly usageError?: true;
};

export function jsonLogger(
  write: (line: string) => void = console.log,
): (line: GatewayLog) => void {
  return (line) => write(JSON.stringify(line));
}
