import {
  Rocket,
  Package,
  LayoutGrid,
  ClipboardList,
  TrendingUp,
  CreditCard,
  Truck,
  MessageCircle,
  Users,
  Gift,
  Palette,
  UserCog,
  Search,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Lightbulb,
  Info,
  TriangleAlert,
  BookOpen,
  MessagesSquare,
  HandCoins,
  Store,
  Handshake,
  BarChart3,
  Receipt,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

const MAP: Record<string, LucideIcon> = {
  Rocket,
  Package,
  LayoutGrid,
  ClipboardList,
  TrendingUp,
  CreditCard,
  Truck,
  MessageCircle,
  Users,
  Gift,
  Palette,
  UserCog,
  Search,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Lightbulb,
  Info,
  TriangleAlert,
  BookOpen,
  MessagesSquare,
  HandCoins,
  Store,
  Handshake,
  BarChart3,
  Receipt,
  Sparkles,
};

export const Icon = ({
  name,
  className,
  strokeWidth = 2,
}: {
  name: string;
  className?: string;
  strokeWidth?: number;
}) => {
  const Cmp = MAP[name] ?? BookOpen;
  return <Cmp className={className} strokeWidth={strokeWidth} />;
};
