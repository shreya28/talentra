import type { Metadata } from "next";
import Link from "next/link";
import { format } from "date-fns";
import type { Prisma } from "@/generated/prisma/client";
import { PageHeader } from "@/components/shell/page-header";
import { Avatar, Badge, Card, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatNumber } from "@/lib/utils";
import { UserFilters } from "./user-filters";
import { UserStatusAction } from "./user-status-action";
import { canChangeUserStatus } from "@/server/users";

export const metadata: Metadata = { title: "Users" };
const PAGE = 25;
const STATUS_TONE = { active: "success", pending: "neutral", suspended: "danger", deactivated: "neutral" } as const;

export default async function AdminUsersPage({ searchParams }: PageProps<"/app/admin/users">) {
  const admin = await requirePermission("user:manage");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const role = typeof sp.role === "string" && sp.role in ROLE_LABELS ? (sp.role as Role) : undefined;
  const status = typeof sp.status === "string" && ["active", "suspended", "pending", "deactivated"].includes(sp.status) ? (sp.status as keyof typeof STATUS_TONE) : undefined;
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));

  const where: Prisma.UserAccountWhereInput = {
    deletedAt: null,
    ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { email: { contains: q.toLowerCase() } }] } : {}),
    ...(role ? { role: { code: role } } : {}),
    ...(status ? { status } : {}),
  };
  const [total, users] = await Promise.all([
    db.userAccount.count({ where }),
    db.userAccount.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: { id: true, fullName: true, email: true, status: true, createdAt: true, lastLoginAt: true, role: { select: { code: true } }, memberships: { take: 1, select: { organisation: { select: { name: true } } } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (p: number) => `/app/admin/users?${new URLSearchParams({ ...(q && { q }), ...(role && { role }), ...(status && { status }), page: String(p) })}`;

  return (
    <>
      <PageHeader title="Users" description={`${formatNumber(total)} ${total === 1 ? "account" : "accounts"}`} breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Users" }]} />
      <UserFilters initial={{ q, role: role ?? "", status: status ?? "" }} roles={Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))} />
      <Card>
        {users.length === 0 ? (
          <EmptyState title="No users match these filters" />
        ) : (
          <Table>
            <THead><tr><TH>User</TH><TH>Role</TH><TH>Organisation</TH><TH>Status</TH><TH>Joined</TH><TH>Last sign-in</TH><TH className="w-0" /></tr></THead>
            <tbody>
              {users.map((u) => (
                <TR key={u.id}>
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={u.fullName} className="size-7" />
                      <div className="min-w-0"><p className="truncate font-medium text-fg">{u.fullName}</p><p className="truncate text-xs text-fg-muted">{u.email}</p></div>
                    </div>
                  </TD>
                  <TD>{ROLE_LABELS[u.role.code as Role]}</TD>
                  <TD className="text-[13px]">{u.memberships[0]?.organisation.name ?? "—"}</TD>
                  <TD><Badge tone={STATUS_TONE[u.status]} className="capitalize">{u.status}</Badge></TD>
                  <TD className="whitespace-nowrap">{format(u.createdAt, "d MMM yyyy")}</TD>
                  <TD className="whitespace-nowrap">{u.lastLoginAt ? format(u.lastLoginAt, "d MMM yyyy") : "Never"}</TD>
                  <TD>{canChangeUserStatus(admin, { id: u.id, role: u.role.code }) && (u.status === "active" || u.status === "suspended") && <UserStatusAction id={u.id} name={u.fullName} status={u.status} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-[13px]">
          <span className="text-fg-muted">Page {page} of {pages}</span>
          <div className="flex gap-2">
            {page > 1 && <Button variant="secondary" size="sm" asChild><Link href={href(page - 1)}>Previous</Link></Button>}
            {page < pages && <Button variant="secondary" size="sm" asChild><Link href={href(page + 1)}>Next</Link></Button>}
          </div>
        </nav>
      )}
    </>
  );
}
