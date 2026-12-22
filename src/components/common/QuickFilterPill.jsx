import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, X } from 'lucide-react';

/**
 * HubSpot-style compact toolbar quick-filter pill with portaled searchable single/multi-select menu.
 */
export default function QuickFilterPill({
  label,
  options = [],
  value,
  onChange,
  multiple = true,
  emptyValue = 'ALL',
  searchPlaceholder = 'Search...',
  headerAction = null
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 256, maxHeight: 260 });
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);

  const selectedList = useMemo(() => {
    if (!multiple) return [];
    return Array.isArray(value) ? value.map(String) : [];
  }, [multiple, value]);

  const activeCount = multiple
    ? selectedList.length
    : (value && value !== emptyValue ? 1 : 0);

  const isActive = activeCount > 0;

  const activeSingleLabel = useMemo(() => {
    if (multiple || !isActive) return '';
    return options.find(o => String(o.value) === String(value))?.label || String(value);
  }, [multiple, isActive, options, value]);

  const computePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.max(240, Math.min(300, rect.width + 110));
    const left = Math.min(rect.left, Math.max(12, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(250, (openUp ? spaceAbove : spaceBelow) - 70));
    return {
      left,
      width,
      maxHeight,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6, top: 'auto' }
        : { top: rect.bottom + 6, bottom: 'auto' })
    };
  }, []);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setSearch('');
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    const onOutside = (e) => {
      if (btnRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      closeMenu();
    };
    const onScrollOrResize = () => {
      const p = computePos();
      if (p) setMenuPos(p);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isOpen, computePos, closeMenu]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o =>
      (o.label || '').toLowerCase().includes(q) ||
      (o.sublabel || '').toLowerCase().includes(q)
    );
  }, [options, search]);

  const toggleOption = (optVal) => {
    const strVal = String(optVal);
    if (!multiple) {
      onChange(strVal);
      closeMenu();
      return;
    }
    const exists = selectedList.includes(strVal);
    const next = exists
      ? selectedList.filter(v => v !== strVal)
      : [...selectedList, strVal];
    onChange(next);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange(multiple ? [] : emptyValue);
  };

  return (
    <div ref={btnRef} className="inline-flex items-center">
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (isOpen) {
            closeMenu();
          } else {
            const p = computePos();
            if (p) setMenuPos(p);
            setIsOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (isOpen) closeMenu();
            else {
              const p = computePos();
              if (p) setMenuPos(p);
              setIsOpen(true);
            }
          }
        }}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer select-none transition-all ${
          isActive
            ? 'bg-teal-50 border-[#0091ae]/40 text-[#007a8c]'
            : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
        }`}
      >
        <span>
          {label}
          {isActive && (multiple ? ` (${activeCount})` : `: ${activeSingleLabel}`)}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        {isActive && (
          <button
            type="button"
            onClick={handleClear}
            title={`Clear ${label}`}
            className="ml-0.5 p-0.5 rounded-full hover:bg-[#0091ae]/15 text-[#007a8c] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            left: menuPos.left,
            width: menuPos.width,
            top: menuPos.top,
            bottom: menuPos.bottom
          }}
          className="z-[10050] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
        >
          {(options.length >= 6 || headerAction) && (
            <div className="p-2 bg-slate-50/80 border-b border-slate-200 space-y-1.5">
              {options.length >= 6 && (
                <div className="relative">
                  <input
                    ref={inputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-300 focus:border-[#0091ae] rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              )}
              {headerAction && (
                <div onClick={() => !multiple && closeMenu()}>
                  {headerAction}
                </div>
              )}
            </div>
          )}

          <div style={{ maxHeight: menuPos.maxHeight }} className="overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                No matching options
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const optVal = String(opt.value);
                const checked = multiple
                  ? selectedList.includes(optVal)
                  : String(value) === optVal;

                return (
                  <button
                    key={optVal}
                    type="button"
                    onClick={() => toggleOption(optVal)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2.5 transition-colors cursor-pointer ${
                      checked ? 'bg-teal-50/70 text-[#007a8c] font-bold' : 'text-slate-700 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    {multiple ? (
                      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        checked ? 'bg-[#00A389] border-[#00A389] text-white' : 'border-slate-300 bg-white'
                      }`}>
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    ) : (
                      <span className="w-4 flex items-center justify-center shrink-0">
                        {checked && <Check className="w-3.5 h-3.5 text-[#00A389]" />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="text-[10px] text-slate-400 truncate font-normal">{opt.sublabel}</div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {isActive && (
            <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500">
                {multiple ? `${activeCount} selected` : 'Filter active'}
              </span>
              <button
                type="button"
                onClick={handleClear}
                className="text-[11px] font-bold text-[#00A389] hover:text-[#008f77] cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
