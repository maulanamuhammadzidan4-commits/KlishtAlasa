/** Starts the REAL FastAPI backend (uvicorn + migrated temp SQLite DB) for integration tests. */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const API_DIR = resolve(process.env.KLISHTALASA_API_DIR ?? join(__dirname, "../../../../services/api"));
export const PYTHON =
  process.env.KLISHTALASA_API_PYTHON ?? join(API_DIR, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export const backendAvailable = (): boolean => {
  if (!existsSync(PYTHON)) return false;
  return spawnSync(PYTHON, ["-c", "import fastapi, uvicorn, sqlalchemy, alembic"], { cwd: API_DIR }).status === 0;
};

export interface Backend {
  baseUrl: string; // http://127.0.0.1:<port>/api/v1
  port: number;
  stop(): Promise<void>;
  logs(): string;
}

const freePort = (): Promise<number> =>
  new Promise((res, rej) => {
    const srv = createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => res(port));
    });
  });

export async function startBackend(env: Record<string, string> = {}): Promise<Backend> {
  const dir = mkdtempSync(join(tmpdir(), "klishtalasa-int-"));
  const port = await freePort();
  const fullEnv = {
    ...process.env,
    KLISHTALASA_DATABASE_URL: `sqlite:///${join(dir, "test.db")}`,
    KLISHTALASA_ENVIRONMENT: "test",
    ...env,
  };
  const migrate = spawnSync(PYTHON, ["-m", "alembic", "upgrade", "head"], { cwd: API_DIR, env: fullEnv, encoding: "utf8" });
  if (migrate.status !== 0) throw new Error(`alembic upgrade failed: ${migrate.stderr}`);

  let output = "";
  const child: ChildProcess = spawn(
    PYTHON,
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(port)],
    { cwd: API_DIR, env: fullEnv },
  );
  child.stdout?.on("data", (d: Buffer) => (output += d.toString()));
  child.stderr?.on("data", (d: Buffer) => (output += d.toString()));

  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      if ((await fetch(`${baseUrl}/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (child.exitCode !== null) throw new Error(`backend exited early:\n${output}`);
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`backend did not start:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  return {
    baseUrl,
    port,
    logs: () => output,
    async stop() {
      child.kill("SIGTERM");
      await new Promise<void>((r) => (child.exitCode !== null ? r() : child.once("exit", () => r())));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
