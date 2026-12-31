import {
  Building2,
  Inbox,
  Rocket,
  CalendarDays,
  ClipboardCheck,
  FileCheck2,
  FileSignature,
  Boxes,
  FileSpreadsheet,
  BarChart3,
  Bell,
  FolderOpen,
  Handshake,
  Wine,
  Banknote,
  History,
  KanbanSquare,
  Newspaper,
  FileText,
  LayoutDashboard,
  Link2,
  ListChecks,
  Package,
  Settings,
  Users,
  type LucideIcon,
  ScrollText,
} from "lucide-react"

export type NavItem = { title: string; href: string; icon: LucideIcon }
export type NavGroup = { label: string; items: NavItem[] }

export const navGroups: NavGroup[] = [
  {
    label: "General",
    items: [
      { title: "Overview", href: "/overview", icon: LayoutDashboard },
      { title: "Inbox", href: "/inbox", icon: Inbox },
      { title: "Partners", href: "/partners", icon: Handshake },
      { title: "Activations", href: "/activations", icon: Rocket },
      { title: "Obligations", href: "/obligations", icon: ListChecks },
      { title: "Fixtures", href: "/fixtures", icon: CalendarDays },
    ],
  },
  {
    label: "Growth",
    items: [
      { title: "Pipeline", href: "/pipeline", icon: KanbanSquare },
      { title: "Proposals", href: "/proposals", icon: FileText },
      { title: "Intelligence", href: "/intelligence", icon: Newspaper },
    ],
  },
  {
    label: "Commercial",
    items: [
      { title: "Contracts", href: "/contracts", icon: FileSignature },
      { title: "Clause library", href: "/clauses", icon: ScrollText },
      { title: "Inventory", href: "/inventory", icon: Boxes },
      { title: "Hospitality", href: "/hospitality", icon: Wine },
      { title: "Payments", href: "/payments", icon: Banknote },
    ],
  },
  {
    label: "Delivery",
    items: [
      { title: "Asset library", href: "/assets", icon: FolderOpen },
      { title: "Partner hubs", href: "/upload-links", icon: Link2 },
      { title: "Proof", href: "/proof", icon: FileCheck2 },
      { title: "Reports", href: "/reports", icon: BarChart3 },
    ],
  },
  {
    label: "League",
    items: [
      { title: "Matchday setup", href: "/matchday-packs", icon: Package },
      { title: "Compliance", href: "/compliance", icon: ClipboardCheck },
    ],
  },
  {
    label: "Settings",
    items: [
      { title: "Team", href: "/team", icon: Users },
      { title: "Activity log", href: "/activity", icon: History },
      { title: "Import", href: "/import", icon: FileSpreadsheet },
      { title: "Notifications", href: "/notifications", icon: Bell },
      { title: "Settings", href: "/settings", icon: Settings },
    ],
  },
]

export const allNavItems = navGroups.flatMap((group) =>
  group.items.map((item) => ({ ...item, group: group.label }))
)

export const workspaceIcon = Building2
