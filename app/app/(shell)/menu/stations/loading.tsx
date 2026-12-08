import { PageHeaderSkeleton, SettingsSectionSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="max-w-3xl">
      <PageHeaderSkeleton back />
      <SettingsSectionSkeleton label="Loading the kitchen stations" kind="list" />
    </div>
  );
}
