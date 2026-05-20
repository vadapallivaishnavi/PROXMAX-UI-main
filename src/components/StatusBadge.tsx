import { cn } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";

type VmStatus = Database["public"]["Enums"]["vm_status"];
type BookingStatus = Database["public"]["Enums"]["booking_status"];

const vmColors: Record<VmStatus, string> = {
  provisioning: "bg-warning/15 text-warning-foreground border-warning/30",
  running: "bg-success/15 text-success border-success/30",
  stopped: "bg-muted text-muted-foreground border-border",
  rebooting: "bg-warning/15 text-warning-foreground border-warning/30",
  error: "bg-destructive/15 text-destructive border-destructive/30",
  deleted: "bg-muted text-muted-foreground line-through",
};

const bookingColors: Record<BookingStatus, string> = {
  pending: "bg-warning/15 text-warning-foreground border-warning/30",
  approved: "bg-accent/15 text-accent border-accent/30",
  active: "bg-success/15 text-success border-success/30",
  rejected: "bg-destructive/15 text-destructive border-destructive/30",
  cancelled: "bg-muted text-muted-foreground border-border",
  expired: "bg-muted text-muted-foreground border-border",
  released: "bg-muted text-muted-foreground border-border",
};

export function VmStatusBadge({ status }: { status: VmStatus }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize", vmColors[status])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />{status}
    </span>
  );
}

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize", bookingColors[status])}>
      {status}
    </span>
  );
}
