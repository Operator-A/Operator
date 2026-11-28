import "server-only";
// Export as a pack on a department's page (packs slice 6): works out the sheet's first screen from what's live
// (dashboard/packExport.ts) and binds the owner-only export action. Null when the department or agent isn't there.
import { exportPack } from "@/dashboard/packActions";
import { exportStart, readTarget } from "@/dashboard/packExport";
import { ExportSheet } from "./packFiles";

export async function ExportSheetFor({ deptId, target, closeHref }: { deptId: string; target: string; closeHref: string }) {
  const t = readTarget(target, deptId);
  const start = t ? await exportStart(t).catch(() => null) : null;
  if (!start) return null;
  return <ExportSheet closeHref={closeHref} start={start} act={exportPack.bind(null, deptId, target)} />;
}
