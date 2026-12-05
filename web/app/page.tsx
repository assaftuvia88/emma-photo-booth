import Link from "next/link";
import { Camera, Images, Settings, Smartphone } from "lucide-react";

export default function Home() {
  const links = [
    { href: "/booth", label: "מסך העמדה (iPad)", icon: Camera },
    { href: "/remote", label: "שלט רחוק", icon: Smartphone },
    { href: "/album", label: "האלבום החי", icon: Images },
    { href: "/admin", label: "ניהול ועיצוב", icon: Settings },
  ];
  return (
    <main className="event-theme flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-4xl font-black">📸 עמדת צילום</h1>
      <div className="grid w-full max-w-sm gap-3">
        {links.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="btn btn-ghost text-lg">
            <Icon className="size-5" /> {label}
          </Link>
        ))}
      </div>
    </main>
  );
}
