import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Loader2, MapPin, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { LocationSuggestion } from '../types/app.ts';

interface LocationAutocompleteInputProps {
  value: string;
  selectedLocation: LocationSuggestion | null;
  onChangeText: (nextValue: string) => void;
  onSelectLocation: (suggestion: LocationSuggestion) => void;
  onClear: () => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

export function LocationAutocompleteInput({
  value,
  selectedLocation,
  onChangeText,
  onSelectLocation,
  onClear,
  placeholder = 'City, province, country...',
  className = '',
  ariaLabel = 'Location (country, state, province, city, municipality, or district)',
}: LocationAutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [source, setSource] = useState<'geoapify' | 'nominatim' | 'database' | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [hasSearched, setHasSearched] = useState(false);

  const fetchSuggestions = async (query: string) => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ q: query.trim(), limit: '10' });
      const res = await authFetch(`/api/locations/suggest?${qs.toString()}`, {
        method: 'GET',
        signal: controller.signal,
      });
      const json = (await res.json()) as {
        items?: LocationSuggestion[];
        source?: 'geoapify' | 'nominatim' | 'database';
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Could not load location suggestions.');
      }
      if (!controller.signal.aborted) {
        setSuggestions(Array.isArray(json.items) ? json.items : []);
        setSource(json.source ?? null);
        setActiveIndex(-1);
        setHasSearched(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error ? err.message : 'Unable to fetch location suggestions.',
        );
        setSuggestions([]);
        setHasSearched(true);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const scheduleFetch = (query: string, immediate = false) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (immediate) {
      void fetchSuggestions(query);
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      void fetchSuggestions(query);
    }, 240);
  };

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Cleanup pending timer/fetch on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  const handleFocusOrClick = () => {
    setOpen(true);
    scheduleFetch(value, true);
  };

  const handleInputChange = (nextValue: string) => {
    onChangeText(nextValue);
    setOpen(true);
    if (!nextValue.trim()) {
      scheduleFetch('', true);
    } else {
      scheduleFetch(nextValue, false);
    }
  };

  const handleSelect = (item: LocationSuggestion) => {
    onSelectLocation(item);
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        scheduleFetch(value, true);
        return;
      }
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (!open || suggestions.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter' && open && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    }
  };

  const sourceHint =
    source === 'geoapify'
      ? 'Worldwide · Geoapify'
      : source === 'nominatim'
        ? 'Worldwide · Geocoding'
        : source === 'database'
          ? 'Saved locations'
          : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && activeIndex >= 0 && suggestions[activeIndex]
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          aria-label={ariaLabel}
          value={value}
          onFocus={handleFocusOrClick}
          onClick={handleFocusOrClick}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          title={
            selectedLocation
              ? selectedLocation.displayLine
              : 'Search any country, state/region, province, city, municipality, or district'
          }
          className={`${className} pr-7`}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear location"
            onClick={() => {
              onClear();
              setSuggestions([]);
              setHasSearched(false);
              inputRef.current?.focus();
              setOpen(true);
              scheduleFetch('', true);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 w-full min-w-[260px] sm:min-w-[340px] max-h-80 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#111114] shadow-xl shadow-black/10 dark:shadow-black/40"
        >
          <div className="px-3 py-1.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            <span>
              {value.trim().length < 2
                ? 'Locations in your data'
                : 'Location suggestions'}
            </span>
            {loading ? (
              <Loader2 className="w-3 h-3 animate-spin text-[#0F766E] dark:text-[#2DD4BF]" />
            ) : sourceHint ? (
              <span className="normal-case tracking-normal">{sourceHint}</span>
            ) : null}
          </div>

          {error && (
            <div className="px-3 py-2.5 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {!error && loading && suggestions.length === 0 && (
            <div className="px-3 py-3 text-xs text-zinc-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E] dark:text-[#2DD4BF]" />
              <span>Searching countries, provinces, cities & municipalities...</span>
            </div>
          )}

          {!error && !loading && hasSearched && suggestions.length === 0 && (
            <div className="px-3 py-3 text-xs text-zinc-500 dark:text-zinc-400">
              {value.trim().length < 2
                ? 'Type a country, state/region, province, city, or municipality name.'
                : `No matching locations found for "${value.trim()}".`}
            </div>
          )}

          {suggestions.length > 0 && (
            <ul className="py-1 divide-y divide-zinc-100/70 dark:divide-zinc-800/60">
              {suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li key={item.id}>
                    <button
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={isActive}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        // Prevent blur before selection registers
                        e.preventDefault();
                        handleSelect(item);
                      }}
                      className={`w-full text-left px-3 py-2 flex items-start gap-2 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#0F766E]/10 dark:bg-[#14B8A6]/15'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                      <span className="min-w-0 text-xs leading-snug">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {item.name}
                        </span>
                        <span className="text-zinc-400 dark:text-zinc-500"> — </span>
                        <span className="font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                          {item.locationTypeLabel}
                        </span>
                        {item.hierarchy && (
                          <span className="text-zinc-500 dark:text-zinc-400">
                            , {item.hierarchy}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
