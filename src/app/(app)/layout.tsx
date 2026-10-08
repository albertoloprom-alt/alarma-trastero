import { Shell } from "@/components/Shell";
import { getCurrentUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { data } = await getCurrentUser();
  return <Shell email={data.user?.email}>{children}</Shell>;
}
