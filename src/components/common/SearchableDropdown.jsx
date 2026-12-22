import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, Check, X } from 'lucide-react';

/**
 * Reusable HubSpot-style searchable single-select or multi-select checkbox dropdown.
 * Supports `{ value, label, sublabel? }` options, optional clear/empty option, and inline chip badges.
 */
export default function SearchableDropdown({
  options = [],
  value,
  onChange,
  multiple = false,
  placeholder = '',
  searchPlaceholder = 'Search',
  emptyOption = null,
  disabled = false,
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuStyle, setMenuStyle] = useState({ top: 0, left: 0, width: 240, maxListHeight: 224 });
  const containerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedArray = useMemo(() => {
    if (!multiple) return [];
    if (Array.isArray(value)) return value.map(String).filter(Boolean);
    if (typeof value === 'string') return value.split(';').map(s => s.trim()).filter(Boolean);
    return [];
  }, [multiple, value]);

  const computeMenuStyle = useCallback(() => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const availSpace = openUpward ? spaceAbove : spaceBelow;
    const maxListHeight = Math.max(120, Math.min(224, availSpace - 68));

    return {
      left: rect.left,
      width: rect.width,
      maxListHeight,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 6, top: 'auto' }
        : { top: rect.bottom + 6, bottom: 'auto' })
    };
  }, []);

  const closeDropdown = useCallback(() => {
    setIsOpen(false);
    setSearch('');
  }, []);

  const toggleDropdown = () => {
    if (isOpen) {
      closeDropdown();
    } else {
      const coords = computeMenuStyle();
      if (coords) setMenuStyle(coords);
      setIsOpen(true);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      const inTrigger = containerRef.current && containerRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) {
        closeDropdown();
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') closeDropdown();
    };
    const handleReposition = () => {
      const coords = computeMenuStyle();
      if (coords) setMenuStyle(coords);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isOpen, closeDropdown, computeMenuStyle]);

  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      const id = requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [isOpen]);

  const normalizedOptions = useMemo(() => {
    const clean = (options || []).filter(o => o && o.value !== '');
    return emptyOption ? [emptyOption, ...clean] : clean;
  }, [options, emptyOption]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter(o => {
      const lbl = String(o.label || o.value || '').toLowerCase();
      const sub = String(o.sublabel || '').toLowerCase();
      return lbl.includes(q) || sub.includes(q);
    });
  }, [normalizedOptions, search]);

  const selectedSingleOption = useMemo(() => {
    if (multiple) return null;
    const strVal = value === undefined || value === null ? '' : String(value);
    if (emptyOption && strVal === String(emptyOption.value)) return emptyOption;
    const matched = normalizedOptions.find(o => String(o.value) === strVal);
    if (matched) return matched;
    return strVal ? { value: strVal, label: strVal } : null;
  }, [multiple, value, normalizedOptions, emptyOption]);

  const handleToggleMulti = (optVal) => {
    const key = String(optVal);
    const next = selectedArray.includes(key)
      ? selectedArray.filter(v => v !== key)
      : [...selectedArray, key];
    onChange(next);
  };

  const handleSelectSingle = (optVal) => {
    onChange(String(optVal));
    closeDropdown();
  };

  const getOptionLabel = (val) => {
    const match = normalizedOptions.find(o => String(o.value) === String(val));
    return match?.label || val;
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) toggleDropdown();
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            toggleDropdown();
          }
        }}
        className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
          disabled
            ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
            : isOpen
              ? 'bg-white border-[#00A389] ring-2 ring-[#00A389]/20 cursor-pointer'
              : 'bg-white border-slate-300 hover:border-slate-400 cursor-pointer'
        }`}
      >
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
          {multiple ? (
            selectedArray.length > 0 ? (
              selectedArray.map(val => (
                <span
                  key={val}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold max-w-full"
                >
                  <span className="truncate max-w-[180px]">{getOptionLabel(val)}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleMulti(val);
                    }}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                    aria-label={`Remove ${getOptionLabel(val)}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))
            ) : (
              <span className="text-slate-400 text-xs sm:text-sm truncate">{placeholder}</span>
            )
          ) : (
            <span
              className={`text-xs sm:text-sm truncate ${
                selectedSingleOption && selectedSingleOption.value !== ''
                  ? 'text-slate-900 font-medium'
                  : 'text-slate-400'
              }`}
            >
              {selectedSingleOption ? selectedSingleOption.label : placeholder}
            </span>
          )}
        </div>

        <ChevronDown
          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#00A389]' : ''
          }`}
        />
      </div>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            left: menuStyle.left,
            width: menuStyle.width,
            top: menuStyle.top,
            bottom: menuStyle.bottom
          }}
          className="z-[10050] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
        >
          {/* Search Input matching HubSpot drawer dropdown */}
          <div className="p-2 bg-slate-50/80 border-b border-slate-200">
            <div className="relative">
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-3.5 pr-9 py-2 bg-white border-2 border-[#0091ae] rounded-full text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
              />
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* Options List */}
          <div style={{ maxHeight: menuStyle.maxListHeight }} className="overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <div className="px-4 py-4 text-center text-xs text-slate-500">
                No options matching &ldquo;{search}&rdquo;
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const optVal = String(opt.value);
                const isSelected = multiple
                  ? selectedArray.includes(optVal)
                  : String(value ?? '') === optVal;

                return (
                  <button
                    key={optVal || '__empty__'}
                    type="button"
                    onClick={() => (multiple ? handleToggleMulti(optVal) : handleSelectSingle(optVal))}
                    className={`w-full px-3.5 py-2 text-left transition-colors flex items-start gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'bg-[#eaf0f6]/80 text-slate-900'
                        : 'hover:bg-slate-100/80 text-slate-800'
                    }`}
                  >
                    {multiple && (
                      <span
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#0091ae] border-[#0091ae] text-white'
                            : 'bg-white border-slate-400'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className={`text-xs sm:text-sm truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {opt.label || optVal}
                      </div>
                      {opt.sublabel && (
                        <div className="text-[11px] text-slate-500 truncate">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>

                    {!multiple && isSelected && (
                      <Check className="w-4 h-4 text-[#0091ae] shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
