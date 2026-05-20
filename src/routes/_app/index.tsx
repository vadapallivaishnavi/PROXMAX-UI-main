import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Server, CalendarDays, AlertTriangle, Activity } from "lucide-react";
import { VmStatusBadge, BookingStatusBadge } from "@/components/StatusBadge";

export const Route = createFileRoute("/_app/")({ component: Dashboard });

const IDLE_DAYS = 7;

function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({ totalVms: 0, running: 0, myVms: 0, idle: 0, upcoming: 0 });
  const [recentVms, setRecentVms] = useState<any[]>([]);
  const [upcomingBookings, setUpcomingBookings] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const [{ data: vms }, { data: mine }, { data: bookings }] = await Promise.all([
        supabase.from("vm_instances").select("*").order("updated_at", { ascending: false }).limit(50),
        supabase.from("vm_instances").select("id").eq("owner_id", user.id),
        supabase.from("bookings").select("*, vm_instances(name)").gte("end_at", new Date().toISOString()).order("start_at").limit(5),
      ]);
      const cutoff = Date.now() - IDLE_DAYS * 86400000;
      const idle = (vms ?? []).filter((v) => v.status === "running" && new Date(v.last_activity_at ?? 0).getTime() < cutoff).length;
      setStats({
        totalVms: vms?.length ?? 0,
        running: vms?.filter((v) => v.status === "running").length ?? 0,
        myVms: mine?.length ?? 0,
        idle,
        upcoming: bookings?.length ?? 0,
      });
      setRecentVms((vms ?? []).slice(0, 5));
      setUpcomingBookings(bookings ?? []);
    };
    load();
  }, [user]);

  const cards = [
    { label: "Total VMs", value: stats.totalVms, icon: Server, color: "text-accent" },
    { label: "Running", value: stats.running, icon: Activity, color: "text-success" },
    { label: "Upcoming bookings", value: stats.upcoming, icon: CalendarDays, color: "text-accent" },
    { label: "Idle (7+ days)", value: stats.idle, icon: AlertTriangle, color: "text-warning-foreground" },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-1">Overview of your Proxmox cluster, VMs, and reservations.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border bg-card p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs uppercase tracking-wide text-muted-foreground font-medium">{c.label}</div>
                <div className="text-3xl font-semibold mt-2">{c.value}</div>
              </div>
              <c.icon className={`h-5 w-5 ${c.color}`} />
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-lg border bg-card">
          <header className="px-5 py-4 border-b flex items-center justify-between">
            <h2 className="font-semibold">Recent VMs</h2>
            <Link to="/vms" className="text-xs text-accent hover:underline">View all</Link>
          </header>
          <div className="divide-y">
            {recentVms.length === 0 && <div className="p-5 text-sm text-muted-foreground">No VMs yet. Create your first VM.</div>}
            {recentVms.map((v) => (
              <Link key={v.id} to="/vms/$id" params={{ id: v.id }} className="flex items-center justify-between px-5 py-3 hover:bg-muted/40">
                <div>
                  <div className="font-medium text-sm">{v.name}</div>
                  <div className="text-xs text-muted-foreground font-mono">{v.cpu} vCPU · {Math.round(v.ram_mb / 1024)} GB · {v.disk_gb} GB</div>
                </div>
                <VmStatusBadge status={v.status} />
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-lg border bg-card">
          <header className="px-5 py-4 border-b flex items-center justify-between">
            <h2 className="font-semibold">Upcoming bookings</h2>
            <Link to="/bookings" className="text-xs text-accent hover:underline">Calendar</Link>
          </header>
          <div className="divide-y">
            {upcomingBookings.length === 0 && <div className="p-5 text-sm text-muted-foreground">No upcoming bookings.</div>}
            {upcomingBookings.map((b) => (
              <div key={b.id} className="px-5 py-3 flex items-center justify-between">
                <div>
                  <div className="font-medium text-sm">{b.vm_instances?.name ?? "VM"}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(b.start_at).toLocaleString()} → {new Date(b.end_at).toLocaleString()}
                  </div>
                </div>
                <BookingStatusBadge status={b.status} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
