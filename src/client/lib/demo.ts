import type { ActivityDTO } from "@shared/types";
import type { Key } from "./i18n";

/** The words on the example cards, in the visitor's language. */
type T = (key: Key) => string;

/**
 * Fully-formed ActivityDTOs used only to render REAL <SwipeCard>s on the marketing landing page. They are made-up examples on purpose: no real
 * business is named and nobody is shown: the bowling photo is free to use (Unsplash licence) and the second picture is our own drawing. Both are
 * served from vibin.be, so a visitor's browser does not have to call anybody else.
 */
const DEMO_PHOTO = "/demo/bowling.jpg";
export function demoActivity(t: T): ActivityDTO {
  return {
    id: "demo",
    title: t("demo.bowling.title"),
    description: t("demo.bowling.text"),
    fullDescription: t("demo.bowling.text"),
    event: null,
    descriptionCredit: null,
    category: "sport",
    subcategory: "Bowling",
    categoryLabel: "Bowling",
    categoryIcon: "🎳",
    provider: null,
    providerWebsite: null,
    locationLabel: t("demo.bowling.place"),
    address: null,
    city: t("demo.bowling.city"),
    country: "BE",
    lat: 51.0543,
    lng: 3.7174,
    distanceKm: null, // "1.8 km" from whom? The visitor is not in a group yet.
    priceCents: 1200,
    priceType: "per_person",
    priceBand: "10_25",
    priceLabel: "€12 / person",
    priceIsEstimate: false,
    currency: "EUR",
    durationMin: null,
    minParticipants: null,
    maxParticipants: null,
    minAge: null,
    indoorOutdoor: "indoor",
    accessibility: null,
    openingHours: {},
    websiteUrl: null,
    bookingUrl: null,
    ticketUrl: null,
    imageUrl: DEMO_PHOTO,
    images: [DEMO_PHOTO],
    imageSource: "Unsplash",
    imageAttribution: null,
    tags: [],
    source: "web",
    sourceUrl: null,
    lastVerifiedAt: null,
    status: "needs_review",
    monetizationType: "outbound_tracking",
    availabilityNote: "",
  };
}

/** The card waiting underneath in the hero's swipe loop. */
export function demoNextActivity(t: T): ActivityDTO {
  return {
    ...demoActivity(t),
    id: "demo-next",
    title: t("demo.vr.title"),
    description: t("demo.vr.text"),
    fullDescription: t("demo.vr.text"),
    category: "gaming",
    subcategory: t("demo.vr.kind"),
    categoryLabel: t("demo.vr.kind"),
    categoryIcon: "🥽",
    locationLabel: t("demo.vr.place"),
    city: t("demo.vr.city"),
    priceCents: 2000,
    priceLabel: "€20 / person",
    imageUrl: "/demo/vr.svg",
    images: ["/demo/vr.svg"],
    imageSource: null,
  };
}
