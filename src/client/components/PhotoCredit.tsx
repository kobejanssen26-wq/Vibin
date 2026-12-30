import { safeHref } from "../lib/safe-url";

/** Who made a photo, on the photo. With a source page it is a link to it (author, licence, original). */
export function PhotoCredit({ text, url, className }: { text: string | null; url?: string | null; className: string }) {
  if (!text) return null;
  const look = `${className} z-20 truncate rounded bg-navy/60 px-1.5 py-0.5 text-[10px] font-medium text-white`;
  if (!url) {
    return (
      <span className={look} title={text}>
        {text}
      </span>
    );
  }
  return (
    <a
      className={`${look} underline underline-offset-2`}
      title={text}
      href={safeHref(url)}
      target="_blank"
      rel="noopener noreferrer"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {text}
    </a>
  );
}
