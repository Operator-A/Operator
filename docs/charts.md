# Charts

Every chart in the Control Room is drawn with [visx](https://airbnb.io/visx) (decided 2026-12-07: charts come from an
established chart library, never drawn by hand). The components live in `dashboard/components/charts.tsx`; pages pass
them numbers that code already worked out (the `*-rules.ts` files) and visx does the scales, stacking and paths.

## Why visx

- **Light.** `@visx/shape` and `@visx/scale` add about 16 KB (gzip) where they are used. Recharts measured about 133 KB
  and Chart.js about 62 KB for the same charts.
- **Server-drawn.** visx shapes have no hooks, so a chart in a server component (the Overview and Company pages) is
  plain SVG in the HTML and adds no client JavaScript.
- **Our colors.** Shapes are SVG classed for `app/globals.css`, so CSS variables keep light and dark mode working.

## The components

| Component | Draws | Used by |
| --- | --- | --- |
| `ColumnChart` | columns across the full width, each a stack of parts; a day with nothing saved as a dashed outline (`gap`), a zero day as a low stub (`track`), a day to come as nothing (`blank`) | runs per day, saved daily numbers, revenue per day, an agent's cost per day |
| `SplitBar` | one bar split by share, with a cut between parts | drafts this week, an agent's approvals, where a run's money went, the org's monthly cost by agent |
| `LineChart` | a line in a fixed box, with an optional dashed target, a shaded band on the bad side of it and dots | a goal over time, an agent's number over 30 days, an agent number's sparkline |

Column positions are shares of the width (a visx band scale over 0 to 100), so a chart fills any card at any width
without stretching rounded corners. Tooltips are SVG `<title>`s. Progress meters (one bar filling to a percentage)
stay plain CSS: they are not charts.

## Rules

- New charts use these components, or another visx shape added to `charts.tsx`. No hand-drawn `<polyline>` and no bars
  sized with `style={{ height }}` or a data-driven `flex` (`check:charts`).
- The numbers come from code; the chart only scales them. Rules files return values (and the range to draw, where it
  matters), not pixel coordinates.

`npm run check:charts` renders each component on the server, checks part heights and value ranges, and fails on any
hand-made chart left in `app/` or `dashboard/`.
