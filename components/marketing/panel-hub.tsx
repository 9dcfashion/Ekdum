import {
  BarChart3,
  Bike,
  Boxes,
  ChefHat,
  Gift,
  MessageCircle,
  QrCode,
  ReceiptText,
  ShoppingBag,
  Star,
  Truck,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand";
import { cn } from "@/lib/utils";

/*
 * Chapter 2 infographic: everything Sethly connects, with the panel in the
 * middle. Solid, flowing lines are live today; dashed ones are planned. The
 * left column is for every business, the right one carries the café tools.
 *
 * Desktop draws a diagram: node positions are in a 1200x860 space shared by
 * the SVG connectors and the absolutely positioned cards, inside a box with
 * the same aspect ratio, so lines and cards always meet. Below lg the same
 * data becomes a stacked list.
 */

type HubNode = { title: string; note: string; icon: LucideIcon; x: number; y: number; soon?: boolean; cafe?: boolean };

const W = 1200;
const H = 860;
const CX = 600;
const CY = 350;

const NODES: HubNode[] = [
  { title: "Counter billing", note: "GST bills, even offline", icon: ReceiptText, x: 130, y: 70 },
  { title: "Stock & purchases", note: "Moves with every bill", icon: Boxes, x: 130, y: 210 },
  { title: "Staff & roles", note: "Own login, own limits", icon: Users, x: 130, y: 350 },
  { title: "Courier partners", note: "Tracking link for each parcel", icon: Truck, x: 130, y: 490 },
  { title: "Sales & reports", note: "Today's numbers, CA exports", icon: BarChart3, x: 130, y: 630 },
  { title: "Tables & KOTs", note: "Captains, tokens, split bills", icon: UtensilsCrossed, x: 1070, y: 70, cafe: true },
  { title: "Kitchen screen", note: "Each station, its own tickets", icon: ChefHat, x: 1070, y: 210, cafe: true },
  { title: "QR menu", note: "Order from the table, no app", icon: QrCode, x: 1070, y: 350, cafe: true },
  { title: "Guests & rewards", note: "Points and WhatsApp offers", icon: Gift, x: 1070, y: 490, cafe: true },
  { title: "WhatsApp & email", note: "A bill link for every sale", icon: MessageCircle, x: 1070, y: 630 },
  { title: "Shopify & website", note: "Online orders, same stock", icon: ShoppingBag, x: 330, y: 780, soon: true },
  { title: "Swiggy & Zomato", note: "Once they approve Sethly", icon: Bike, x: 600, y: 780, soon: true },
  { title: "Google review replies", note: "Reply from Sethly", icon: Star, x: 870, y: 780, soon: true },
];

const LIVE = NODES.filter((n) => !n.soon);
const SOON = NODES.filter((n) => n.soon);

function connector(n: HubNode): string {
  if (n.soon) {
    return n.x === CX ? `M${CX} ${CY} L${n.x} ${n.y}` : `M${CX} ${CY} C${CX} ${CY + 170} ${n.x} ${n.y - 170} ${n.x} ${n.y}`;
  }
  const mid = (n.x + CX) / 2;
  return `M${n.x} ${n.y} C${mid} ${n.y} ${mid} ${CY} ${CX} ${CY}`;
}

function SoonPill({ className }: { className?: string }) {
  return (
    <span className={cn("rounded-full bg-saffron px-2 py-0.5 text-[10px] leading-none font-bold tracking-wide text-navy uppercase", className)}>
      Soon
    </span>
  );
}

function CafePill({ className }: { className?: string }) {
  return (
    <span className={cn("rounded-full bg-mint px-2 py-0.5 text-[10px] leading-none font-bold tracking-wide text-navy uppercase", className)}>
      Cafés
    </span>
  );
}

function NodeCard({ node, className }: { node: HubNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative flex items-center gap-3 rounded-2xl border bg-white p-3 text-left",
        node.soon ? "border-dashed border-navy/30" : "shadow-sm",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl",
          node.soon ? "bg-muted text-navy/70" : "bg-navy text-white",
        )}
      >
        <node.icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] leading-tight font-bold">{node.title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{node.note}</span>
      </span>
      {node.soon ? <SoonPill className="absolute -top-2 right-3" /> : node.cafe ? <CafePill className="absolute -top-2 right-3" /> : null}
    </div>
  );
}

