import type { ReactNode } from "react";

export const P = ({ children }: { children: ReactNode }) => <p className="mt-3 text-sm leading-relaxed text-navy-500">{children}</p>;
export const H = ({ children, id }: { children: ReactNode; id?: string }) => (
  <h2 id={id} className="mt-7 scroll-mt-6 text-base font-bold first:mt-0">
    {children}
  </h2>
);
export const UL = ({ children }: { children: ReactNode }) => <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-navy-500">{children}</ul>;
export const Mail = ({ to }: { to: string }) => (
  <a className="font-semibold underline" href={`mailto:${to}`}>
    {to}
  </a>
);
export const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="underline" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

/** A table that stays inside the card on a phone. */
export const Table = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={head.join(", ")}>
    <table className="w-full min-w-[26rem] border-collapse text-left text-xs text-navy-500">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className="border-b border-paper-line py-2 pr-3 font-bold text-navy">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]}>
            {r.map((cell, i) => (
              <td key={i} className="border-b border-paper-line py-2 pr-3 align-top">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
