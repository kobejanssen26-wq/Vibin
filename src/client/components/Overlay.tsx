import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { lockScroll } from "../lib/scrollLock";

/**
 * The one way to show a popup (bottom sheet, dialog or full-screen takeover), so every popup behaves the same:
 *
 *  - it is drawn straight into <body> (a portal). A parent that is animated, transformed, clipped or has its own
 *    stacking context can therefore never move it off the screen — that was the cause of the "Meer info" sheet
 *    opening somewhere below the visible screen after the page had been scrolled;
 *  - the page behind cannot scroll and keeps its scroll position (see lib/scrollLock.ts);
 *  - it can always be closed: the visible close button the caller draws, a tap outside the popup, and Escape;
 *  - keyboard focus moves into the popup, cannot leave it, and goes back to where it was when the popup closes;
 *  - with several popups open only the top-most one reacts to Escape.
 */
export type OverlayPlacement =
  /** bottom sheet on a phone, centred card from the `sm` breakpoint up */
  | "sheet"
  /** centred card on every screen size */
  | "center"
  /** fills the screen; the content scrolls when it is taller than the screen */
  | "full";

const PLACEMENT: Record<OverlayPlacement, string> = {
  sheet: "items-end justify-center sm:items-center",
  center: "items-center justify-center",
  full: "overflow-y-auto overscroll-contain",
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open popups, oldest first. */
const stack: symbol[] = [];

export interface OverlayProps {
  onClose: () => void;
  /** Accessible name: give `label` (text) or `labelledBy` (id of a heading inside the popup). */
  label?: string;
  labelledBy?: string;
  placement?: OverlayPlacement;
  /** Classes of the backdrop (colour, blur, padding). */
  backdropClassName?: string;
  style?: CSSProperties;
  /** Tapping outside the popup closes it (default true). */
  dismissOnBackdrop?: boolean;
  /** Escape closes it (default true). */
  dismissOnEscape?: boolean;
  children: ReactNode;
}

export function Overlay({
  onClose,
  label,
  labelledBy,
  placement = "sheet",
  backdropClassName = "bg-navy/50 backdrop-blur-sm",
  style,
  dismissOnBackdrop = true,
  dismissOnEscape = true,
  children,
}: OverlayProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const escapeRef = useRef(dismissOnEscape);
  escapeRef.current = dismissOnEscape;
  const pressedOnBackdrop = useRef(false);

  useEffect(() => {
    const me = Symbol("overlay");
    stack.push(me);
    const unlock = lockScroll();
    const dialog = ref.current;
    const page = document.getElementById("root");
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Focus goes into the popup first (unless the caller already focused something inside), then the page behind is
    // taken out of reach for keyboards and screen readers.
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    page?.setAttribute("inert", "");
    page?.setAttribute("aria-hidden", "true");

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape" && escapeRef.current) {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key === "Tab" && dialog) {
        const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (items.length === 0) {
          e.preventDefault();
          dialog.focus({ preventScroll: true });
          return;
        }
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);

    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = stack.indexOf(me);
      if (at >= 0) stack.splice(at, 1);
      if (stack.length === 0) {
        page?.removeAttribute("inert");
        page?.removeAttribute("aria-hidden");
      }
      unlock();
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      className={`fixed inset-0 z-[60] flex outline-none ${PLACEMENT[placement]} ${backdropClassName}`}
      style={style}
      // A tap only counts as "outside" when it BEGAN on the backdrop too, so selecting text inside the popup and
      // releasing outside it does not close it — and the popup is still there when the click arrives, so the click
      // cannot fall through to whatever lies underneath.
      onPointerDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const fromBackdrop = pressedOnBackdrop.current && e.target === e.currentTarget;
        pressedOnBackdrop.current = false;
        if (fromBackdrop && dismissOnBackdrop) closeRef.current();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
