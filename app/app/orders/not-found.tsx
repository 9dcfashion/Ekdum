import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";

export default function OrderNotFound() {
  return (
    <div className="mx-auto w-full max-w-md p-4">
      <EmptyState
        icon={SearchX}
        title="Order not found"
        description="It may belong to another business, or the link is wrong."
        action={
          <Button asChild size="lg">
            <Link href="/app/orders">Back to orders</Link>
          </Button>
        }
        className="mt-10 bg-card"
      />
    </div>
  );
}
