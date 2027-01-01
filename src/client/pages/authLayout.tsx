import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BrandBackdrop, Wordmark } from "../components/Logo";

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative min-h-full bg-paper">
      {/* clipped on its own: around the whole page, focusing a field could slide everything sideways */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <BrandBackdrop className="-bottom-6 -right-24 h-[26rem] w-[26rem] md:-bottom-10 md:-right-12 md:h-[40rem] md:w-[40rem]" />
      </div>

      <main className="safe-t safe-b relative mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-12">
        <Link
          to="/"
          className="mx-auto mb-8 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <Wordmark />
        </Link>
        <div className="card-raised p-6">
          <h1 className="text-xl font-extrabold tracking-[-0.02em]">{title}</h1>
          {subtitle && (
            <p className="mt-1 text-sm text-navy-400">{subtitle}</p>
          )}
          <div className="mt-6">{children}</div>
        </div>
        {footer && (
          <p className="mt-4 text-center text-sm text-navy-400">{footer}</p>
        )}
      </main>
    </div>
  );
}
