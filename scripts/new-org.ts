// Makes a new, empty org with its first owner (core/install.ts). Setup (/start) takes it from there.
// Run: npm run org:new -- --slug acme --name "Acme" --owner owner@acme.example
import { newOrg } from "../core/install";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const slug = arg("slug"), name = arg("name"), owner = arg("owner");
if (!slug || !name || !owner) {
  console.error(`Usage: npm run org:new -- --slug <slug> --name "<name>" --owner <email>`);
  process.exit(1);
}
newOrg({ slug, name, ownerEmail: owner }).then(({ orgId }) => {
  console.log(`Made ${slug} (${orgId}). It starts empty.`);
}, (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
