import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Search, Globe, Check } from 'lucide-react';
import { COUNTRIES } from '../data/countries';
import { CountryOption } from '../types';

interface CountrySelectorProps {
  value: CountryOption;
  onChange: (country: CountryOption) => void;
  mode?: 'country' | 'dialCode';
  disabled?: boolean;
}

export const CountrySelector: React.FC<CountrySelectorProps> = ({
  value,
  onChange,
  mode = 'country',
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = COUNTRIES.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.iso.toLowerCase().includes(q) ||
      c.dialCode.toLowerCase().includes(q)
    );
  });

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 bg-[#0b0914] border border-purple-500/25 hover:border-purple-400/50 focus:outline-none focus:ring-2 focus:ring-purple-500/40 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 transition-colors ${
          disabled ? 'opacity-50 cursor-not-allowed' : ''
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          <Globe className="w-4 h-4 text-purple-400 shrink-0" />
          {mode === 'country' ? (
            <span className="truncate">
              {value.name} <span className="text-purple-300 font-mono text-xs ml-1">({value.dialCode})</span>
            </span>
          ) : (
            <span className="font-mono text-purple-200 font-medium whitespace-nowrap">
              {value.iso} {value.dialCode}
            </span>
          )}
        </span>
        <ChevronDown className={`w-4 h-4 text-purple-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-2 z-50 min-w-[260px] rounded-2xl bg-[#110d1e] border border-purple-500/30 shadow-2xl shadow-black/80 overflow-hidden">
          <div className="p-2.5 border-b border-purple-500/20">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search country or +code..."
                className="w-full bg-[#090710] border border-purple-500/25 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-purple-950/50">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">No matching countries found.</div>
            ) : (
              filtered.map((country) => {
                const isSelected = country.iso === value.iso;
                return (
                  <button
                    key={country.iso}
                    type="button"
                    onClick={() => {
                      onChange(country);
                      setOpen(false);
                      setSearch('');
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 text-xs transition-colors ${
                      isSelected ? 'bg-purple-600/25 text-white font-semibold' : 'text-slate-300 hover:bg-purple-900/30'
                    }`}
                  >
                    <span className="truncate">
                      <span className="font-mono text-[11px] text-purple-400 mr-2">{country.iso}</span>
                      {country.name}
                    </span>
                    <span className="flex items-center gap-2 shrink-0 font-mono text-purple-300">
                      {country.dialCode}
                      {isSelected && <Check className="w-3.5 h-3.5 text-purple-300" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
