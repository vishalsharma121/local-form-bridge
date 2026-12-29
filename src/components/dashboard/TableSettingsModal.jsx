import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  SlidersHorizontal,
  Search,
  X,
  GripVertical,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Check,
  Lock
} from 'lucide-react';

export function TableSettingsButton({ onClick, visibleCount, totalCount }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-700 text-xs font-bold transition-all inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
      title="Customize visible columns & order"
    >
      <SlidersHorizontal className="w-3.5 h-3.5 text-[#EE3124]" />
      <span>Table Settings</span>
      {typeof visibleCount === 'number' && typeof totalCount === 'number' && (
        <span className="px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-extrabold text-slate-500">
          {visibleCount}/{totalCount}
        </span>
      )}
    </button>
  );
}

/**
 * HubSpot-style 2-pane Table Settings modal for toggling column visibility and dragging/reordering columns.
 */
export default function TableSettingsModal({
  isOpen,
  onClose,
  title = 'Table Settings',
  subtitle = 'Choose which columns appear in this table and drag to arrange their order.',
  columnDefs = [],
  selectedIds = [],
  onSave,
  onReset,
  isSaving = false
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [draftIds, setDraftIds] = useState(selectedIds);
  const [draggedIdx, setDraggedIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const t = setTimeout(() => {
      setDraftIds(selectedIds);
      setSearchQuery('');
      setDraggedIdx(null);
      setDragOverIdx(null);
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen, selectedIds]);

  const defMap = useMemo(() => new Map(columnDefs.map(c => [c.id, c])), [columnDefs]);

  const filteredDefs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return columnDefs;
    return columnDefs.filter(
      c => c.label.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q)
    );
  }, [columnDefs, searchQuery]);

  if (!isOpen) return null;

  const toggleColumn = (col) => {
    if (col.pinned) return;
    setDraftIds(prev => (
      prev.includes(col.id)
        ? prev.filter(id => id !== col.id)
        : [...prev, col.id]
    ));
  };

  const moveColumn = (index, delta) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= draftIds.length) return;
    setDraftIds(prev => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const handleDrop = (targetIdx) => {
    if (draggedIdx === null || draggedIdx === targetIdx) {
      setDraggedIdx(null);
      setDragOverIdx(null);
      return;
    }
    setDraftIds(prev => {
      const next = [...prev];
      const [moved] = next.splice(draggedIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDraggedIdx(null);
    setDragOverIdx(null);
  };

  const handleSave = async () => {
    await onSave(draftIds);
    onClose();
  };

  const handleReset = async () => {
    const defaults = columnDefs.filter(c => c.defaultVisible !== false).map(c => c.id);
    setDraftIds(defaults);
    if (onReset) {
      await onReset();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/45 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[88vh] flex flex-col animate-modal-pop">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#F7941D] to-[#EE3124] text-white flex items-center justify-center shadow-md shadow-orange-600/20 shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900">{title}</h3>
              <p className="text-xs text-slate-500 font-medium">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Pane HubSpot Body */}
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 flex-1 min-h-0 overflow-hidden">
          {/* Left Pane: Choose Columns */}
          <div className="flex flex-col min-h-0 p-5 space-y-3 overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Available Columns ({columnDefs.length})
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                Check to display
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search columns..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EE3124]/15 focus:border-[#EE3124] text-slate-800 font-medium"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[220px] max-h-[380px]">
              {filteredDefs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 font-medium">
                  No columns match &quot;{searchQuery}&quot;
                </div>
              ) : (
                filteredDefs.map((col) => {
                  const isChecked = draftIds.includes(col.id);
                  return (
                    <label
                      key={col.id}
                      onClick={(e) => {
                        if (col.pinned) e.preventDefault();
                      }}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-all text-xs ${
                        col.pinned
                          ? 'bg-slate-50 border-slate-200/80 cursor-not-allowed opacity-85'
                          : isChecked
                            ? 'bg-emerald-50/60 border-emerald-200 cursor-pointer'
                            : 'bg-white border-slate-200/70 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={col.pinned}
                        onChange={() => toggleColumn(col)}
                        className="w-4 h-4 rounded text-[#00A389] focus:ring-[#00A389] border-slate-300 mt-0.5 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 truncate">{col.label}</span>
                          {col.pinned && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-200/80 text-slate-600 text-[10px] font-bold shrink-0">
                              <Lock className="w-2.5 h-2.5" />
                              Required
                            </span>
                          )}
                        </div>
                        {col.description && (
                          <span className="text-[11px] text-slate-500 block mt-0.5 leading-snug">
                            {col.description}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Selected & Order */}
          <div className="flex flex-col min-h-0 p-5 space-y-3 bg-slate-50/40 overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Selected Columns ({draftIds.length})
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                Drag or use arrows to reorder
              </span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[220px] max-h-[420px]">
              {draftIds.map((id, idx) => {
                const col = defMap.get(id);
                if (!col) return null;
                const isDragOver = dragOverIdx === idx && draggedIdx !== idx;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDraggedIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverIdx(idx);
                    }}
                    onDragLeave={() => setDragOverIdx(null)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={() => {
                      setDraggedIdx(null);
                      setDragOverIdx(null);
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-white text-xs transition-all select-none cursor-grab active:cursor-grabbing ${
                      isDragOver
                        ? 'border-[#EE3124] ring-2 ring-[#EE3124]/20 shadow-sm'
                        : draggedIdx === idx
                          ? 'opacity-50 border-slate-300'
                          : 'border-slate-200/90 hover:border-slate-300 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="w-5 h-5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-slate-800 truncate">{col.label}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveColumn(idx, -1)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        title="Move left / up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftIds.length - 1}
                        onClick={() => moveColumn(idx, 1)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        title="Move right / down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {!col.pinned ? (
                        <button
                          type="button"
                          onClick={() => toggleColumn(col)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Hide column"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="p-1 text-slate-300" title="Pinned column">
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-400">
                <span className="font-bold">Actions (Details, Edit, Delete)</span>
                <span className="text-[10px] font-bold uppercase tracking-wider">Pinned Right</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Defaults</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || draftIds.length === 0}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white font-bold text-xs shadow-md shadow-orange-600/20 transition-all cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Table Settings'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