function HubCard({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      style={style}
      className={cn("relative overflow-hidden rounded-3xl bg-navy p-5 text-white shadow-xl shadow-navy/25 ring-1 ring-white/10", className)}
    >
      <div aria-hidden className="absolute -top-3 -right-3 grid grid-cols-3 gap-1 opacity-80">
        {["bg-saffron", "bg-saffron", "bg-saffron", "bg-saffron", "bg-white/10", "bg-mint", "bg-white/10", "bg-white/10", "bg-white/10"].map((c, i) => (
          <span key={i} className={cn("size-3.5 rounded-[4px]", c)} />
        ))}
      </div>
      <Logo href={null} tone="light" className="h-6" />
      <p className="mt-3 text-[15px] leading-snug font-semibold">One panel for your shop or café</p>
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <p className="rounded-xl bg-white/[0.08] px-3 py-2">
          <span className="block text-lg leading-none font-extrabold">{LIVE.length}</span>
          <span className="text-white/65">working today</span>
        </p>
        <p className="rounded-xl border border-dashed border-white/25 px-3 py-2">
          <span className="block text-lg leading-none font-extrabold">{SOON.length}</span>
          <span className="text-white/65">coming next</span>
        </p>
      </div>
    </div>
  );
}

function Legend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium text-muted-foreground", className)}>
      <span className="flex items-center gap-2">
        <span aria-hidden className="h-0.5 w-7 rounded-full bg-saffron" /> Working today
      </span>
      <span className="flex items-center gap-2">
        <span aria-hidden className="w-7 border-t-2 border-dashed border-navy/35" /> Coming soon
      </span>
      <span className="flex items-center gap-2">
        <CafePill /> For cafés and quick-service restaurants
      </span>
    </div>
  );
}

export function PanelHub() {
  return (
    <figure>
      {/* Desktop diagram */}
      <div className="hidden lg:block">
        <Legend className="justify-end" />
        <div className="relative mt-4 aspect-[60/43] w-full">
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
            {NODES.map((n) =>
              n.soon ? (
                <path
                  key={n.title}
                  d={connector(n)}
                  fill="none"
                  stroke="#191D3D"
                  strokeOpacity="0.3"
                  strokeWidth="2"
                  strokeDasharray="6 8"
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <g key={n.title}>
                  <path d={connector(n)} fill="none" stroke="#191D3D" strokeOpacity="0.12" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  <path
                    d={connector(n)}
                    fill="none"
                    stroke="#F9900F"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="2 18"
                    vectorEffect="non-scaling-stroke"
                    className="hub-flow"
                  />
                </g>
              ),
            )}
          </svg>
          <ul>
            {NODES.map((n) => (
              <li
                key={n.title}
                className="absolute w-[21%] -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${(n.x / W) * 100}%`, top: `${(n.y / H) * 100}%` }}
              >
                <NodeCard node={n} />
              </li>
            ))}
          </ul>
          <HubCard
            className="absolute w-[27%] -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${(CX / W) * 100}%`, top: `${(CY / H) * 100}%` }}
          />
        </div>
      </div>

      {/* Phone and tablet: stacked */}
      <div className="lg:hidden">
        <HubCard className="mx-auto max-w-sm" />
        <div aria-hidden className="mx-auto h-8 w-0.5 bg-saffron" />
        <h3 className="flex items-center justify-center gap-2 text-sm font-bold">
          <span aria-hidden className="size-2 rounded-full bg-saffron" /> Working today
        </h3>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {LIVE.map((n) => (
            <li key={n.title}>
              <NodeCard node={n} className="h-full" />
            </li>
          ))}
        </ul>
        <div aria-hidden className="mx-auto h-8 w-0 border-l-2 border-dashed border-navy/30" />
        <h3 className="flex items-center justify-center gap-2 text-sm font-bold">
          <span aria-hidden className="size-2 rounded-full border-2 border-dashed border-navy/40" /> Coming soon
        </h3>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {SOON.map((n) => (
            <li key={n.title}>
              <NodeCard node={n} className="h-full" />
            </li>
          ))}
        </ul>
      </div>

      <figcaption className="mt-6 text-center text-sm text-muted-foreground">
        Fig. 2 · Everything Sethly connects, for shops and cafés. Solid lines work today; dashed ones are being built.
      </figcaption>
    </figure>
  );
}
