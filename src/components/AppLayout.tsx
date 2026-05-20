import { Link, useNavigate, useLocation, Outlet } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, Server, CalendarDays, Bell, ShieldCheck, LogOut, Boxes,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export function AppLayout() {
  const { user, loading, isAdmin, signOut } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!loading && !user) nav({ to: "/login" });
  }, [user, loading, nav]);

  useEffect(() => {
    if (!user) return;
    const fetchUnread = async () => {
      const { count } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("read", false);
      setUnread(count ?? 0);
    };
    fetchUnread();
    const ch = supabase
      .channel("notif-unread")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, fetchUnread)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user]);

  if (loading || !user) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loading…</div>;
  }

  const navItems = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard },
    { to: "/vms", label: "Virtual Machines", icon: Server },
    { to: "/bookings", label: "Bookings", icon: CalendarDays },
    { to: "/templates", label: "Templates", icon: Boxes },
    { to: "/notifications", label: "Notifications", icon: Bell, badge: unread },
  ];

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden md:flex w-64 flex-col bg-sidebar text-sidebar-foreground">
        <div className="px-6 py-5 border-b border-sidebar-border">
          <Link to="/" className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-md bg-sidebar-primary grid place-items-center text-sidebar-primary-foreground font-bold">P</div>
            <div>
              <div className="font-semibold tracking-tight">OpenSource Infra</div>
              <div className="text-[11px] text-sidebar-foreground/60">VM Manager</div>
            </div>
          </Link>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((it) => {
            const active = loc.pathname === it.to || (it.to !== "/" && loc.pathname.startsWith(it.to));
            return (
              <Link
                key={it.to}
                to={it.to}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm transition-colors",
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60"
                )}
              >
                <span className="flex items-center gap-2"><it.icon className="h-4 w-4" />{it.label}</span>
                {!!it.badge && it.badge > 0 && (
                  <span className="text-[10px] bg-accent text-accent-foreground rounded-full px-1.5 py-0.5 font-semibold">{it.badge}</span>
                )}
              </Link>
            );
          })}
          {isAdmin && (
            <Link
              to="/admin"
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2 text-sm",
                loc.pathname.startsWith("/admin")
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "hover:bg-sidebar-accent/60"
              )}
            >
              <ShieldCheck className="h-4 w-4" />Admin
            </Link>
          )}
        </nav>
        <div className="p-3 border-t border-sidebar-border">
          <div className="px-3 py-2 text-xs text-sidebar-foreground/70 truncate">{user.email}</div>
          <button
            onClick={async () => { await signOut(); nav({ to: "/login" }); }}
            className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-sidebar-accent/60"
          >
            <LogOut className="h-4 w-4" />Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <header className="md:hidden border-b px-4 py-3 flex items-center justify-between">
          <Link to="/" className="font-semibold">OpenSource Infra</Link>
          <button onClick={async () => { await signOut(); nav({ to: "/login" }); }} className="text-sm text-muted-foreground">Sign out</button>
        </header>
        <div className="p-6 md:p-8 max-w-[1400px] mx-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
