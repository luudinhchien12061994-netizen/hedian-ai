import { useEffect, useId, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import type { Coord } from "@hedian/contracts";
import { api, suggestPlaces } from "../../lib/api";

/** A place the user chose from the 高德 input-tips list (coordinates come straight from 高德). */
export interface PickedPlace {
  label: string;
  coord: Coord;
  city?: string;
  district?: string;
  adcode?: string;
}

export interface ResolvedAnchor {
  label: string;
  coord: Coord;
  city?: string;
  district?: string;
  adcode?: string;
}

import { inCity, splitDistrict } from "./placeText";

/**
 * Use the picked suggestion when the text still matches it; otherwise geocode the text as before.
 * Either way the server snaps the coordinate to the 500 m grid before storing it.
 */
export async function resolvePlace(text: string, city: string, picked?: PickedPlace | null): Promise<ResolvedAnchor> {
  const label = text.trim();
  // A tip whose district we could not parse still lies in the room city (the list is filtered by it);
  // with no room city to fall back on, geocode the text instead so the anchor always carries a city.
  const pickedCity = picked?.city ?? (city.trim() || undefined);
  if (picked && picked.label === label && pickedCity) {
    return {
      label,
      coord: picked.coord,
      city: pickedCity,
      ...(picked.district ? { district: picked.district } : {}),
      ...(picked.adcode ? { adcode: picked.adcode } : {}),
    };
  }
  const r = await api.resolveAddress(label, city.trim() || undefined);
  return {
    label,
    coord: r.coord,
    ...(r.city ? { city: r.city } : {}),
    ...(r.district ? { district: r.district } : {}),
    ...(r.adcode ? { adcode: r.adcode } : {}),
  };
}

type Item = PickedPlace & { address: string; fullDistrict: string };

/**
 * Address box with 高德 input tips, proxied through our server so the key never reaches the browser.
 * Typing still works without picking: the form falls back to geocoding the text.
 */
export function PlaceInput({
  value,
  onChange,
  city,
  placeholder,
  ariaLabel,
  className,
  wrapperClassName = "min-w-0 flex-1",
  readOnly,
}: {
  value: string;
  onChange: (text: string, picked?: PickedPlace) => void;
  /** Suggestions outside this city are hidden, so a pick can never break the same-city rule. */
  city?: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** Layout classes for the positioned wrapper (flex/order/grid placement of the original input). */
  wrapperClassName?: string;
  readOnly?: boolean;
}) {
  const listId = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const typed = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = value.trim();
    if (readOnly || !typed.current || q.length < 2) {
      seq.current++; // drop any reply still in flight
      setItems([]);
      setLoading(false);
      return;
    }
    const mine = ++seq.current;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const out = await suggestPlaces(q, city?.trim() || undefined);
        if (mine !== seq.current) return;
        const next = out.items
          .filter((it) => inCity(it.district, city))
          .slice(0, 6)
          .map((it) => ({
            label: it.name,
            coord: it.coord,
            adcode: it.adcode || undefined,
            ...splitDistrict(it.district),
            address: it.address,
            fullDistrict: it.district,
          }));
        setItems(next);
        setFailed(false);
        setActive(-1);
      } catch {
        if (mine === seq.current) {
          setItems([]);
          setFailed(true);
        }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [value, city, readOnly]);

  const choose = (it: Item) => {
    typed.current = false;
    seq.current++; // a reply for the text typed before the pick must not reopen the list
    setOpen(false);
    setItems([]);
    onChange(it.label, {
      label: it.label,
      coord: it.coord,
      ...(it.city ? { city: it.city } : {}),
      ...(it.district ? { district: it.district } : {}),
      ...(it.adcode ? { adcode: it.adcode } : {}),
    });
  };

  const showList = open && !readOnly && value.trim().length >= 2 && typed.current && (items.length > 0 || loading || failed);

  return (
    <div className={`relative ${wrapperClassName}`}>
      <input
        value={value}
        readOnly={readOnly}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => {
          typed.current = true;
          setOpen(true);
          onChange(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter" && active >= 0 && items[active]) {
            e.preventDefault();
            choose(items[active]);
          } else if (e.key === "Escape") {
            // Close the list only; the dialog around it stays open.
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className={className}
      />
      {showList && (
        // In normal flow, not an overlay: in short dialogs an overlay covered the submit button.
        <ul
          id={listId}
          role="listbox"
          aria-label="高德地点联想"
          className="relative z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-left shadow-md"
        >
          {loading && items.length === 0 && (
            <li className="flex items-center gap-1.5 px-3 py-2 text-xs text-slate-500">
              <Loader2 className="h-3 w-3 animate-spin" /> 正在查高德地点…
            </li>
          )}
          {!loading && failed && (
            <li className="px-3 py-2 text-xs text-slate-500">联想暂不可用，可直接输入地名</li>
          )}
          {items.map((it, i) => (
            <li
              key={`${it.label}-${it.coord.lon}-${it.coord.lat}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(it)}
              className={`flex cursor-pointer items-start gap-2 px-3 py-2 ${i === active ? "bg-teal-50" : "hover:bg-slate-50"}`}
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-800 sm:text-xs">{it.label}</span>
                <span className="block truncate text-[11px] text-slate-500">
                  {[it.fullDistrict, it.address].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
          {items.length > 0 && (
            <li aria-hidden className="px-3 pt-1 pb-0.5 text-[10px] text-slate-500">
              地点来自高德输入提示 · 保存时只保留约 500 米网格
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
