import { Badge } from "@/components/ui/badge";
import type { ImportStatus } from "@/lib/db/schema";

const tone: Record<ImportStatus, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  PENDING: "secondary",
  COMPLETED: "success",
  ROLLED_BACK: "warning",
  FAILED: "destructive",
};

const label: Record<ImportStatus, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  ROLLED_BACK: "Rolled back",
  FAILED: "Failed",
};

export function ImportStatusBadge({ status }: { status: ImportStatus }) {
  return <Badge variant={tone[status]}>{label[status]}</Badge>;
}
