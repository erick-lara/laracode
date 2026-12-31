# Brand icons

[`laracode.svg`](./laracode.svg) is the source of every desktop and web icon. Each channel changes only the tile colour: near-black in `prod/`, purple in `nightly/`, blue in `dev/`.

Run `vp run icons:export` from the repository root to draw the macOS, Linux, Windows and web icons. It works on any system. The development web icons are also copied to `apps/web/public`. Run `vp run icons:check` to list icons that no longer match the source. Do not edit the PNG or ICO files by hand.

The macOS PNG is 1024×1024. Its body is 824×824, inset 100 pixels on every side, and only the shadow reaches into the margin.

## No macOS asset catalog

T3 Code also ships an `Assets.car`, which macOS 26 and newer prefer over the `.icns`. Only a Mac can compile one, so Laracode does not ship it. macOS 26 may draw some sizes of the icon on a grey tile.

## T3 Code's icons

These files are still T3 Code's artwork. The desktop and web app do not use them as Laracode's icon:

- `*/app-icon.icon`, `*/*-ios-1024.png` and the `blueprint`, `nightly` and `t3-black` `web-apple-touch-180.png` files, which the phone app uses. The settings for T3 Tools' GitHub App also show the production one.
- `prod/logo.svg`, the T3 logo.

## Android launcher artwork

Android masks the central 72dp of a 108dp adaptive canvas, so the Icon Composer exports cannot be
used directly: their rounded-square silhouette gets framed again and the wordmark is cropped. The
Android artwork is instead rendered from the same Icon Composer SVG sources by
`vp run icons:export:android`:

- `apps/mobile/assets/android-icon-foreground.png` and `android-icon-mark.png`: the shared
  transparent wordmark, sized to stay inside the safe zone for both the adaptive foreground and
  Android's monochrome themed icon
- `apps/mobile/assets/android-icon-background-dev.png` and `-nightly.png`: full-bleed variant
  artwork (blueprint grid and annotations; night sky and clouds). Production uses a solid color.

Rerun the export after changing a layer SVG.
