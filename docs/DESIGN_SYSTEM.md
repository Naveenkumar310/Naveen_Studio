# Naveen Studio design system

## Direction

**No outlines (owner, 6 Dec):** cards, chips, pills, round buttons, icon tiles, inputs, panels and screenshots have no border or edge ring in either look (`app/flat.css`, loaded last). Surfaces separate by fill: grey on black in dark; white on the pale page with a soft shadow in light. Kept: keyboard focus rings, dividers between rows in a list, table lines, and rings that are marks themselves (a hollow dot, an empty PIN digit, a picked colour).

**Keep (owner, 6 Dec): the dot sphere with a dot-matrix number** (for example “1 project to decide” on Morning Pull, and the sphere at the top of a project page). No redesign removes it; new screens may reuse it where a single count is the point of the screen.

Since 0.4.0 ("Blue glow", `docs/concepts/blue-glow.html`): black, iOS greys, white and **one** electric blue (#2f6dff, light #8fb0ff). Hero surfaces glow — Today (a moving blue light with film grain), Projects (glass cards with glossy blue shapes on LED-dot panels), a project's top and Morning Pull (a dot sphere with a dot-matrix number and a glowing blue sheet), the PIN screen (a glossy face) — and everything else stays grey. Big regular-weight statements with a grey full stop, small glass pills, white circle buttons and one pale-blue primary button per screen. Status is told by shape, fill and words, never by extra colours. Navigation: a top bar (wordmark, back, search, Spaces, lock) and a glass Spaces panel; no sidebar, no dock. Motion uses springs described by response and damping, momentum projection and rubber-banding (`app/glow/motion.ts`); every card, sheet, scrubber and slider can be dragged and interrupted. The older Mobbin-scale pages below keep their layout inside this palette.

## Typeface

Google Sans Flex (SIL OFL 1.1, from `@fontsource-variable/google-sans-flex`, bundled locally) — the open release of the Google Sans used on m3.material.io. The full variable build (weight, optical size, width, roundness; about 1.3 MB for Latin, bundled locally) is loaded; the wordmark and orb initials use the roundness axis and `font-optical-sizing: auto` gives large text the display shapes and body text the text shapes, like Google Sans and Google Sans Text on that site. Weights follow m3.material.io: 475 headlines, 500 labels, buttons and emphasis, 400 text; no negative tracking; labels +0.1px.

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

Two looks, chosen in Settings → Appearance (Light / Dark / Auto) or with the sun/moon button; saved per browser (`studio:theme`), applied by `index.html` before the first paint and kept in step by `app/theme.tsx`. **Dark** (default): black, greys and one blue light (`app/glow.css`). **Light, "Sky"** (`app/sky.css`, every rule under `[data-theme=light]`): hero screens are a deep blue sky (#1846c2 → #3f78e3 → #a9c8f4) with SVG cumulus (`app/sky/`) and white type; whatever sits on clouds is frosted white glass (white 55–65%, 24px blur, white hairline) with navy ink #0b1a3a; the primary button is a white pill, the slider knob blue; pale pages use #eef3fb with white cards and blue #2459e8 for primary actions. Still one accent, blue. Text on the sky stays in the deep part (white on #2659d6 is 6:1); on frosted glass it is navy. Motion (`app/motion.css`) has one feel everywhere: things arrive with a short fade and an 8 px rise, in reading order (30–70 ms apart, 240–520 ms each, ease-out `cubic-bezier(.2, .8, .25, 1)`), and settle without bouncing; presses squeeze slightly (scale .96–.99). Only opacity and transform move, nothing loops, finished animations leave nothing behind (`backwards` fill), and the page itself only fades, so fixed sheets inside it never shift. All of it is off under the reduced-motion preference. Layouts are checked at 375, 768 and 1440 px without sideways scrolling.
