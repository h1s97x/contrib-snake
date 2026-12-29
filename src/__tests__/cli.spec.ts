import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const repoRoot = path.resolve(import.meta.dir, "../..");
const cliPath = path.join(repoRoot, "src/cli.ts");

const envWithoutInputs = () => {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (
      /^(INPUT_|PLUGIN_|GITHUB_TOKEN$|CNB_TOKEN$|GITLAB_TOKEN$|CNB_BUILD_USER$)/.test(
        key,
      )
    )
      continue;
    env[key] = value;
  }
  return env;
};

const runCli = (args: string[], env: Record<string, string> = {}) => {
  const result = Bun.spawnSync({
    cmd: [process.execPath, cliPath, ...args],
    cwd: repoRoot,
    env: { ...envWithoutInputs(), ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
};

// In-process Bun.serve cannot answer while Bun.spawnSync blocks the event loop
// (Bun 1.3+ in CI deadlocks until the test timeout). Await the child instead.
const runCliAsync = async (
  args: string[],
  env: Record<string, string> = {},
) => {
  const proc = Bun.spawn({
    cmd: [process.execPath, cliPath, ...args],
    cwd: repoRoot,
    env: { ...envWithoutInputs(), ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
};

const tempDirs: string[] = [];
const makeTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "contrib-snake-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("CLI validation", () => {
  it(
    "fails when no output is configured",
    () => {
      const res = runCli([
        "--platform=github",
        "--user=h1s97x",
        "--github_token=fake",
      ]);
      expect(res.exitCode).not.toBe(0);
      expect(res.stderr).toContain("no outputs configured");
    },
    { timeout: 120_000 },
  );

  it(
    "fails on an invalid output entry without touching existing files",
    () => {
      const dir = makeTempDir();
      const existing = path.join(dir, "existing.svg");
      fs.writeFileSync(existing, "<svg>existing</svg>");
      const res = runCli([
        "--platform=github",
        "--user=h1s97x",
        "--github_token=fake",
        `--output=${path.join(dir, "snake.txt")}`,
      ]);
      expect(res.exitCode).not.toBe(0);
      expect(res.stderr).toContain("invalid output entry");
      expect(fs.readFileSync(existing, "utf8")).toBe("<svg>existing</svg>");
    },
    { timeout: 120_000 },
  );

  it(
    "rejects malformed and unknown flags instead of ignoring them",
    () => {
      const malformed = runCli(["--platform", "github"]);
      expect(malformed.exitCode).not.toBe(0);
      expect(malformed.stderr).toContain("expected --name=value");

      const unknown = runCli(["--outputs=snake.svg"]);
      expect(unknown.exitCode).not.toBe(0);
      expect(unknown.stderr).toContain("unknown option --outputs");

      const duplicate = runCli([
        "--platform=github",
        "--user=a",
        "--user=b",
        "--output=snake.svg",
      ]);
      expect(duplicate.exitCode).not.toBe(0);
      expect(duplicate.stderr).toContain(
        "option --user specified more than once",
      );
    },
    { timeout: 120_000 },
  );

  it(
    "rejects invalid metric and days values",
    () => {
      const dir = makeTempDir();
      const out = `--output=${path.join(dir, "snake.svg")}`;

      const metric = runCli([
        "--platform=cnb",
        "--user=h1s97x",
        "--token=fake",
        out,
        "--metric=commits",
      ]);
      expect(metric.exitCode).not.toBe(0);
      expect(metric.stderr).toContain('unsupported metric "commits"');

      const days = runCli([
        "--platform=cnb",
        "--user=h1s97x",
        "--token=fake",
        out,
        "--days=0",
      ]);
      expect(days.exitCode).not.toBe(0);
      expect(days.stderr).toContain('invalid days "0"');
    },
    { timeout: 120_000 },
  );
});

describe("CLI output safety", () => {
  it(
    "keeps an existing svg untouched when contribution data is empty",
    async () => {
      const dir = makeTempDir();
      const out = path.join(dir, "snake.svg");
      fs.writeFileSync(out, "<svg>existing good card</svg>");

      const server = Bun.serve({
        port: 0,
        fetch() {
          return Response.json({
            data: {
              user: {
                contributionsCollection: {
                  contributionCalendar: {
                    weeks: [
                      {
                        contributionDays: Array.from({ length: 7 }, (_, y) => ({
                          contributionCount: 0,
                          contributionLevel: "NONE",
                          weekday: y,
                          date: "2026-01-01",
                        })),
                      },
                    ],
                  },
                },
              },
            },
          });
        },
      });

      try {
        const res = await runCliAsync([
          "--platform=github",
          "--user=h1s97x",
          "--github_token=fake",
          `--base_url=http://127.0.0.1:${server.port}`,
          `--output=${out}`,
        ]);
        expect(res.exitCode).not.toBe(0);
        expect(res.stderr).toContain("No contribution data found");
        expect(fs.readFileSync(out, "utf8")).toBe(
          "<svg>existing good card</svg>",
        );
      } finally {
        await server.stop(true);
      }
    },
    { timeout: 120_000 },
  );

  it(
    "writes the svg on a successful run",
    async () => {
      const dir = makeTempDir();
      const out = path.join(dir, "nested", "snake.svg");
      const weeks = Array.from({ length: 8 }, (_, x) => ({
        contributionDays: Array.from({ length: 7 }, (_, y) => ({
          contributionCount: (x + y) % 5,
          contributionLevel: "FIRST_QUARTILE",
          weekday: y,
          date: "2026-01-01",
        })),
      }));

      const server = Bun.serve({
        port: 0,
        fetch() {
          return Response.json({
            data: {
              user: {
                contributionsCollection: { contributionCalendar: { weeks } },
              },
            },
          });
        },
      });

      try {
        const res = await runCliAsync([
          "--platform=github",
          "--user=h1s97x",
          "--github_token=fake",
          `--base_url=http://127.0.0.1:${server.port}`,
          `--output=${out}`,
        ]);
        expect(res.exitCode).toBe(0);
        const svg = fs.readFileSync(out, "utf8");
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain("</svg>");
      } finally {
        await server.stop(true);
      }
    },
    { timeout: 120_000 },
  );
});
