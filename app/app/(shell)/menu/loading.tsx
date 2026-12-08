import { ListPageSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return <ListPageSkeleton label="Loading the menu" actions={3} filters={3} columns={3} rows={8} />;
}
