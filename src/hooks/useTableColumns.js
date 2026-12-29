import { useState, useMemo, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';

/**
 * Sanitizes a list of column IDs against available column definitions,
 * removing unknown IDs, deduplicating, and keeping pinned columns present.
 */
export function normalizeColumnSelection(candidateIds, columnDefs) {
  const validMap = new Map(columnDefs.map(c => [c.id, c]));
  const defaults = columnDefs.filter(c => c.defaultVisible !== false).map(c => c.id);
  const source = Array.isArray(candidateIds) && candidateIds.length > 0 ? candidateIds : defaults;

  const seen = new Set();
  const normalized = [];
  for (const id of source) {
    if (validMap.has(id) && !seen.has(id)) {
      seen.add(id);
      normalized.push(id);
    }
  }

  for (const def of columnDefs) {
    if (def.pinned && !seen.has(def.id)) {
      seen.add(def.id);
      normalized.unshift(def.id);
    }
  }

  return normalized.length > 0 ? normalized : defaults;
}

/**
 * Shared hook managing column visibility, ordering, localStorage cache, and per-user DB sync.
 */
export function useTableColumns(tableKey, columnDefs) {
  const { user, saveTablePreference } = useAuth();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const storageKey = `lfb_table_cols_${user?.id || user?.userId || 'guest'}_${tableKey}`;
  const serverCols = user?.table_preferences?.[tableKey];

  const [visibleColumnIds, setVisibleColumnIds] = useState(() => {
    if (Array.isArray(serverCols) && serverCols.length > 0) {
      return normalizeColumnSelection(serverCols, columnDefs);
    }
    try {
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        return normalizeColumnSelection(JSON.parse(cached), columnDefs);
      }
    } catch {
      // Ignore invalid JSON
    }
    return normalizeColumnSelection(null, columnDefs);
  });

  // Sync when authenticated user profile or saved DB preference changes
  useEffect(() => {
    const t = setTimeout(() => {
      if (Array.isArray(serverCols) && serverCols.length > 0) {
        const next = normalizeColumnSelection(serverCols, columnDefs);
        setVisibleColumnIds(next);
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return;
      }

      try {
        const cached = localStorage.getItem(storageKey);
        if (cached) {
          setVisibleColumnIds(normalizeColumnSelection(JSON.parse(cached), columnDefs));
          return;
        }
      } catch {
        // Ignore storage errors
      }
      setVisibleColumnIds(normalizeColumnSelection(null, columnDefs));
    }, 0);
    return () => clearTimeout(t);
  }, [serverCols, storageKey, columnDefs]);

  const visibleColumns = useMemo(() => {
    const defMap = new Map(columnDefs.map(c => [c.id, c]));
    return visibleColumnIds.map(id => defMap.get(id)).filter(Boolean);
  }, [visibleColumnIds, columnDefs]);

  const saveColumns = useCallback(async (nextIds) => {
    const normalized = normalizeColumnSelection(nextIds, columnDefs);
    setVisibleColumnIds(normalized);
    try {
      localStorage.setItem(storageKey, JSON.stringify(normalized));
    } catch {
      // Ignore quota errors
    }

    setIsSaving(true);
    try {
      await saveTablePreference(tableKey, normalized);
    } finally {
      setIsSaving(false);
    }
  }, [columnDefs, storageKey, saveTablePreference, tableKey]);

  const resetColumns = useCallback(async () => {
    const defaults = normalizeColumnSelection(null, columnDefs);
    await saveColumns(defaults);
  }, [columnDefs, saveColumns]);

  return {
    visibleColumnIds,
    visibleColumns,
    isSettingsOpen,
    setIsSettingsOpen,
    saveColumns,
    resetColumns,
    isSaving
  };
}
