#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import sharp from "sharp";

import { BRAND_ASSET_PATHS, DEVELOPMENT_PUBLIC_ICON_OVERRIDES } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

const SOURCE = "assets/laracode.svg";
const SOURCE_SIZE = 512;
const PRODUCTION_TILE = "#17191C";
/** macOS draws the PNG as is, so it carries the classic margin and shadow itself. */
const MAC_CANVAS = { size: 1024, body: 824, inset: 100 } as const;

const VARIANTS = [
  {
    tile: "#1D5FE0",
    macos: BRAND_ASSET_PATHS.developmentDesktopIconPng,
    universal: BRAND_ASSET_PATHS.developmentUniversalIconPng,
    appleTouch: BRAND_ASSET_PATHS.developmentWebAppleTouchIconPng,
    webIcon192: BRAND_ASSET_PATHS.developmentWebIcon192Png,
    webIcon512: BRAND_ASSET_PATHS.developmentWebIcon512Png,
    favicon16: BRAND_ASSET_PATHS.developmentWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.developmentWebFavicon32Png,
    icos: [BRAND_ASSET_PATHS.developmentWebFaviconIco, BRAND_ASSET_PATHS.developmentWindowsIconIco],
  },
  {
    tile: "#5B2FB8",
    macos: BRAND_ASSET_PATHS.nightlyMacIconPng,
    universal: BRAND_ASSET_PATHS.nightlyLinuxIconPng,
    appleTouch: BRAND_ASSET_PATHS.nightlyWebAppleTouchIconPng,
    webIcon192: BRAND_ASSET_PATHS.nightlyWebIcon192Png,
    webIcon512: BRAND_ASSET_PATHS.nightlyWebIcon512Png,
    favicon16: BRAND_ASSET_PATHS.nightlyWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.nightlyWebFavicon32Png,
    icos: [BRAND_ASSET_PATHS.nightlyWebFaviconIco, BRAND_ASSET_PATHS.nightlyWindowsIconIco],
  },
  {
    tile: PRODUCTION_TILE,
    macos: BRAND_ASSET_PATHS.productionMacIconPng,
    universal: BRAND_ASSET_PATHS.productionLinuxIconPng,
    appleTouch: BRAND_ASSET_PATHS.productionWebAppleTouchIconPng,
    webIcon192: BRAND_ASSET_PATHS.productionWebIcon192Png,
    webIcon512: BRAND_ASSET_PATHS.productionWebIcon512Png,
    favicon16: BRAND_ASSET_PATHS.productionWebFavicon16Png,
    favicon32: BRAND_ASSET_PATHS.productionWebFavicon32Png,
    icos: [BRAND_ASSET_PATHS.productionWebFaviconIco, BRAND_ASSET_PATHS.productionWindowsIconIco],
  },
] as const;

export class IconRenderError extends Schema.TaggedError<IconRenderError>()("IconRenderError", {
  size: Schema.Int,
  cause: Schema.Defect(),
}) {}

export class IconExportAssetsStaleError extends Schema.TaggedError<IconExportAssetsStaleError>()(
  "IconExportAssetsStaleError",
  { paths: Schema.Array(Schema.String) },
) {
  override get message(): string {
    return `Generated icon assets are stale:\n${this.paths.map((path) => `- ${path}`).join("\n")}`;
  }
}

const rasterize = (svg: string, size: number) =>
  Effect.tryPromise({
    // Drawing at the final size keeps small icons sharp; scaling a large bitmap blurs them.
    try: () =>
      sharp(Buffer.from(svg), { density: (72 * size) / SOURCE_SIZE })
        .resize(size, size)
        .png({ compressionLevel: 9 })
        .toBuffer(),
    catch: (cause) => new IconRenderError({ size, cause }),
  });

const macSvg = (svg: string) => {
  const { size, body, inset } = MAC_CANVAS;
  const nested = svg.replace(
    "<svg ",
    `<svg x="${inset}" y="${inset}" width="${body}" height="${body}" `,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SOURCE_SIZE}" height="${SOURCE_SIZE}" viewBox="0 0 ${size} ${size}"><filter id="shadow"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-opacity=".3"/></filter><g filter="url(#shadow)">${nested}</g></svg>`;
};

const renderAll = Effect.fn("iconExport.renderAll")(function* (source: string) {
  const outputs = new Map<string, Buffer>();
  for (const variant of VARIANTS) {
    const svg = source.replace(PRODUCTION_TILE, variant.tile);
    outputs.set(variant.macos, yield* rasterize(macSvg(svg), MAC_CANVAS.size));
    outputs.set(variant.universal, yield* rasterize(svg, 1024));
    outputs.set(variant.appleTouch, yield* rasterize(svg, 180));
    outputs.set(variant.webIcon192, yield* rasterize(svg, 192));
    outputs.set(variant.webIcon512, yield* rasterize(svg, 512));
    outputs.set(variant.favicon16, yield* rasterize(svg, 16));
    outputs.set(variant.favicon32, yield* rasterize(svg, 32));
    const renditions = yield* Effect.forEach(WINDOWS_ICON_SIZES, (size) =>
      rasterize(svg, size).pipe(Effect.map((contents) => ({ size, contents }))),
    );
    const ico = encodePngIco(renditions);
    for (const path of variant.icos) outputs.set(path, ico);
  }
  for (const { sourceRelativePath, targetRelativePath } of DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    const contents = outputs.get(sourceRelativePath);
    if (contents) outputs.set(targetRelativePath, contents);
  }
  return outputs;
});

const exportBrandIcons = Effect.fn("iconExport.exportBrandIcons")(function* (check: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "..");
  const outputs = yield* renderAll(yield* fs.readFileString(path.join(root, SOURCE)));
  if (!check) {
    for (const [relativePath, contents] of outputs) {
      yield* fs.writeFile(path.join(root, relativePath), contents);
    }
    yield* Console.log(`Wrote ${outputs.size} icons from ${SOURCE}.`);
    return;
  }
  const stale: Array<string> = [];
  for (const [relativePath, contents] of outputs) {
    const target = path.join(root, relativePath);
    const current = (yield* fs.exists(target)) ? yield* fs.readFile(target) : null;
    if (current === null || !contents.equals(current)) stale.push(relativePath);
  }
  if (stale.length > 0) return yield* new IconExportAssetsStaleError({ paths: stale });
  yield* Console.log(`All ${outputs.size} icons are current.`);
});

const command = Command.make(
  "export-brand-icons",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Report stale icons without changing files."),
    ),
  },
  ({ check }) => exportBrandIcons(check),
).pipe(Command.withDescription("Draw the desktop and web icons from assets/laracode.svg."));

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
