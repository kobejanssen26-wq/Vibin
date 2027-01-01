import { t } from "../i18n";
/**
 * What a file looks like, in the File Manager: an HTML page (scripts off, in a closed frame), a drawing (SVG) or a picture.
 * Nothing here runs code from the file: the frame has no permissions at all and pictures can't run scripts.
 */
export interface Previewable {
  name: string;
  kind: "text" | "binary" | "too_large";
  image?: { mime: string; data: string } | null;
}

export const canPreview = (file: Previewable): boolean => (file.kind === "text" && /\.(html?|svg)$/i.test(file.name)) || (file.kind === "binary" && !!file.image);

/** Scripts never run in the preview; leaving them out also stops the browser from fetching them. */
const withoutScripts = (html: string) => html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");

export function FilePreview({ file, text }: { file: Previewable; text: string }) {
  if (file.kind === "binary" && file.image) {
    return (
      <div className="grid h-full place-items-center overflow-auto bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-4">
        <img src={`data:${file.image.mime};base64,${file.image.data}`} alt={file.name} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }
  if (/\.svg$/i.test(file.name)) {
    return (
      <div className="grid h-full place-items-center overflow-auto bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-4">
        <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`} alt={file.name} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col bg-white">
      <p className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">{t("Preview of the file as it is now (also with unsaved changes). Scripts are off, so the app itself does not start here.")}</p>
      {/* sandbox="" gives the frame no permissions at all: no scripts, no forms, no access to this page */}
      <iframe title={t("Preview of {name}", { name: file.name })} sandbox="" srcDoc={withoutScripts(text)} className="min-h-0 w-full flex-1 border-0" />
    </div>
  );
}
