import { redirect } from "next/navigation";

// The jobs live on Home since the Overview map (docs/overview.md, decided 2026-12-13): Map or Feed, which replaced the List (decided 2026-12-21).
export default function Jobs() {
  redirect("/?view=feed");
}
