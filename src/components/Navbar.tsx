"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Flame,
  LogOut,
  MessageSquareText,
  Plug,
  ReceiptText,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { UserProfile } from "@/lib/types";
import { McpConfigModal } from "@/components/McpConfigModal";

export function Navbar({ user }: { user: UserProfile }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mcpOpen, setMcpOpen] = useState(false);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const navLinks = [
    { href: "/", label: "Genie", icon: MessageSquareText },
    { href: "/group", label: "Groups", icon: Users },
    { href: "/orders", label: "Orders", icon: ReceiptText },
    { href: "/security", label: "Security", icon: ShieldCheck },
    { href: "/settings", label: "Profile", icon: Settings },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#e9e4dc] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#f2541b] to-[#ff7a3d] text-white shadow-sm">
                <Flame className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <span className="block text-base font-extrabold tracking-tight text-[#141414]">
                  Twiggy <span className="text-[#f2541b]">Genie</span>
                </span>
                <span className="hidden text-[10px] font-medium uppercase tracking-wider text-[#8a8074] sm:block">
                  MCP Food Assistant
                </span>
              </div>
            </Link>

            <nav className="flex items-center gap-1">
              {navLinks.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition ${
                      active
                        ? "bg-[#fff1eb] text-[#d9430d]"
                        : "text-[#5f584f] hover:bg-[#f5f0e9] hover:text-[#181614]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="hidden sm:inline">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 lg:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="capitalize">{user.diet}</span>
              <span>•</span>
              <span>
                {user.allergens.length > 0
                  ? `No ${user.allergens.join(", ")}`
                  : "No allergens"}
              </span>
              <span>•</span>
              <span>{user.city}</span>
            </div>

            <button
              type="button"
              onClick={() => setMcpOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e3dbd0] bg-white px-3 py-1.5 text-xs font-semibold text-[#2d2925] transition hover:border-[#f2541b] hover:text-[#d9430d]"
            >
              <Plug className="h-3.5 w-3.5 text-[#f2541b]" />
              <span className="hidden sm:inline">MCP Connect</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#e3dbd0] text-[#6a6258] transition hover:bg-red-50 hover:text-red-600 hover:border-red-200"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>
      <McpConfigModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </>
  );
}
