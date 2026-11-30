import "server-only";
// A tool's label from the tool list in code, for the screens that name an agent's tools.
import { TOOLS } from "@/core/tools/catalog";

export const toolLabel = (id: string) => (TOOLS as Record<string, { label?: string }>)[id]?.label ?? id;
