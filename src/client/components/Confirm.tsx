import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "./ui";
import { Overlay } from "./Overlay";
import { useLang } from "../lib/i18n";

/**
 * App-wide confirmation dialog — replaces window.confirm so destructive actions
 * get a branded, accessible modal (focus trap, Escape to cancel, backdrop).
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: "Archive this group?", confirmLabel: "Archive", tone: "danger" })) { … }
 */
interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
}

type Resolver = (ok: boolean) => void;
const Ctx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useLang();
  const [state, setState] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<Resolver | null>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);

  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setState(o);
      }),
    [],
  );

  const close = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setState(null);
  }, []);

  // The popup itself (focus trap, Escape, tap outside, page lock) is <Overlay>; here we only put focus on the answer.
  useEffect(() => {
    if (state) confirmBtn.current?.focus();
  }, [state]);

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {state && (
        <Overlay onClose={() => close(false)} labelledBy="confirm-title" placement="sheet" backdropClassName="bg-navy/50 p-4 backdrop-blur-sm">
          <div className="card-raised max-h-[calc(100vh-2rem)] w-full max-w-sm animate-slide-up overflow-y-auto p-5 [max-height:calc(100dvh-2rem)]">
            <h2 id="confirm-title" className="text-lg font-bold">
              {state.title}
            </h2>
            {state.message && (
              <p className="mt-1.5 text-sm text-navy-500">{state.message}</p>
            )}
            <div className="mt-5 flex gap-2">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => close(false)}
              >
                {state.cancelLabel ?? t("confirm.cancel")}
              </Button>
              <Button
                ref={confirmBtn}
                variant={state.tone === "danger" ? "dark" : "primary"}
                className={`flex-1 ${
                  state.tone === "danger" ? "!bg-danger-600 hover:!bg-danger-700" : ""
                }`}
                onClick={() => close(true)}
              >
                {state.confirmLabel ?? t("confirm.confirm")}
              </Button>
            </div>
          </div>
        </Overlay>
      )}
    </Ctx.Provider>
  );
}

export const useConfirm = () => useContext(Ctx);
