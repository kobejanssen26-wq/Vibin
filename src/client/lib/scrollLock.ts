/**
 * Page scroll lock for popups.
 *
 * Reference counted: two popups on top of each other lock once and unlock once. `position: fixed` on <body> is the one
 * method that works in every browser (on iPhones `overflow: hidden` alone does NOT stop the page behind from
 * scrolling, and some browsers jump the page to the top when it is applied). The scroll position is remembered
 * and restored exactly when the last popup closes, so a person lands back where they were.
 */
type Saved = {
  y: number;
  style: Record<"position" | "top" | "left" | "right" | "width" | "paddingRight", string>;
};

let locks = 0;
let saved: Saved | null = null;

/** Lock the page; returns the function that releases this lock (safe to call twice). */
export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => undefined;
  const body = document.body;
  const root = document.documentElement;

  if (locks === 0) {
    const y = window.scrollY || root.scrollTop || 0;
    // Width of the classic desktop scrollbar (0 on phones). It disappears with the lock, so keep its space.
    const scrollbar = Math.max(0, window.innerWidth - root.clientWidth);
    saved = {
      y,
      style: {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width,
        paddingRight: body.style.paddingRight,
      },
    };
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
  }
  locks += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks -= 1;
    if (locks > 0 || !saved) return;
    Object.assign(body.style, saved.style);
    // Jump back instantly, never with a smooth-scroll animation.
    const behavior = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo(0, saved.y);
    root.style.scrollBehavior = behavior;
    saved = null;
  };
}

export const isScrollLocked = (): boolean => locks > 0;
