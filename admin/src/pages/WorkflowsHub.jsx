import { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Zap, PlayCircle, Send, AlertTriangle, Plus, Sparkles } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';
import AutomationsList from './AutomationsList';

export default function WorkflowsHub() {
  const navigate = useNavigate();
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [kpis, setKpis] = useState({
    activeWorkflows: 0,
    draftWorkflows: 0,
    pausedWorkflows: 0,
    totalWorkflows: 0,
    runs24h: 0,
    runsCompleted24h: 0,
    runsRunning24h: 0,
    messagesDispatched: 0,
    waDispatched: 0,
    emailDispatched: 0,
    failedSteps: 0,
    failedRuns: 0,
    failedLogs: 0,
  });

  const handleMetricsLoaded = useCallback(({ automations = [], runs = [], logs = [] }) => {
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;

    let activeWorkflows = 0;
    let draftWorkflows = 0;
    let pausedWorkflows = 0;
    for (const a of automations) {
      if (a.status === 'Active') activeWorkflows += 1;
      else if (a.status === 'Paused') pausedWorkflows += 1;
      else draftWorkflows += 1;
    }

    let runs24h = 0;
    let runsCompleted24h = 0;
    let runsRunning24h = 0;
    let failedRuns = 0;
    for (const r of runs) {
      const started = r.started_at ? new Date(r.started_at).getTime() : 0;
      if (started >= cutoff24h) {
        runs24h += 1;
        if (r.status === 'completed') runsCompleted24h += 1;
        if (r.status === 'running' || r.status === 'waiting') runsRunning24h += 1;
      }
      if (r.status === 'failed') failedRuns += 1;
    }

    let waDispatched = 0;
    let emailDispatched = 0;
    let failedLogs = 0;
    for (const l of logs) {
      if (l.status === 'Failed' || l.status === 'Bounced') {
        failedLogs += 1;
      } else {
        if (l.channel === 'WhatsApp') waDispatched += 1;
        else emailDispatched += 1;
      }
    }

    setKpis({
      activeWorkflows,
      draftWorkflows,
      pausedWorkflows,
      totalWorkflows: automations.length,
      runs24h,
      runsCompleted24h,
      runsRunning24h,
      messagesDispatched: waDispatched + emailDispatched,
      waDispatched,
      emailDispatched,
      failedSteps: failedRuns + failedLogs,
      failedRuns,
      failedLogs,
    });
  }, []);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        icon={Zap}
        title="Workflows Automation Hub"
        subtitle="Build visual 2D customer journeys, toggle triggers live, and inspect step-by-step execution logs."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRecipeModalOpen(true)}
              className="sw-btn-secondary"
            >
              <Sparkles className="w-4 h-4 text-[#e8a83a]" />
              + New From Recipe
            </button>
            <button
              type="button"
              onClick={() => navigate('/automations/new')}
              className="sw-btn-primary"
            >
              <Plus className="w-4 h-4" />
              + New Blank Workflow
            </button>
          </div>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <BreakdownStatCard
          title="Active Workflows"
          value={kpis.activeWorkflows}
          subtitle={`${kpis.totalWorkflows} total journeys`}
          icon={Zap}
          defaultExpanded={false}
          segments={[
            { id: 'active', label: 'Active', value: kpis.activeWorkflows, color: '#0a5a32' },
            { id: 'draft', label: 'Draft', value: kpis.draftWorkflows, color: '#e8a83a' },
            { id: 'paused', label: 'Paused', value: kpis.pausedWorkflows, color: '#64748b' },
          ]}
        />

        <BreakdownStatCard
          title="Runs Last 24h"
          value={kpis.runs24h}
          subtitle="Enrolled journeys in past 24h"
          icon={PlayCircle}
          defaultExpanded={false}
          segments={[
            { id: 'completed', label: 'Completed', value: kpis.runsCompleted24h, color: '#10b981' },
            { id: 'running', label: 'Running / Waiting', value: kpis.runsRunning24h, color: '#0284c7' },
          ]}
        />

        <BreakdownStatCard
          title="Messages Dispatched"
          value={kpis.messagesDispatched}
          subtitle="WhatsApp & Email actions sent"
          icon={Send}
          defaultExpanded={false}
          segments={[
            { id: 'wa', label: 'WhatsApp', value: kpis.waDispatched, color: '#0a5a32' },
            { id: 'email', label: 'Email', value: kpis.emailDispatched, color: '#0284c7' },
          ]}
        />

        <BreakdownStatCard
          title="Failed Steps"
          value={kpis.failedSteps}
          subtitle="Requires inspection in History"
          icon={AlertTriangle}
          defaultExpanded={false}
          delta={
            kpis.failedSteps === 0
              ? { value: 'Healthy', tone: 'positive' }
              : { value: 'Check logs', tone: 'negative' }
          }
          segments={[
            { id: 'runs', label: 'Failed Runs', value: kpis.failedRuns, color: '#dc2626' },
            { id: 'logs', label: 'Failed Dispatches', value: kpis.failedLogs, color: '#d97706' },
          ]}
        />
      </div>

      {/* Unified Workflow List + Runs + Recipe Modal + Execution History Slide-Over */}
      <AutomationsList
        embedded
        hideActionButtons
        recipeModalOpenExternal={recipeModalOpen}
        onRecipeModalCloseExternal={() => setRecipeModalOpen(false)}
        onMetricsLoaded={handleMetricsLoaded}
      />
    </div>
  );
}
