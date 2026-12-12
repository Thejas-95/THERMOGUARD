---
name: ThermoGrid Enterprise Infrastructure Design System
colors:
  surface: '#f8f9fb'
  surface-dim: '#d8dadc'
  surface-bright: '#f8f9fb'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f6'
  surface-container: '#eceef0'
  surface-container-high: '#e6e8ea'
  surface-container-highest: '#e0e3e5'
  on-surface: '#191c1e'
  on-surface-variant: '#404750'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f3'
  outline: '#717881'
  outline-variant: '#c0c7d1'
  surface-tint: '#00629d'
  primary: '#005f97'
  on-primary: '#ffffff'
  primary-container: '#2878b5'
  on-primary-container: '#fafaff'
  inverse-primary: '#98cbff'
  secondary: '#555f6b'
  on-secondary: '#ffffff'
  secondary-container: '#d6e1ef'
  on-secondary-container: '#59646f'
  tertiary: '#006942'
  on-tertiary: '#ffffff'
  tertiary-container: '#238358'
  on-tertiary-container: '#effff2'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#cfe5ff'
  primary-fixed-dim: '#98cbff'
  on-primary-fixed: '#001d33'
  on-primary-fixed-variant: '#004a77'
  secondary-fixed: '#d9e3f1'
  secondary-fixed-dim: '#bdc7d5'
  on-secondary-fixed: '#121c26'
  on-secondary-fixed-variant: '#3e4853'
  tertiary-fixed: '#9af5c2'
  tertiary-fixed-dim: '#7ed9a7'
  on-tertiary-fixed: '#002112'
  on-tertiary-fixed-variant: '#005233'
  background: '#f8f9fb'
  on-background: '#191c1e'
  surface-variant: '#e0e3e5'
typography:
  headline-xl:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.01em
  headline-lg:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
  headline-sm:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  body-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-md:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.02em
  code-mono:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 16px
  margin: 24px
  space-xs: 4px
  space-sm: 8px
  space-md: 16px
  space-lg: 24px
  space-xl: 32px
---

## Brand & Style

ThermoGrid is engineered for enterprise IT infrastructure and industrial control room environments. The design style merges precision utility with clean minimalism, creating a high-density, reliable workspace where operators can monitor complex distributed systems without visual fatigue. The aesthetic prioritizes absolute clarity, data density, and split-second situational awareness for critical infrastructure operations.

## Colors

The color palette is purpose-built for high-uptime control rooms. The main canvas utilizes a cool off-white (`#F4F6F8`) to reduce glare, paired with high-contrast structural surfaces in pure white (`#FFFFFF`). Command navigation is grounded by a deep industrial slate sidebar (`#17212B`). 

Typography relies on dark slate for primary text (`#202B36`) and neutral grey for secondary elements (`#687684`), separated by fine structural borders (`#DCE2E8`). The primary interactive accent is a robust technical blue (`#2878B5`). System statuses use uncompromising chromatic indicators: safe operations are marked by precise green (`#27865B`), warnings by amber (`#D99A26`), and critical infrastructure alerts by high-urgency red (`#D94B45`).

## Typography

The typography system uses Inter to deliver exceptional legibility at small data-dense scales. It relies on tight tracking, balanced cap-heights, and clear weight differentiation to present metrics, telemetry feeds, and system logs without clutter. 

All headings and critical telemetry readouts are kept at or below 28px to maintain strict dashboard modularity, eliminating the need for mobile-specific scaling since this system is strictly deployed on desktop and large-format control room displays.

## Layout & Spacing

This design system uses a rigorous 12-column fixed grid layout tailored for dense operational dashboards and monitoring panels. 

Elements align strictly to a 4px/8px baseline grid rhythm. Margins are maintained at 24px for outer canvas boundaries, with 16px gutters separating operational cards and telemetry panels. Layout components scale dynamically across desktop and ultra-wide multi-monitor setups, prioritizing multi-pane views and split-screen infrastructure telemetry.

## Elevation & Depth

Visual hierarchy is established using low-contrast outlines and structural separation rather than heavy shadows, adhering to a clean, flat control room aesthetic. 

Panels and cards rely on crisp 1px borders (`#DCE2E8`) over pure white surfaces to delineate regions. Depth is suggested strictly through tonal layering between the dark sidebar (`#17212B`), the neutral canvas (`#F4F6F8`), and active white panel containers (`#FFFFFF`). Interactive states utilize precise border color shifts to primary accent or status colors rather than elevation changes.

## Shapes

The shape language uses a restrained, soft-industrial geometry (`0.25rem` base border radius for standard components, scaling to `0.5rem` for large panel containers). 

Completely sharp corners are avoided to prevent visual harshness in high-density tables, while overly pill-shaped elements are restricted strictly to status badges and metrics counters. This disciplined rounding creates an approachable yet strictly professional enterprise telemetry tool.

## Components

- **Buttons:** Built with crisp 1px borders and tight padding. Primary actions use the technical blue fill with white text; secondary actions use transparent backgrounds with dark slate borders and text.
- **Chips & Badging:** Compact status capsules utilizing safe, warning, and critical color tokens with subtle tinted background fills to denote node health instantly.
- **Lists:** High-density tabular lists featuring alternating row shading, strict vertical alignment, and clear column dividers for log streaming and metric tracking.
- **Checkboxes & Radios:** Compact, square-geometry inputs with high-contrast check states for bulk server configurations and policy toggles.
- **Input Fields:** Precise form controls featuring white backgrounds, clear borders, and embedded unit labels (e.g., ms, %, GB) for system parameters.
- **Cards:** White panel containers (`#FFFFFF`) framed by structural borders (`#DCE2E8`), housing distinct metric clusters, sparklines, or node health summaries.
- **Telemetry Gauges & Sparklines:** Specialized charting components optimized for real-time CPU, memory, and network throughput visualization, utilizing the status color palette for threshold breaches.