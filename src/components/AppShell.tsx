"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Inbox, KeyRound, LogOut, Menu, X } from "lucide-react";
import { Logo } from "@/components/Logo";
import { NavIcon } from "@/components/NavIcon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NAV_GROUPS, type NavItem } from "@/lib/roles";

interface Props {
  nav: NavItem[];
  name: string;
  roleLabel: string;
  unread: number;
  signOut: () => Promise<void>;
  banners: ReactNode;
  children: ReactNode;
}

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** App mark: a teal tile with a gauge (process monitoring) and the app name. */
function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 px-5 pb-4 pt-5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-700 shadow-lg shadow-teal-950/40 ring-1 ring-snow/20">
        <svg viewBox="0 0 24 24" className="h-6 w-6 text-snow" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3a9 9 0 0 0-9 9 9 9 0 0 0 2.3 6h13.4A9 9 0 0 0 21 12a9 9 0 0 0-9-9z" /><path d="m12 12 4-3" /><circle cx="12" cy="12" r="1.2" fill="currentColor" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[17px] font-extrabold tracking-wide text-snow">CHI UTILITY OPS</span>
        <span className="block text-[13px] text-teal-100/80">Engineering · Utility section</span>
      </span>
    </Link>
  );
}

/** Grouped navigation on the dark teal sidebar (and the phone menu sheet). */
function NavGroups({ nav, path, onPick, compact }: { nav: NavItem[]; path: string; onPick?: () => void; compact?: boolean }) {
  const groups = [...NAV_GROUPS, "Admin"] as const;
  return (
    <div className={compact ? "grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2" : "space-y-5"}>
      {groups.map((g) => {
        const items = nav.filter((n) => n.group === g);
        if (!items.length) return null;
        return (
          <div key={g}>
            <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-teal-200/60">{g}</p>
            <ul className="space-y-0.5">
              {items.map((n) => {
                const on = isActive(n.href, path);
                return (
                  <li key={n.href}>
                    <Link href={n.href} onClick={onPick} aria-current={on ? "page" : undefined}
                      className={`relative flex min-h-10 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition ${
                        on ? "bg-snow/12 text-snow shadow-inner ring-1 ring-snow/15" : "text-teal-50/80 hover:bg-snow/6 hover:text-snow"}`}>
                      {on && <span className="absolute inset-y-2 left-0 w-1 rounded-r bg-accent" aria-hidden />}
                      <NavIcon href={n.href} />
                      <span className="truncate">{n.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function SideFooter({ onPick }: { onPick?: () => void }) {
  return (
    <div className="border-t border-snow/10 px-5 py-4">
      <Logo height={22} tone="white" />
      <p className="mt-1.5 text-xs italic text-teal-100/60">Utility section · Engineering Department</p>
      <Link href="/reset-password" onClick={onPick} className="mt-3 inline-flex items-center gap-1.5 text-xs text-teal-100/70 hover:text-snow">
        <KeyRound className="h-3.5 w-3.5" aria-hidden /> Change password
      </Link>
    </div>
  );
}

export function AppShell({ nav, name, roleLabel, unread, signOut, banners, children }: Props) {
  const path = usePathname();
  // the menu belongs to the page it was opened on, so it is closed again after navigating
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof v === "function" ? v(open) : v) ? path : null);
  const current = nav.find((n) => isActive(n.href, path));
  const sideBg = "bg-gradient-to-b from-side-from to-side-to";

  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar (large screens): dark teal in both themes */}
      <aside className={`no-print hidden w-72 shrink-0 ${sideBg} lg:block`}>
        <div className="sticky top-0 flex h-screen flex-col">
          <Brand />
          <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-2 [scrollbar-width:thin]"><NavGroups nav={nav} path={path} /></nav>
          <SideFooter />
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Top bar */}
        <header className="no-print sticky top-0 z-30 border-b border-gray-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Link href="/" className="shrink-0 lg:hidden"><Logo height={24} /></Link>
              <nav className="hidden min-w-0 items-center gap-2 truncate text-[15px] lg:flex" aria-label="Breadcrumb">
                <span className="text-gray-500">Utility Ops</span>
                {current && current.href !== "/" && <><span className="text-gray-400">/</span><span className="truncate font-semibold text-gray-900">{current.label}</span></>}
                {current?.href === "/" && <><span className="text-gray-400">/</span><span className="font-semibold text-gray-900">Dashboard</span></>}
              </nav>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Link href="/inbox" aria-label={`Inbox, ${unread} unread`}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 transition hover:text-brand">
                <Inbox className="h-[18px] w-[18px]" aria-hidden />
                {unread > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-brand-red px-1.5 py-0.5 text-[10px] font-bold leading-none text-snow ring-2 ring-white">{unread > 99 ? "99+" : unread}</span>}
              </Link>
              <div className="hidden items-center gap-2 rounded-full border border-gray-200 bg-white py-1 pl-1 pr-3 sm:flex">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-xs font-bold text-on-brand">{initials(name)}</span>
                <span className="leading-tight">
                  <span className="block max-w-[12rem] truncate text-sm font-semibold text-gray-900">{name}</span>
                  <span className="block text-[11px] text-gray-500">{roleLabel}</span>
                </span>
              </div>
              <form action={signOut}>
                <button aria-label="Sign out" title="Sign out" className="inline-flex h-10 w-10 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                  <LogOut className="h-[18px] w-[18px]" aria-hidden />
                </button>
              </form>
              <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu"
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-800 lg:hidden">
                {open ? <X className="h-4 w-4" aria-hidden /> : <Menu className="h-4 w-4" aria-hidden />} Menu
              </button>
            </div>
          </div>
          {open && (
            <div className={`max-h-[calc(100vh-3.75rem)] overflow-y-auto ${sideBg} px-3 pb-2 pt-2 shadow-2xl lg:hidden`}>
              <Brand />
              <NavGroups nav={nav} path={path} onPick={() => setOpen(false)} compact />
              <SideFooter onPick={() => setOpen(false)} />
            </div>
          )}
        </header>
        {banners}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
