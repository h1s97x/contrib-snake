import type { DrawOptions } from "./render/index";
import { getContribution, type Source } from "./sources";
import { getBestRoute } from "./solver/getBestRoute";
import { getPathToPose } from "./solver/getPathToPose";
import { snake4 } from "./snake";
import { cellsToGrid } from "./cellsToGrid";

export { basePalettes, palettes } from "./palettes";
export { platforms, getContribution } from "./sources";
export type { Cell, Platform, Source } from "./sources";

export type AnimationOptions = { stepDurationMs: number };
export type Output = {
  drawOptions: DrawOptions;
  animationOptions: AnimationOptions;
};

export const generateSnakeAnimation = async (
  source: Source,
  outputs: Output[],
) => {
  if (!outputs.length) throw new Error("no outputs configured");

  console.log(`🎣 fetching user contribution from ${source.platform}`);
  const cells = await getContribution(source);
  if (!cells.length || !cells.some((cell) => cell.level > 0))
    throw new Error(
      `No contribution data found for "${source.username}" on ${source.platform}; refusing to overwrite existing output files`,
    );

  const grid = cellsToGrid(cells);
  const snake = snake4;

  console.log("📡 computing best route");
  const chain = getBestRoute(grid, snake);
  const tail = chain[chain.length - 1];
  if (!tail) throw new Error("failed to compute snake route");
  const returnPath = getPathToPose(tail, snake);
  if (!returnPath) throw new Error("failed to compute snake return path");
  chain.push(...returnPath);

  return Promise.all(
    outputs.map(async (out, i) => {
      const { drawOptions, animationOptions } = out;
      console.log(`🖌 creating svg (outputs[${i}])`);
      const { createSvg } = await import("./render/index");
      return createSvg(grid, cells, chain, drawOptions, animationOptions);
    }),
  );
};
