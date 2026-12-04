import {
  X,
  Sparkles,
  ArrowRight,
  GitBranch,
} from 'lucide-react';
import { WORKFLOW_RECIPES } from './workflowConstants';

export default function WorkflowTemplatesModal({ isOpen, onClose, onSelectRecipe }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] border border-[#cbe0d3] text-[#0a5a32] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#112018]">
                Pre-Built E-Commerce Workflow Recipes
              </h2>
              <p className="text-xs text-[#52645a]">
                One-click templates ready to customize on the 2D workflow canvas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#52645a] hover:text-[#112018] hover:bg-[#eaf3ee]"
            aria-label="Close templates modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {WORKFLOW_RECIPES.map((recipe) => {
            const Icon = recipe.icon;
            const stepCount = recipe.nodes.filter((n) => n.type !== 'triggerNode').length;
            const hasBranch = recipe.nodes.some((n) => n.type === 'conditionNode');

            return (
              <div
                key={recipe.id}
                className="sw-card p-5 flex flex-col justify-between gap-4 hover:border-[#0a5a32]/50 transition-all"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${recipe.tone}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${recipe.tone}`}>
                      {recipe.badge}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#112018]">{recipe.name}</h3>
                  <p className="text-xs text-[#52645a] mt-1.5 leading-relaxed">
                    {recipe.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#e1ebe4] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-medium text-[#52645a]">
                    <span className="font-mono bg-[#eaf3ee] text-[#0a5a32] px-2 py-0.5 rounded border border-[#cbe0d3]">
                      {recipe.trigger_event}
                    </span>
                    <span>{stepCount} nodes</span>
                    {hasBranch && (
                      <span className="inline-flex items-center gap-1 text-purple-700 font-semibold">
                        <GitBranch className="w-3 h-3" />
                        Branched
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectRecipe(recipe);
                      onClose();
                    }}
                    className="sw-btn-primary text-xs py-1.5 px-3"
                  >
                    Use Recipe
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
