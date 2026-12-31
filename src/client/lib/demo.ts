import type { ActivityDTO } from "@shared/types";

/**
 * Fully-formed ActivityDTOs used only to render REAL <SwipeCard>s on the marketing landing page. They are made-up examples on purpose: no real
 * business is named and nobody is shown: the bowling photo is free to use (Unsplash licence) and the second picture is our own drawing. Both are
 * served from vibin.be, so a visitor's browser does not have to call anybody else.
 */
const DEMO_PHOTO = "/demo/bowling.jpg";
export function demoActivity(): ActivityDTO {
  return {
    id: "demo",
    title: "Bowling night",
    description: "Two lanes, rented shoes and the friend who claims to be out of practice.",
    fullDescription: "Two lanes, rented shoes and the friend who claims to be out of practice.",
    event: null,
    descriptionCredit: null,
    category: "sport",
    subcategory: "Bowling",
    categoryLabel: "Bowling",
    categoryIcon: "🎳",
    provider: null,
    providerWebsite: null,
    locationLabel: "Example, Ghent",
    address: null,
    city: "Ghent",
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
export function demoNextActivity(): ActivityDTO {
  return {
    ...demoActivity(),
    id: "demo-next",
    title: "Virtual reality arena",
    description: "Put on a headset and find out who in the group screams first.",
    fullDescription: "Put on a headset and find out who in the group screams first.",
    category: "gaming",
    subcategory: "Virtual reality",
    categoryLabel: "Virtual reality",
    categoryIcon: "🥽",
    locationLabel: "Example, Antwerp",
    city: "Antwerp",
    priceCents: 2000,
    priceLabel: "€20 / person",
    imageUrl: "/demo/vr.svg",
    images: ["/demo/vr.svg"],
    imageSource: null,
  };
}
