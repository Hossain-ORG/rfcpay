import type { AdminTab } from "@/app/admin/payments/AdminConsole";

/**
 * The persistent admin shell (sidebar, topbar, real-time EventSource, and tab views)
 * is mounted in `src/app/admin/layout.tsx` so navigating between `/admin/*` routes
 * never reloads the sidebar or re-fetches data.
 */
export default function AdminPage({ activeTab: _activeTab }: { activeTab: AdminTab }) {
  return null;
}
