import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/admin")({ component: AdminPage });

function AdminPage() {
  const { isAdmin, loading } = useAuth();
  const nav = useNavigate();
  const [users, setUsers] = useState<any[]>([]);

  useEffect(() => { if (!loading && !isAdmin) nav({ to: "/" }); }, [isAdmin, loading, nav]);

  const load = async () => {
    const { data: profiles } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
    const { data: roles } = await supabase.from("user_roles").select("*");
    const merged = (profiles ?? []).map((p) => ({
      ...p,
      roles: (roles ?? []).filter((r) => r.user_id === p.id).map((r) => r.role),
    }));
    setUsers(merged);
  };
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);

  const toggleRole = async (uid: string, role: "admin" | "approver", current: string[]) => {
    if (current.includes(role)) {
      await supabase.from("user_roles").delete().eq("user_id", uid).eq("role", role);
      toast.success(`Removed ${role}`);
    } else {
      const { error } = await supabase.from("user_roles").insert({ user_id: uid, role });
      if (error) return toast.error(error.message);
      toast.success(`Granted ${role}`);
    }
    load();
  };

  if (!isAdmin) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-6 w-6 text-accent" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <p className="text-sm text-muted-foreground">Manage roles and permissions.</p>
        </div>
      </div>

      <div className="rounded-lg border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="text-left px-4 py-3 font-medium">User</th>
              <th className="text-left px-4 py-3 font-medium">Roles</th>
              <th className="text-right px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">
                  <div className="font-medium">{u.full_name ?? u.email}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-1.5 flex-wrap">
                    {u.roles.map((r: string) => (
                      <span key={r} className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground capitalize font-medium">{r}</span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button onClick={() => toggleRole(u.id, "admin", u.roles)} className="text-xs px-2 h-7 rounded border hover:bg-muted">
                    {u.roles.includes("admin") ? "Revoke admin" : "Make admin"}
                  </button>
                  <button onClick={() => toggleRole(u.id, "approver", u.roles)} className="text-xs px-2 h-7 rounded border hover:bg-muted">
                    {u.roles.includes("approver") ? "Revoke approver" : "Make approver"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Tip: All signed-in users get the <span className="font-mono">user</span> role automatically. Bookings marked
        <span className="font-mono"> pending</span> can be approved by admins or approvers from the Bookings page.
      </p>
    </div>
  );
}
