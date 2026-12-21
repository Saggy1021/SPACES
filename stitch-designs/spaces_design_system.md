---
name: "Spaces — Spatial Liquid Glass"
description: "A dark-first, liquid-glassmorphism and 3D spatial design system for Spaces, combining obsidian depth, kinetic particle fields, and precision financial clarity."
---

## Overview

Spaces is a mobile-first personal and shared life organiser built around spatial rooms, shared finances, notes, calendar events, and Google Drive file lockers. The visual language merges **dark-mode liquid glassmorphism** with **interactive 3D spatial depth**: deep obsidian surfaces (`#0B0E14` to `#10131A`) act as a stage for translucent frosted-glass cards, specular rim highlights, luminous cyan (`#57F1DB`) and volt-lime (`#9DDF2E`) kinetic particle fields, and architectural 3D room scenes.

The interface feels tactile, calm, and unmistakably crafted—never generic. Every surface responds to touch and cursor movement with subtle specular reflections, particle dot ripples, and fluid spring transitions.

## Colors

The palette anchors on deep obsidian neutrals (`#0B0E14`, `#10131A`) so light typography and 3D particle accents pop without pure-black halation. **Luminous Cyan** (`#57F1DB`) leads primary actions, active states, and liquid-glass indicators, while **Volt Lime** (`#9DDF2E`) powers kinetic 3D orbital paths, particle trails, and positive settlement highlights. **Warm Amber** (`#FFD1AA`) signals upcoming expiries and budget thresholds.

```yaml
colors:
  primary: "#57F1DB"
  on-primary: "#003731"
  primary-container: "#2DD4BF"
  on-primary-container: "#00574D"
  secondary: "#9DDF2E"
  on-secondary: "#213600"
  secondary-container: "#83C300"
  on-secondary-container: "#304B00"
  tertiary: "#FFD1AA"
  on-tertiary: "#4B2800"
  tertiary-container: "#FFAC5A"
  on-tertiary-container: "#744000"
  error: "#FFB4AB"
  on-error: "#690005"
  error-container: "#93000A"
  on-error-container: "#FFDAD6"
  background: "#10131A"
  on-background: "#E1E2EB"
  surface: "#10131A"
  surface-dim: "#10131A"
  surface-bright: "#363940"
  surface-container-lowest: "#0B0E14"
  surface-container-low: "#191C22"
  surface-container: "#1D2026"
  surface-container-high: "#272A31"
  surface-container-highest: "#32353C"
  on-surface: "#E1E2EB"
  surface-variant: "#3C4A46"
  on-surface-variant: "#BACAC5"
  outline: "#859490"
  outline-variant: "#3C4A46"
  inverse-surface: "#E1E2EB"
  inverse-on-surface: "#2E3037"
  inverse-primary: "#006B5F"
  shadow: "#000000"
  scrim: "#000000"
```

## Typography

**Wix Madefor Display** brings geometric precision and architectural authority to space titles and financial totals. **Instrument Sans** handles functional UI copy, lists, and form controls with high legibility on mobile viewports. **Red Hat Mono** renders currency figures, balances, dates, and member counts with strict `tabular-nums` alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.4px
  headline-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  headline-sm:
    fontFamily: "Wix Madefor Display"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 17px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
```

## Layout & Spacing

Mobile-first 390px fluid grid with `16px` horizontal page margins and `12px`–`16px` vertical gaps between liquid-glass cards. Bottom navigation floats as a frosted pill dock (`bottom: 16px`) with `88px` bottom clearance on scrollable `<main>` containers so content never hides behind the dock.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Depth is achieved through **Liquid Glassmorphism** and **3D Spatial Layering** rather than opaque drop shadows:
- **Canvas Layer (z-0):** Deep `#0B0E14` obsidian ground with an interactive 3D particle dot wave and subtle ambient radial light.
- **Glass Surfaces:** Semi-transparent `surface-container` (`rgba(29, 32, 38, 0.58)`) with `backdrop-filter: blur(20px) saturate(160%)`, a crisp `1px` specular top-left rim highlight (`rgba(255, 255, 255, 0.14)`), and soft inner glow.
- **3D Room Cards:** Architectural background photography or 3D wireframe scenes framed behind a dark gradient scrim, with floating glassmorphic telemetry chips and dotted callout lines.
- **Floating Dock & Modals:** Elevated `surface-container-high` (`rgba(39, 42, 49, 0.72)`) with `backdrop-filter: blur(24px)` and luminous cyan/lime active pill indicators.

## Shapes

Generous, fluid pill and squircle radii reinforce the liquid-glass feel. Primary CTA buttons and navigation docks use `full` (`9999px`) pill geometry, while room cards and modal sheets use `xl` (`24px`) and nested chips use `md` (`12px`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 12px
  md: 14px
  lg: 18px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is kinetic, responsive, and tactile. Touching or hovering over buttons triggers a radial burst of micro-particle dots and a subtle `scale(0.97)` press response, while loading states animate a fluid cyan-to-lime shimmer ring. Selecting a 3D Room card smoothly minimizes and docks the room into the side/top header rail while expanding the space's interior panels.

```yaml
motion:
  state-change:
    duration: 140ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0.8, 0.2, 1)
  surface-enter:
    duration: 320ms
    delay: 0ms
    timingFunction: cubic-bezier(0.16, 1, 0.3, 1)
  surface-exit:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 1, 1)
  room-dock:
    duration: 420ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, calm, and structured. No filler or marketing fluff.
- **Capitalisation:** Sentence case for greetings and descriptions; Title Case for Space names, tab labels, and primary action buttons (`Add Expense`, `Settle Up`, `Upload File`).
- **Terminology:** Always say **Space** (never "Workspace" or "Folder" for top-level rooms), **Personal Space** for the private locked room, and **Settle Up** for debt resolution.
- **Numbers & Dates:** Currency values always use `tabular-nums` with explicit currency symbol (`$1,420.50`, `¥48,200`). Dates use `Dec 21` or `21 Dec 2026`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Avatar** → `@components/avatar.html` — `avatar-image`, `avatar-editable`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
