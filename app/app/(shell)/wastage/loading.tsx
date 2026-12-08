import { ListPageSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return <ListPageSkeleton label="Loading wastage" actions={2} filters={2} columns={6} />;
}
