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
| `LineChart` | a number over time: value axis with round gridlines, dates along the bottom, the line with an area under it, dotted across days with no reading, the latest value labelled and colored by its gap to the target, the target drawn (optionally with its short side shaded) or named off the chart, and the quiet stretch up to today shaded with why | an agent's number on its Scoreboard, a goal over time on a department Overview |
| `Sparkline` | a small line over an agent number's last runs, low and high marked | an agent number widget |

## Line charts tell you something (useful charts slice 1, decided 2026-12-09)

A line chart answers "how is it doing?" before you read the line. What it shows besides the line is worked out in code
in `core/chart-rules.ts`, so `check:charts` tests it without a page:

- **The headline** (`lineHead`): the latest value, the change on the reading about a week before it (5 to 9 days
  earlier, with that day, so a chart that went quiet doesn't pretend the change is this week's) and whether the move is
  good, the gap to the target in words ("11 short of the target of 12"), and a badge when it has gone quiet.
- **A range that fits the readings** (`fitRange`): opened a little each way, from 0 when the readings are small and
  positive. A target is drawn only when fitting it in leaves the readings at least half the height; otherwise it is
  named ("Target 12 ↑ above this view") and Show the target zooms out to the range that fits it.
- **Gaps** (`splitGaps`): readings more than 2 days apart are joined by a dotted line.
- **The quiet stretch** (`quiet`): no reading for more than 2 days shades the stretch up to today and says why, from
  what code knows: the business is switched off, the agent is off duty, it hasn't run since, or its runs since didn't
  count it.
- **Hover** (`dashboard/components/chartHover.tsx`, the only client part): each point is a button you can hover, focus
  or tap, showing its day, value and gap to the target. On a phone the reading sits in a row under the chart, the
  latest until a point is tapped.

The SVG stretches to the card with strokes that keep their width; the axis words, dots and labels are HTML placed by the
same visx scales, so text stays crisp at any width and the chart still draws on the server.

Column positions are shares of the width (a visx band scale over 0 to 100), so a chart fills any card at any width
without stretching rounded corners. Tooltips are SVG `<title>`s. Progress meters (one bar filling to a percentage)
stay plain CSS: they are not charts.

## Rules

- New charts use these components, or another visx shape added to `charts.tsx`. No hand-drawn `<polyline>` and no bars
  sized with `style={{ height }}` or a data-driven `flex` (`check:charts`).
- The numbers come from code; the chart only scales them. Rules files return values (and the range to draw, where it
  matters), not pixel coordinates.

`npm run check:charts` renders each component on the server, checks part heights and value ranges, tests the line
rules (range, far target, gaps, quiet stretch and its why, the week's change, the gap in words) and what the line chart
draws from them, and fails on any hand-made chart left in `app/` or `dashboard/`.
