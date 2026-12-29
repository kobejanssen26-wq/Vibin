import type { ReactNode } from "react";
import { Svg, IconCalendar, IconUsers } from "./icons";

/**
 * Line icons for the activity categories and event kinds, drawn like the rest of the icon set. The app used to show emoji here:
 * they look different on every phone and give a page a thrown-together look.
 */
const CATEGORY_PATHS: Record<string, ReactNode> = {
  sport: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3v18M5.6 5.6c3.2 2.8 3.2 10 0 12.8M18.4 5.6c-3.2 2.8-3.2 10 0 12.8" />
    </>
  ),
  adventure: <path d="M2.5 19 9 7.5l4.2 7 2.3-3.5 6 8h-19ZM6.8 11.4l2.2 1.4 2.3-1.7" />,
  food_drinks: (
    <>
      <path d="M5 3v5a2.5 2.5 0 0 0 5 0V3M7.5 3v18" />
      <path d="M18 21V3c-2.200 1.500-3.200 4.200-3.200 7.500V14H18" />
    </>
  ),
  nightlife: <path d="M4 4h16l-8 9-8-9ZM12 13v7M8 20h8M6.700 7h10.600" />,
  creative: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.200 0 1.900-.800 1.900-1.700 0-1.300-1.100-1.600-1.100-2.700 0-.900.700-1.600 1.700-1.600H17a4 4 0 0 0 4-4c0-4.400-4-8-9-8Z" />
      <path d="M7.500 12h.010M9.500 7.800h.010M14.500 7.500h.010" strokeWidth="2.5" />
    </>
  ),
  relaxation: <path d="M12 19c-5 0-8.500-2.500-9-7 2.800 0 5 .900 6.400 2.600C9 11 10 8 12 5.500c2 2.500 3 5.500 2.600 9.100C16 12.900 18.200 12 21 12c-.500 4.500-4 7-9 7Z" />,
  culture: <path d="M3 9l9-5.500L21 9H3ZM5.500 12v6M9.800 12v6M14.200 12v6M18.500 12v6M3 21h18" />,
  nature: <path d="M12 3l5.500 7H15l4.500 6.500h-15L9 10H6.500L12 3ZM12 16.500V21" />,
  gaming: (
    <>
      <path d="M7 7h10a4.500 4.500 0 0 1 4.400 3.600l1 5a2.400 2.400 0 0 1-4.100 2.100L16 15.500H8l-2.300 2.200a2.400 2.400 0 0 1-4.100-2.100l1-5A4.500 4.500 0 0 1 7 7Z" />
      <path d="M8 9.800v3.400M6.300 11.500h3.400M15.500 10.200h.010M17.500 12.400h.010" />
    </>
  ),
  entertainment: (
    <>
      <path d="M4 6h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4V7a1 1 0 0 1 1-1Z" />
      <path d="M14.500 9v.010M14.500 12v.010M14.500 15v.010" />
    </>
  ),
  learning: <path d="M12 6.500C10 5 7 4.500 3 5v13c4-.500 7 0 9 1.500 2-1.500 5-2 9-1.500V5c-4-.500-7 0-9 1.500Zm0 0v13" />,
  other: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.500 8.500-2 5-5 2 2-5 5-2Z" />
    </>
  ),
};

export function CategoryIcon({ category, size = 22, className }: { category: string; size?: number; className?: string }) {
  return (
    <Svg size={size} className={className}>
      {CATEGORY_PATHS[category] ?? CATEGORY_PATHS.other}
    </Svg>
  );
}

/** Flat background per category, for an activity without a photo (white icon and text on top). */
const CATEGORY_BG: Record<string, string> = {
  sport: "bg-brand-500",
  adventure: "bg-navy-700",
  food_drinks: "bg-brand-700",
  nightlife: "bg-navy-800",
  creative: "bg-brand-600",
  relaxation: "bg-brand-500",
  culture: "bg-navy-700",
  nature: "bg-lime-800",
  gaming: "bg-navy-800",
  entertainment: "bg-brand-800",
  learning: "bg-brand-600",
  other: "bg-navy-700",
};
export const categoryBg = (category: string): string => CATEGORY_BG[category] ?? "bg-navy-700";

/** Event kinds that are not also an activity category get their own drawing. */
const EVENT_PATHS: Record<string, ReactNode> = {
  music: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </>
  ),
  market: <path d="M5 8h14l-1 12H6L5 8ZM9 10.500V7a3 3 0 0 1 6 0v3.500" />,
  festival: <path d="M12 4 3 20h18L12 4ZM12 11l-3.500 9M12 11l3.500 9" />,
  community: <path d="M4 10v4h3l8 4V6l-8 4H4ZM8 14.500 9 20h2M18.500 9.500a4 4 0 0 1 0 5" />,
};
const EVENT_AS_CATEGORY: Record<string, string> = { sports: "sport", culture: "culture", food: "food_drinks", nightlife: "nightlife" };

export function EventIcon({ kind, size = 20 }: { kind: string; size?: number }) {
  if (kind === "seasonal") return <IconCalendar size={size} />;
  if (kind === "family") return <IconUsers size={size} />;
  const own = EVENT_PATHS[kind];
  if (own) return <Svg size={size}>{own}</Svg>;
  return <CategoryIcon category={EVENT_AS_CATEGORY[kind] ?? "other"} size={size} />;
}
