import {
  ArrowLeftRight, CalendarClock, ClipboardCheck, ClipboardList, Cpu, Crosshair, Droplets, Factory, Flag, Gauge, GraduationCap,
  Handshake, LayoutDashboard, Microscope, Presentation, Route, Settings, Sparkles, Target, TimerOff, UserCheck, Users, Wrench, Zap,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "/": LayoutDashboard, "/flags": Flag, "/duty": UserCheck, "/handover": ArrowLeftRight, "/oee": Gauge,
  "/registers": ClipboardList, "/equipment": Factory, "/downtime": TimerOff, "/rca": Microscope, "/consumption": Zap,
  "/patrol": Route, "/outage": CalendarClock, "/pm": Wrench, "/amc": Handshake, "/jobs": ClipboardCheck, "/cleaning": Sparkles,
  "/water": Droplets, "/calibration": Crosshair, "/kpi": Target, "/meetings": Users, "/training": GraduationCap,
  "/reports": Presentation, "/loggers": Cpu, "/admin": Settings,
};

export function NavIcon({ href, className = "h-[18px] w-[18px]" }: { href: string; className?: string }) {
  const I = ICONS[href] ?? LayoutDashboard;
  return <I className={className} aria-hidden strokeWidth={1.9} />;
}
