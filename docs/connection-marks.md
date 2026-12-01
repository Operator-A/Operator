# Connection marks

Each connection's product mark sits next to its name wherever the app names it (connection icons epic, decided
2026-12-01). Slice 1 covers Connections and Find a tool. Slice 2 covers the agent sheet (Reads, Can do, Saves its
result to, Runs on, Code work), the New agent sheet, approval cards and the chain start. Slice 3 covers Start, packs
and follow-ups.

## Where a mark comes from

`core/connection-marks.ts` works out the mark from the profiles that already exist. No place keeps its own list.

- A built-in server goes by its id (`SERVER_MARK`, covering every `MCP_SERVERS` id). A second sign-in of the same
  service gets the same mark, for example `mercury_write` shows Mercury.
- A read or report tool goes by the first server in its `needs` (`markOfNeeds`).
- An approval card goes by the server whose write tool is that action type (`markOfAction`).
- A live event goes by its source id. A model maker goes by its provider id (`MAKER_MARK`). The AI Gateway shows Vercel.
- A custom server shows a known service's mark only when its address is on the same host as one in `KNOWN_SERVERS`
  (`markOfCustom`). Otherwise it shows the first letter of the name the owner gave it, on a colour worked out from that
  name. A custom server always carries the plug badge. The name alone never earns a known mark. Nothing is ever
  fetched from the server's address or taken from what it says about itself.
- Things that aren't a product (Email to you, The web, built-in tools) keep their line icon (`MarkOr`).

## The marks

The glyphs are Simple Icons paths (CC0), bundled inline. No image is loaded from anywhere. Mercury, Klaviyo, OpenAI
and xAI aren't in Simple Icons, so they show a first-letter mark until their press-kit SVGs are added. Black marks
(Notion, GitHub, Square and the like) follow the text colour, so they turn light in dark mode. Mailchimp keeps its own
yellow tile.

## Client components

A client component never imports `core/connection-marks.ts`, because it pulls in the profiles. The server picks only
the marks a sheet shows (`dashboard/marks.ts`) and sends them as plain data: by connection id for tools, `maker:<id>`
for the Runs on picker, and `event:<type>` or `approval:<action type>` for a chain's start. Server components, such as
approval cards, call the lookups directly.

Start, packs and follow-ups name tools by their tile (`core/tools-step-rules.ts`). `tileMarks` picks marks by tile id
and `tileMarksByName` by tile name, for the Start page's Connect Shopify button, task Needs chips and first-run Connect
pills, and for the Packs page's chips and each card's Uses row. A pack's own page carries each tool's mark on its row
(`core/pack-card-rules.ts`). Server components such as follow-ups and the first job use `TileMark`. A goal's measure names
the server its number is read from (`MeasureDef.source`), so the goal tile and page show that mark beside the source line.

Overview's Needs you rows show no mark. Each row there counts drafts or names a failed run, so none is about one
connection.

## Sizes

`dashboard/components/mark.tsx` draws one. It has no hooks, so a server page or a client component can draw it from
plain `MarkData`.

- `l`: a 40 px tile where the connection is the subject (tiles, detail headers). It's 32 px at phone width.
- `m`: a 28 px tile on a row that belongs to one connection.
- `s`: 14 px with no tile, inside chips, pills, buttons and sentences.

The name always sits next to the mark, so the mark is hidden from screen readers.

`npm run check:marks` checks that every server, tool, action type, event source, known server and model maker has a
mark, that every tool tile and goal measure finds one, and that Start, packs, follow-ups and goals draw them. It also checks that the paths are plain path data and that the files fetch nothing.
