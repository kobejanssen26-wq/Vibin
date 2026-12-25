import { useEffect, useState, type ImgHTMLAttributes, type ReactNode } from "react";

/**
 * An <img> that never shows a broken-image icon with its alt text: when the picture cannot be loaded (the host is down,
 * the file was removed, the person is offline) the `fallback` is shown instead. Most activity photos live on other
 * people's websites, so this happens in real life, not only in tests.
 */
export function SafeImage({
  src,
  fallback,
  onError,
  ...rest
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src?: string | null; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      {...rest}
      onError={(e) => {
        setFailed(true);
        onError?.(e);
      }}
    />
  );
}
