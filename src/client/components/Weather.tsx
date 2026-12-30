/** The weather in one line with a small line icon. Source: MET Norway (the worker asks it for the activity's location only). */
import { translate } from "../lib/i18n";
import { Svg } from "./icons";
import type { WeatherDTO, WeatherIcon } from "@shared/rewards";

const CLOUD = <path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 11.2 3.4 3.4 0 0 0 7 18Z" />;
const HIGH_CLOUD = <path d="M7 15h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 8.2 3.4 3.4 0 0 0 7 15Z" />;

const SHAPES: Record<WeatherIcon, JSX.Element> = {
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  partly: (
    <>
      <path d="M8 4v1.5M3.5 8.5H5M4.8 5.3l1.1 1.1M11.2 5.3l-1.1 1.1M6 10.4a3 3 0 0 1 4.9-3" />
      <path d="M9 19h8a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8 13.2 3 3 0 0 0 9 19Z" />
    </>
  ),
  cloud: CLOUD,
  fog: (
    <>
      {HIGH_CLOUD}
      <path d="M5 18h14M8 21h8" />
    </>
  ),
  rain: (
    <>
      {HIGH_CLOUD}
      <path d="m8 18-1 2.5M13 18l-1 2.5M18 18l-1 2.5" />
    </>
  ),
  snow: (
    <>
      {HIGH_CLOUD}
      <path d="M8 18.5v.01M12 20.5v.01M16 18.5v.01" />
    </>
  ),
  thunder: (
    <>
      {HIGH_CLOUD}
      <path d="m12.5 15-2.5 4h3l-2 3.5" />
    </>
  ),
};

export function WeatherIconSvg({ icon, className, size }: { icon: WeatherIcon; className?: string; size?: number }) {
  return (
    <Svg size={size} className={className}>
      {SHAPES[icon]}
    </Svg>
  );
}

/** "Rain expected, 8°" — or that the forecast comes later. */
export function weatherLine(w: WeatherDTO): string {
  if (w.state === "later") return translate("weather.later");
  if (w.state !== "ok") return "";
  const icon = w.icon ?? "cloud";
  const dry = icon === "sun" || icon === "partly" || icon === "cloud" || icon === "fog";
  const what = w.wet && dry ? translate("weather.rainExpected") : translate(`weather.${icon}`);
  return `${what}, ${w.tempC}°`;
}
