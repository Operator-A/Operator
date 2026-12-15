"use client";
// New job loading (decided 2026-12-15): the chat's first screen, or a chat with its map when the link opens a draft, a
// saved job, a library job or a blank map.
import { useSearchParams } from "next/navigation";
import { NewJobSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  const q = useSearchParams();
  return <NewJobSkel withMap={["draft", "job", "from", "blank"].some((k) => q.has(k))} />;
}
