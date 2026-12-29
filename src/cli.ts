import * as fs from "node:fs";
import * as path from "node:path";
import { generateSnakeAnimation, type Source } from "./generate";
import { parseOutputsOption } from "./outputsOptions";
import { isPlatform, platforms, type Platform } from "./sources";

// 极简输入读取：同时兼容 GitHub Action 的 INPUT_* 与 CNB 插件的 PLUGIN_*
const getInput = (name: string) =>
  process.env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] || "";

const getPluginSetting = (name: string) =>
  process.env[`PLUGIN_${name.toUpperCase()}`] || "";

const knownFlags = new Set([
  "platform",
  "user",
  "username",
  "github_user",
  "token",
  "github_token",
  "metric",
  "days",
  "base_url",
  "output",
]);

const parseArgs = (argv: string[]) => {
  const args: Record<string, string | string[]> = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    const m = arg.match(/^--([^=]+)=(.*)$/);
    if (!m) throw new Error(`invalid argument "${arg}": expected --name=value`);
    const [, key, val] = m;
    if (!knownFlags.has(key)) throw new Error(`unknown option --${key}`);
    const cur = args[key];
    if (Array.isArray(cur)) cur.push(val);
    else if (cur !== undefined) {
      if (key !== "output")
        throw new Error(`option --${key} specified more than once`);
      args[key] = [cur, val];
    } else args[key] = val;
  }
  return args;
};

const first = (...values: (string | undefined)[]) =>
  values.map((v) => v?.trim()).find((v): v is string => !!v);

const main = async () => {
  const args = parseArgs(process.argv);
  const flag = (name: string) =>
    typeof args[name] === "string" ? (args[name] as string) : undefined;
  const read = (name: string) =>
    first(flag(name), getPluginSetting(name), getInput(name));

  const platformRaw = read("platform") ?? "github";
  if (!isPlatform(platformRaw))
    throw new Error(
      `unsupported platform "${platformRaw}" (expected ${platforms.join(" | ")})`,
    );
  const platform: Platform = platformRaw;

  const username = first(
    flag("user"),
    flag("username"),
    flag("github_user"), // legacy
    getInput("user_name"),
    getInput("github_user_name"), // legacy
    getPluginSetting("username"),
    platform === "cnb" ? process.env.CNB_BUILD_USER : undefined,
  );

  if (!username)
    throw new Error(
      "user_name is required (--user / PLUGIN_USERNAME / INPUT_USER_NAME / INPUT_GITHUB_USER_NAME)",
    );

  const tokenByPlatform: Record<Platform, (string | undefined)[]> = {
    github: [
      flag("github_token"),
      getInput("github_token"),
      process.env.GITHUB_TOKEN,
    ],
    cnb: [getInput("cnb_token"), process.env.CNB_TOKEN],
    gitlab: [getInput("gitlab_token"), process.env.GITLAB_TOKEN],
  };
  const token =
    first(
      flag("token"),
      getPluginSetting("token"),
      ...tokenByPlatform[platform],
    ) ?? "";

  const metricValue = read("metric");
  if (
    metricValue !== undefined &&
    metricValue !== "score" &&
    metricValue !== "commit"
  )
    throw new Error(
      `unsupported metric "${metricValue}" (expected score | commit)`,
    );
  const metric = metricValue === "commit" ? "commit" : "score";

  const daysValue = read("days");
  const daysRaw = daysValue === undefined ? 365 : Number(daysValue);
  if (
    daysValue !== undefined &&
    (!/^\d+$/.test(daysValue) || !Number.isSafeInteger(daysRaw) || daysRaw <= 0)
  )
    throw new Error(`invalid days "${daysValue}": expected a positive integer`);
  const days = daysRaw;
  const baseUrl = read("base_url") || undefined;

  const outputArgs: string[] = Array.isArray(args.output)
    ? args.output
    : typeof args.output === "string"
      ? [args.output]
      : [];

  // 既支持 `bun src/cli.ts --output=...`（可多次），也支持 Action / 插件的环境变量
  const envOutputs = [
    getInput("outputs"),
    ...(getPluginSetting("outputs")
      ? [getPluginSetting("outputs")]
      : [getPluginSetting("output")]),
  ];

  const outputsRaw = [
    ...outputArgs,
    ...(outputArgs.length ? [] : envOutputs),
    getInput("svg_out_path"), // 兼容旧字段
  ]
    .flatMap((x) => (x ?? "").split("\n"))
    .map((x) => x.trim())
    .filter(Boolean);

  if (!outputsRaw.length)
    throw new Error(
      "no outputs configured (pass --output or set INPUT_OUTPUTS / INPUT_SVG_OUT_PATH / PLUGIN_OUTPUT / PLUGIN_OUTPUTS)",
    );

  const outputs = parseOutputsOption(
    outputsRaw,
    platform === "github" ? "default" : platform,
  );

  const source: Source =
    platform === "github"
      ? { platform, username, githubToken: token, baseUrl }
      : platform === "cnb"
        ? { platform, username, token, baseUrl, metric, days }
        : { platform, username, token, baseUrl, days };

  const results = await generateSnakeAnimation(source, outputs);

  outputs.forEach((out, i) => {
    const result = results[i];
    if (!result) throw new Error(`failed to generate output "${out.filename}"`);
    console.log(`writing to ${out.filename}`);
    fs.mkdirSync(path.dirname(out.filename), { recursive: true });
    fs.writeFileSync(out.filename, result);
  });
};

main().catch((e) => {
  console.error(`::error::${e?.message ?? e}`);
  process.exit(1);
});
