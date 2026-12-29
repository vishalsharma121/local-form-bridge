import { useState, useMemo } from 'react';
import {
  Briefcase,
  DollarSign,
  ExternalLink,
  Flame,
  ListTodo,
  GripVertical,
  Loader2
} from 'lucide-react';
import { resolveStageName } from '../../utils/stageResolver';
import { getDealColdStatus } from '../../utils/dealHealth';

/**
 * Interactive Sales Pipeline Kanban Board with drag-and-drop stage transitions,
 * Going Cold silence indicators, and 1-click Follow-up scheduling.
 */
export default function DealsKanbanBoard({
  deals = [],
  pipelines = [],
  selectedPipelineId = 'ALL',
  onSelectPipeline,
  onSelectDeal,
  onMoveDealStage,
  onScheduleFollowUp,
  getHandlerBadge,
  canEdit = true,
  canCreateTask = true,
  movingDealId = null
}) {
  const [draggedDealId, setDraggedDealId] = useState(null);
  const [dragOverStageId, setDragOverStageId] = useState(null);
  const [renderNowMs] = useState(() => Date.now());

  const activePipeline = useMemo(() => {
    if (!pipelines || pipelines.length === 0) return null;
    if (selectedPipelineId && selectedPipelineId !== 'ALL') {
      const matched = pipelines.find(p => String(p.id) === String(selectedPipelineId));
      if (matched) return matched;
    }
    const upwork = pipelines.find(p => (p.label || '').toLowerCase().includes('upwork'));
    return upwork || pipelines[0];
  }, [pipelines, selectedPipelineId]);

  const stageColumns = useMemo(() => {
    if (!activePipeline) return [];
    const stages = activePipeline.stages || [];
    const pipeDeals = deals.filter(d => String(d.pipeline || '') === String(activePipeline.id));

    return stages.map((stage) => {
      const items = pipeDeals
        .filter(d => String(d.dealstage || '') === String(stage.id))
        .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
      const totalAmount = items.reduce((sum, item) => {
        const amt = parseFloat(String(item.amount || '0').replace(/[^0-9.]/g, ''));
        return sum + (Number.isFinite(amt) ? amt : 0);
      }, 0);

      return {
        ...stage,
        items,
        totalAmount
      };
    });
  }, [activePipeline, deals]);

  if (!activePipeline) {
    return (
      <div className="p-10 text-center text-xs text-slate-400">
        No sales pipelines available for Kanban view.
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 p-3.5 gap-3 bg-slate-50/50">
      {/* Pipeline Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {pipelines.map((p) => {
            const isActive = String(p.id) === String(activePipeline.id);
            const count = deals.filter(d => String(d.pipeline || '') === String(p.id)).length;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPipeline && onSelectPipeline(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-600 hover:text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                {p.label} <span className={`ml-1 ${isActive ? 'text-amber-300' : 'text-slate-400'}`}>({count})</span>
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-semibold text-slate-400">
          {canEdit ? 'Drag cards across columns to update HubSpot stage' : 'Read-only pipeline board'}
        </span>
      </div>

      {/* Horizontal Scrollable Stage Columns */}
      <div className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden flex gap-3 pb-2">
        {stageColumns.map((col) => {
          const isDropActive = dragOverStageId === col.id;
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                if (!canEdit || !draggedDealId) return;
                e.preventDefault();
                if (dragOverStageId !== col.id) setDragOverStageId(col.id);
              }}
              onDragLeave={() => {
                if (dragOverStageId === col.id) setDragOverStageId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverStageId(null);
                if (!canEdit || !draggedDealId) return;
                const dealObj = deals.find(d => String(d.id) === String(draggedDealId));
                setDraggedDealId(null);
                if (dealObj && String(dealObj.dealstage) !== String(col.id) && onMoveDealStage) {
                  onMoveDealStage(dealObj, col.id);
                }
              }}
              className={`w-[285px] shrink-0 rounded-2xl border flex flex-col max-h-full transition-all ${
                isDropActive
                  ? 'bg-orange-50/70 border-[#EE3124] ring-2 ring-[#EE3124]/20'
                  : 'bg-slate-100/80 border-slate-200/80'
              }`}
            >
              {/* Column Header */}
              <div className="px-3.5 py-2.5 border-b border-slate-200/80 bg-white/90 rounded-t-2xl shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 truncate" title={col.label}>
                    {col.label}
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black border border-slate-200">
                    {col.items.length}
                  </span>
                </div>
                <div className="text-[11px] font-bold text-emerald-700 mt-0.5 flex items-center gap-1">
                  <DollarSign className="w-3 h-3 text-emerald-600" />
                  <span>${col.totalAmount.toLocaleString()}</span>
                </div>
              </div>

              {/* Cards Stack */}
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {col.items.length === 0 ? (
                  <div className="py-8 text-center text-[11px] text-slate-400 border border-dashed border-slate-200 rounded-xl bg-white/50">
                    No deals in stage
                  </div>
                ) : (
                  col.items.map((d) => {
                    const stageLabel = resolveStageName(d.dealstage, pipelines) || col.label;
                    const cold = getDealColdStatus(d, stageLabel, renderNowMs);
                    const amt = Number(d.amount || 0);
                    const isMoving = String(movingDealId || '') === String(d.id);

                    return (
                      <div
                        key={d.id}
                        draggable={canEdit && !isMoving}
                        onDragStart={() => setDraggedDealId(String(d.id))}
                        onDragEnd={() => {
                          setDraggedDealId(null);
                          setDragOverStageId(null);
                        }}
                        className={`bg-white rounded-xl p-3 border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-slate-300 transition-all space-y-2 ${
                          canEdit ? 'cursor-grab active:cursor-grabbing' : ''
                        } ${isMoving ? 'opacity-60' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectDeal && onSelectDeal(d)}
                            className="text-left text-xs font-extrabold text-slate-900 hover:text-[#EE3124] line-clamp-2 cursor-pointer flex-1"
                          >
                            {d.dealname || 'Unnamed Deal'}
                          </button>
                          {isMoving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EE3124] shrink-0 mt-0.5" />
                          ) : canEdit ? (
                            <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                          ) : (
                            <Briefcase className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-black font-mono">
                            ${amt.toLocaleString()}
                          </span>
                          {cold.isCold && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border inline-flex items-center gap-1 ${cold.badgeClass}`}
                              title="Open deal with 3+ days since last client reply or creation"
                            >
                              <Flame className="w-2.5 h-2.5" />
                              {cold.label}
                            </span>
                          )}
                        </div>

                        {getHandlerBadge && (
                          <div className="pt-0.5">{getHandlerBadge(d)}</div>
                        )}

                        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
                          {canCreateTask && onScheduleFollowUp ? (
                            <button
                              type="button"
                              onClick={() => onScheduleFollowUp({ deal: d })}
                              className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-[#00A389] text-[#007a8c] hover:text-white border border-teal-200 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              title="Create a follow-up task for this deal"
                            >
                              <ListTodo className="w-3 h-3" />
                              <span>+ Follow-up</span>
                            </button>
                          ) : (
                            <span />
                          )}

                          {d.platform_thread_url && (
                            <a
                              href={d.platform_thread_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 text-[10px] font-bold inline-flex items-center gap-1"
                              title="Open Upwork / Thread URL"
                            >
                              <span>Thread</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
