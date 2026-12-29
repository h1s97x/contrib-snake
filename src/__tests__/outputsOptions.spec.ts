import { parseEntry, parseOutputsOption } from "../outputsOptions";
import { it, expect } from "bun:test";

it("should parse options as json", () => {
  expect(
    parseEntry(`/out.svg       {"color_snake":"yellow"}`)?.drawOptions,
  ).toHaveProperty("colorSnake", "yellow");

  expect(
    parseEntry(`/out.svg?{"color_snake":"yellow"}`)?.drawOptions,
  ).toHaveProperty("colorSnake", "yellow");

  expect(
    parseEntry(`/out.svg?{"color_dots":["#000","#111","#222","#333","#444"]}`)
      ?.drawOptions.colorDots,
  ).toEqual(["#000", "#111", "#222", "#333", "#444"]);
});

it("should parse options as searchparams", () => {
  expect(parseEntry(`/out.svg?color_snake=yellow`)?.drawOptions).toHaveProperty(
    "colorSnake",
    "yellow",
  );

  expect(
    parseEntry(`/out.svg?color_dots=#000,#111,#222,#333,#444`)?.drawOptions
      .colorDots,
  ).toEqual(["#000", "#111", "#222", "#333", "#444"]);
});

it("should parse filename", () => {
  expect(parseEntry(`/a/b/c.svg?{"color_snake":"yellow"}`)).toHaveProperty(
    "filename",
    "/a/b/c.svg",
  );
  expect(
    parseEntry(`/a/b/out.svg?.gif.svg?{"color_snake":"yellow"}`),
  ).toHaveProperty("filename", "/a/b/out.svg?.gif.svg");

  expect(
    parseEntry(`/a/b/{[-1].svg?.gif.svg?{"color_snake":"yellow"}`),
  ).toHaveProperty("filename", "/a/b/{[-1].svg?.gif.svg");
});

[
  // default
  "path/to/out.svg",

  // overwrite colors (search params)
  "/out.svg?color_snake=orange&color_dots=#000,#111,#222,#333,#444",

  // overwrite colors (json)
  `/out.svg?{"color_snake":"yellow","color_dots":["#000","#111","#222","#333","#444"]}`,
].forEach((entry) =>
  it(`should parse ${entry}`, () => {
    expect(parseEntry(entry)).toMatchSnapshot();
  }),
);

it("should reject invalid output entries instead of silently skipping them", () => {
  expect(parseEntry("out.txt")).toBeNull();
  expect(() => parseOutputsOption(["out.svg", "not-an-svg"])).toThrow(
    /invalid output entry #2/,
  );
});

it("should reject unknown palettes and malformed color_dots", () => {
  expect(() => parseEntry("/out.svg?palette=github-darkk")).toThrow(
    /unknown palette "github-darkk"/,
  );
  expect(() => parseEntry("/out.svg?color_dots=#000,#111,#222,#333")).toThrow(
    /exactly 5/,
  );
});
