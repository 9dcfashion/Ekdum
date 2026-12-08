import { FullScreenLoader } from "@/components/shared/skeletons";

export default function Loading() {
  return <FullScreenLoader label="Opening the pickup screen…" className="bg-navy [&_p]:text-white/80 [&_svg]:text-saffron" />;
}
