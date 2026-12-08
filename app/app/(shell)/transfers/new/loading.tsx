import { FormPageSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return <FormPageSkeleton label="Opening a new transfer" sections={3} fields={2} back />;
}
