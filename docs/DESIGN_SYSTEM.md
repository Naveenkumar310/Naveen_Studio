# My Studio design system

## Direction

Typography and spacing follow measurements taken from Mobbin's public pages (https://mobbin.com): content first, colour from screenshots and project icons, quiet grey fills, black pill buttons. Layout: a breadcrumb header with the workspace pill and a floating bottom dock instead of a sidebar (navigation is being redesigned; three directions in `docs/concepts/navigation-ideas.html`); stat tiles; a central screenshot viewer with a details panel. The design is original; no Mobbin or Google assets are used.

## Typeface

Google Sans Flex (SIL OFL 1.1, from `@fontsource-variable/google-sans-flex`, bundled locally) — the open release of the Google Sans used on m3.material.io. The `opsz` build (weight + optical size, 120 KB for Latin) is loaded and `font-optical-sizing: auto` gives large text the display shapes and body text the text shapes, like Google Sans and Google Sans Text on that site. Weights follow m3.material.io: 475 headlines, 500 labels, buttons and emphasis, 400 text; no negative tracking; labels +0.1px.

## Scale

- Body 16/24 weight 400. Controls, nav and names 16px weight 500, +0.1px.
- Page headline 80/80 weight 475 (56px on secondary pages); section headline 44/48; subtitle 20/26 weight 440 in #707070.
- Chips 12/16 weight 500, 8px radius, 4px × 8px padding, 4px gaps.
- Pill toggle 44px tall with 4px padding and 36px items; buttons 44px pills.
- Feature cards: `rgba(64,64,64,.06)` fill, 24px radius, 335 × 330 proportion, title 20/26 at 24px top padding, 20px gaps; the screenshot bleeds off the bottom-right edge and scrolls on hover.
- Content width 1044px.

## Skill icons and folders

Each skill gets a generated icon (`app/skillArt.tsx`): a 28%-radius tile with a two-hue gradient, a soft light orb and a top gloss, and a white Lucide symbol. The symbol comes from the skill's name, the base hue from its kind (Design violet, Motion pink, Images coral, Documents blue, Workflow green, Build amber), and a hash of the name shifts hue, angle and orb, so the same skill always looks the same. Folder cards are drawn in CSS as grey desktop folders with the first skills on paper sheets and as badges. Skills pages use a path bar and folder chips for moving between folders; each skill's file structure is a tree with elbow connectors and count badges.

## Charts

One series per chart, never two y-axes. Accent `#257de0` (dark `#338ced`, both validated) for the current period, grey for context, 10% area wash, 2px lines, hairline grid, crosshair tooltip, keyboard stepping and a table view. Deltas show an arrow and text, never colour alone.

## Themes and motion

Light and dark tokens in `app/style.css`; dark is the default when the system prefers it. Motion is short and disabled for reduced-motion preferences. Layouts are checked at 375, 768 and 1440 px without sideways scrolling.
