import { redirect } from "next/navigation";

// The jobs list is Home's List view since the Overview map (docs/overview.md, decided 2026-12-13): one page, Map or List.
export default function Jobs() {
  redirect("/?view=list");
}
