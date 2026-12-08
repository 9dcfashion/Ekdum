import { FullScreenLoader } from "@/components/shared/skeletons";

export default function Loading() {
  return <FullScreenLoader label="Opening the bill…" className="min-h-[60dvh]" />;
}
