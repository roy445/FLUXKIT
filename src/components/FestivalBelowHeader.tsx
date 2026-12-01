// Everything festive that hangs BELOW the sticky header — rendered in the
// root layout right after <Header />, inside a zero-height relative
// wrapper (z-40, under the header's z-50, above page content). Nothing
// here touches the announcement banner: the banner sits above the header
// in the document flow, and this wrapper only starts after the header.
// - Christmas string lights: garland swag hanging from the header's
//   bottom edge (absolute top-0 of the wrapper, ~48–56px tall).
// NOTE: there used to be a timed "mystery code" chip here (a decorative
// code-chip component plus its snippet library). It was removed 2026-12-01:
// the mystery code was never meant to be decorative fake lines — the real
// limited-time redeem code now shows inside the campaign banner itself
// (see CampaignBanner + src/lib/redeem.ts). Do not re-add a decorative chip.
// The wrapper takes no space (h-0), so nothing shifts layout. Festive
// themes only (Christmas / Halloween); other themes render nothing.
"use client";
import { ChristmasLights } from "./FestivalDecorations";
import { useFestivalTheme } from "./FestivalThemeProvider";

export function FestivalBelowHeader() {
  const { themeKey } = useFestivalTheme();
  if (themeKey !== "christmas" && themeKey !== "halloween") return null;
  return (
    <div className="relative z-40 h-0" aria-hidden="true">
      {themeKey === "christmas" ? <ChristmasLights /> : null}
    </div>
  );
}
