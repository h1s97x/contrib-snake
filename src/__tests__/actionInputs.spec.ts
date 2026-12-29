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

const runCliEnv = async (env: Record<string, string>) => {
  const proc = Bun.spawn({
    cmd: [process.execPath, cliPath],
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "contrib-snake-action-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const localDateKey = (offsetDays: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
};

const compact = (key: string) => key.replace(/-/g, "");

const githubWeeks = () =>
  Array.from({ length: 8 }, (_, x) => ({
    contributionDays: Array.from({ length: 7 }, (_, y) => ({
      contributionCount: (x + y) % 5,
      contributionLevel: "FIRST_QUARTILE",
      weekday: y,
      date: "2026-01-01",
    })),
  }));

describe("GitHub Action INPUT_* env contract", () => {
  it(
    "maps platform/user/token/base_url/outputs and legacy svg_out_path",
    async () => {
      const dir = makeTempDir();
      const out = path.join(dir, "env.svg");
      const legacy = path.join(dir, "legacy.svg");
      const seen: { url: string; auth: string | null; body: string }[] = [];

      const server = Bun.serve({
        port: 0,
        async fetch(req) {
          const body = await req.text();
          seen.push({
            url: new URL(req.url).pathname,
            auth: req.headers.get("authorization"),
            body,
          });
          return Response.json({
            data: {
              user: {
                contributionsCollection: {
                  contributionCalendar: { weeks: githubWeeks() },
                },
              },
            },
          });
        },
      });

      try {
        const res = await runCliEnv({
          INPUT_PLATFORM: "github",
          INPUT_USER_NAME: "env-user",
          INPUT_GITHUB_TOKEN: "gh-secret",
          INPUT_BASE_URL: `http://127.0.0.1:${server.port}`,
          INPUT_OUTPUTS: out,
          INPUT_SVG_OUT_PATH: legacy,
        });
        expect(res.exitCode).toBe(0);
        expect(fs.existsSync(out)).toBe(true);
        expect(fs.existsSync(legacy)).toBe(true);
        expect(seen.length).toBe(1);
        expect(seen[0].url).toBe("/api/graphql");
        expect(seen[0].auth).toBe("bearer gh-secret");
        expect(JSON.parse(seen[0].body).variables).toEqual({
          login: "env-user",
        });
      } finally {
        await server.stop(true);
      }
    },
    { timeout: 120_000 },
  );

  it(
    "maps cnb platform, cnb_token, metric, days and base_url",
    async () => {
      const dir = makeTempDir();
      const out = path.join(dir, "cnb.svg");
      const calendar: Record<string, object> = {};
      for (let i = 0; i < 10; i++) {
        // score 恒为 0：只有 INPUT_METRIC=commit 才能产出非零贡献
        calendar[compact(localDateKey(i))] = {
          score: 0,
          commit_count: i + 1,
          pr_count: 1,
          issues_count: 0,
          valid_pr_count: 0,
          valid_cr_count: 0,
        };
      }
      const seen: { path: string; year: string | null; auth: string | null }[] =
        [];

      const server = Bun.serve({
        port: 0,
        fetch(req) {
          const url = new URL(req.url);
          seen.push({
            path: url.pathname,
            year: url.searchParams.get("year"),
            auth: req.headers.get("authorization"),
          });
          return Response.json(calendar);
        },
      });

      try {
        const res = await runCliEnv({
          INPUT_PLATFORM: "cnb",
          INPUT_USER_NAME: "alice",
          INPUT_CNB_TOKEN: "cnb-secret",
          INPUT_METRIC: "commit",
          INPUT_DAYS: "30",
          INPUT_BASE_URL: `http://127.0.0.1:${server.port}`,
          INPUT_OUTPUTS: out,
        });
        expect(res.exitCode).toBe(0);
        expect(fs.existsSync(out)).toBe(true);
        expect(seen.length).toBe(2);
        expect(seen.every((r) => r.path === "/users/alice/calendar")).toBe(
          true,
        );
        expect(seen.every((r) => r.auth === "Bearer cnb-secret")).toBe(true);
        const currentYear = String(new Date().getFullYear());
        expect(seen.map((r) => r.year).sort()).toEqual(
          [String(new Date().getFullYear() - 1), currentYear].sort(),
        );
      } finally {
        await server.stop(true);
      }
    },
    { timeout: 120_000 },
  );

  it(
    "maps gitlab platform, gitlab_token, days and base_url",
    async () => {
      const dir = makeTempDir();
      const out = path.join(dir, "gitlab.svg");
      const calendar: Record<string, number> = {};
      for (let i = 0; i < 10; i++) {
        calendar[localDateKey(i)] = i + 1;
      }
      const seen: {
        path: string;
        token: string | null;
        accept: string | null;
      }[] = [];

      const server = Bun.serve({
        port: 0,
        fetch(req) {
          const url = new URL(req.url);
          seen.push({
            path: url.pathname,
            token: req.headers.get("private-token"),
            accept: req.headers.get("accept"),
          });
          return Response.json(calendar);
        },
      });

      try {
        const res = await runCliEnv({
          INPUT_PLATFORM: "gitlab",
          INPUT_USER_NAME: "alice",
          INPUT_GITLAB_TOKEN: "gitlab-secret",
          INPUT_DAYS: "30",
          INPUT_BASE_URL: `http://127.0.0.1:${server.port}`,
          INPUT_OUTPUTS: out,
        });
        expect(res.exitCode).toBe(0);
        expect(fs.existsSync(out)).toBe(true);
        expect(seen.length).toBe(1);
        expect(seen[0].path).toBe("/users/alice/calendar.json");
        expect(seen[0].token).toBe("gitlab-secret");
        expect(seen[0].accept).toBe("application/json");
      } finally {
        await server.stop(true);
      }
    },
    { timeout: 120_000 },
  );

  it(
    "rejects an invalid days value coming from INPUT_DAYS",
    async () => {
      const dir = makeTempDir();
      const res = await runCliEnv({
        INPUT_PLATFORM: "cnb",
        INPUT_USER_NAME: "alice",
        INPUT_CNB_TOKEN: "fake",
        INPUT_DAYS: "0",
        INPUT_OUTPUTS: path.join(dir, "snake.svg"),
      });
      expect(res.exitCode).not.toBe(0);
      expect(res.stderr).toContain('invalid days "0"');
    },
    { timeout: 120_000 },
  );

  it("declares and forwards every documented action input", () => {
    const action = fs.readFileSync(path.join(repoRoot, "action.yml"), "utf8");
    const inputsBlock = action.slice(
      action.indexOf("inputs:"),
      action.indexOf("runs:"),
    );
    const inputs = new Set(
      [...inputsBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]),
    );
    for (const name of [
      "platform",
      "user_name",
      "github_user_name",
      "github_token",
      "cnb_token",
      "gitlab_token",
      "metric",
      "days",
      "base_url",
      "outputs",
      "svg_out_path",
    ]) {
      expect(inputs.has(name)).toBe(true);
      expect(action).toContain(
        `INPUT_${name.toUpperCase()}: \${{ inputs.${name} }}`,
      );
    }
  });
});
