import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Bell, Check, AlertTriangle, Info } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/notifications")({ component: NotificationsPage });

function NotificationsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<any[]>([]);

  const load = async () => {
    if (!user) return;
    const { data } = await supabase.from("notifications").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
    setItems(data ?? []);
  };
  useEffect(() => { load(); }, [user]);

  const markRead = async (id: string) => {
    await supabase.from("notifications").update({ read: true }).eq("id", id);
    load();
  };
  const markAll = async () => {
    if (!user) return;
    await supabase.from("notifications").update({ read: true }).eq("user_id", user.id).eq("read", false);
    load();
  };

  const scanIdle = async () => {
    if (!user) return;
    const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
    const { data: idle } = await supabase
      .from("vm_instances")
      .select("id, name, owner_id, last_activity_at")
      .eq("status", "running")
      .lt("last_activity_at", cutoff);

    if (!idle || idle.length === 0) {
      toast.info("No idle VMs found");
      return;
    }

    const rows = idle
      .filter((v) => v.owner_id === user.id)
      .map((v) => ({
        user_id: v.owner_id,
        vm_id: v.id,
        title: `VM "${v.name}" appears idle`,
        message: `No activity since ${new Date(v.last_activity_at ?? Date.now()).toLocaleDateString()}. Consider stopping or releasing it.`,
        kind: "warning",
      }));
    if (rows.length) await supabase.from("notifications").insert(rows);
    toast.success(`Scanned ${idle.length} VMs · ${rows.length} alerts created`);
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="text-sm text-muted-foreground mt-1">Idle VM alerts, booking updates, and system messages.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={scanIdle} className="px-3 h-9 rounded-md border text-sm hover:bg-muted">Scan idle VMs</button>
          <button onClick={markAll} className="px-3 h-9 rounded-md border text-sm hover:bg-muted">Mark all read</button>
        </div>
      </div>

      <div className="rounded-lg border bg-card divide-y">
        {items.length === 0 && (
          <div className="p-10 text-center text-muted-foreground text-sm">
            <Bell className="h-6 w-6 mx-auto mb-2 opacity-50" />No notifications yet.
          </div>
        )}
        {items.map((n) => {
          const Icon = n.kind === "warning" ? AlertTriangle : n.kind === "success" ? Check : Info;
          return (
            <div key={n.id} className={`p-4 flex items-start gap-3 ${!n.read ? "bg-accent/5" : ""}`}>
              <Icon className={`h-5 w-5 mt-0.5 ${n.kind === "warning" ? "text-warning-foreground" : n.kind === "success" ? "text-success" : "text-accent"}`} />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm">{n.title}</div>
                <div className="text-sm text-muted-foreground mt-0.5">{n.message}</div>
                <div className="text-xs text-muted-foreground mt-1">{new Date(n.created_at).toLocaleString()}</div>
              </div>
              {!n.read && (
                <button onClick={() => markRead(n.id)} className="text-xs text-accent hover:underline">Mark read</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
