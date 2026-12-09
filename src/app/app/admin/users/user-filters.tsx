"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input, Select } from "@/components/ui/form-controls";

export function UserFilters({ initial, roles }: { initial: { q: string; role: string; status: string }; roles: { value: string; label: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [f, setF] = useState(initial);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      const sp = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
      router.replace(`${pathname}?${sp}`);
    }, 300);
    return () => clearTimeout(t);
  }, [f, pathname, router]);

  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1">
        <label htmlFor="user-q" className="sr-only">Search users</label>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
        <Input id="user-q" className="pl-8" placeholder="Search name or email" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <label htmlFor="user-role" className="sr-only">Role</label>
      <Select id="user-role" className="sm:w-48" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
        <option value="">All roles</option>
        {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
      </Select>
      <label htmlFor="user-status" className="sr-only">Status</label>
      <Select id="user-status" className="sm:w-40" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
        <option value="">All statuses</option>
        <option value="active">Active</option><option value="suspended">Suspended</option><option value="pending">Pending</option><option value="deactivated">Deactivated</option>
      </Select>
    </div>
  );
}
