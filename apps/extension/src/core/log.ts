/** Logger that can never print the token (or any Bearer credential). */

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export interface LogSink {
  info(line: string): void;
  warn(line: string): void;
  error(line: string): void;
}

const PREFIX = "[klishtalasa]";

export function redact(text: string, secrets: readonly string[]): string {
  let out = text.replace(/Bearer\s+[^\s"',}]+/gi, "Bearer [redacted]");
  for (const secret of secrets) {
    if (secret.length >= 8) out = out.split(secret).join("[redacted]");
  }
  return out;
}

export function createLogger(options: {
  secrets: () => readonly string[];
  sink?: LogSink;
}): Logger {
  const sink: LogSink = options.sink ?? {
    info: (line) => console.info(line),
    warn: (line) => console.warn(line),
    error: (line) => console.error(line),
  };
  const emit = (level: keyof LogSink, message: string, fields?: LogFields): void => {
    const line = `${PREFIX} ${message}${fields ? ` ${JSON.stringify(fields)}` : ""}`;
    sink[level](redact(line, options.secrets()));
  };
  return {
    info: (m, f) => emit("info", m, f),
    warn: (m, f) => emit("warn", m, f),
    error: (m, f) => emit("error", m, f),
  };
}

/** Short, content-free description of an unknown thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 200);
  return "UnknownError";
}
