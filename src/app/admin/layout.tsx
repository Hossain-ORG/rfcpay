import { cookies } from "next/headers";
import AdminConsole from "@/app/admin/payments/AdminConsole";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const langCookie = cookieStore.get("mfs_admin_lang")?.value;
  const initialLang: "en" | "bn" = langCookie === "bn" ? "bn" : "en";

  return <AdminConsole initialLang={initialLang}>{children}</AdminConsole>;
}
