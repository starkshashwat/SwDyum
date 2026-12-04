import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../lib/apiClient';
import { toast } from 'react-hot-toast';
import {
  Plus,
  Copy,
  Zap,
  PlayCircle,
  FileText,
  AlertCircle,
  Search,
  RefreshCw,
  Mail,
  MessageSquare,
  Sparkles,
  WifiOff,
  Loader2,
  History,
  GitBranch,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import StatusBadge from '../components/ui/StatusBadge';
import EmptyState from '../components/ui/EmptyState';
import SlideOverSheet from '../components/ui/SlideOverSheet';
import WorkflowTemplatesModal from './workflows/WorkflowTemplatesModal';
import { TRIGGER_LABELS } from './workflows/workflowConstants';

function recipeToStepsPayload(recipe) {
  return (recipe?.nodes || [])
    .filter((n) => n.type !== 'triggerNode')
    .map((n, idx) => ({
      step_order: n.data?.step_order || idx + 1,
      step_type: n.data?.step_type || 'Wait',
      config: n.data?.config || {},
    }));
}

function getNodeCount(auto) {
  if (Array.isArray(auto.canvas_nodes) && auto.canvas_nodes.length > 0) {
    return auto.canvas_nodes.filter((n) => n.type !== 'triggerNode').length;
  }
  if (Array.isArray(auto.automation_steps) && auto.automation_steps[0]?.count !== undefined) {
    return Number(auto.automation_steps[0].count || 0);
  }
  if (Array.isArray(auto.automation_steps)) {
    return auto.automation_steps.length;
  }
  return 0;
}

export default function AutomationsList({
  embedded = false,
  hideActionButtons = false,
  recipeModalOpenExternal,
  onRecipeModalCloseExternal,
  onMetricsLoaded,
}) {
  const [activeTab, setActiveTab] = useState('workflows'); // 'workflows' | 'runs' | 'logs' | 'templates'
  const [automations, setAutomations] = useState([]);
  const [runs, setRuns] = useState([]);
  const [logs, setLogs] = useState([]);
  const [emailTemplates, setEmailTemplates] = useState([]);
  const [waTemplates, setWaTemplates] = useState([]);

  const [isLoading, setIsLoading] = useState(true);
  const [backendError, setBackendError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [togglingId, setTogglingId] = useState(null);
  const [isRecipesOpen, setIsRecipesOpen] = useState(false);
  const [creatingFromRecipe, setCreatingFromRecipe] = useState(false);

  // Execution History Slide-Over
  const [historyWorkflow, setHistoryWorkflow] = useState(null);
  const [historyRuns, setHistoryRuns] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const navigate = useNavigate();

  const effectiveRecipesOpen =
    recipeModalOpenExternal !== undefined ? recipeModalOpenExternal : isRecipesOpen;
  const closeRecipesModal = () => {
    setIsRecipesOpen(false);
    onRecipeModalCloseExternal?.();
  };

  const fetchAllData = useCallback(async () => {
    const tasks = [
      apiClient.get('/automations'),
      apiClient.get('/automations/data/runs'),
      apiClient.get('/automations/data/logs'),
      apiClient.get('/automations/config/templates', { channel: 'email' }),
      apiClient.get('/automations/config/templates', { channel: 'whatsapp' }),
    ];

    const results = await Promise.allSettled(tasks);
    const [autoRes, runsRes, logsRes, emailRes, waRes] = results;

    const autoList = autoRes.status === 'fulfilled' ? autoRes.value?.data || [] : [];
    const runList = runsRes.status === 'fulfilled' ? runsRes.value?.data || [] : [];
    const logList = logsRes.status === 'fulfilled' ? logsRes.value?.data || [] : [];

    if (autoRes.status === 'fulfilled') {
      setAutomations(autoList);
      setBackendError(null);
    } else {
      setAutomations([]);
      setBackendError(
        autoRes.reason?.message ||
          'Unable to reach the Express backend API. Check that the backend server is running.'
      );
    }

    if (runsRes.status === 'fulfilled') {
      setRuns(runList);
    } else {
      setRuns([]);
      if (autoRes.status === 'fulfilled') {
        setBackendError(runsRes.reason?.message || 'Failed to load recent execution runs.');
      }
    }

    setLogs(logList);
    setEmailTemplates(emailRes.status === 'fulfilled' ? emailRes.value?.data || [] : []);
    setWaTemplates(waRes.status === 'fulfilled' ? waRes.value?.data || [] : []);

    onMetricsLoaded?.({
      automations: autoList,
      runs: runList,
      logs: logList,
    });

    setIsLoading(false);
  }, [onMetricsLoaded]);

  const loadAllData = () => {
    setIsLoading(true);
    setBackendError(null);
    fetchAllData();
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchAllData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAllData]);

  const handleToggleStatus = async (auto) => {
    const nextStatus = auto.status === 'Active' ? 'Paused' : 'Active';
    setTogglingId(auto.id);
    setAutomations((prev) =>
      prev.map((item) => (item.id === auto.id ? { ...item, status: nextStatus } : item))
    );

    try {
      await apiClient.put(`/automations/${auto.id}`, {
        name: auto.name,
        description: auto.description || '',
        trigger_event: auto.trigger_event,
        status: nextStatus,
        ...(Array.isArray(auto.canvas_nodes) && auto.canvas_nodes.length > 0
          ? { canvas_nodes: auto.canvas_nodes, canvas_edges: auto.canvas_edges || [] }
          : {}),
      });
      toast.success(`Workflow "${auto.name}" is now ${nextStatus}`);
    } catch (err) {
      setAutomations((prev) =>
        prev.map((item) => (item.id === auto.id ? { ...item, status: auto.status } : item))
      );
      toast.error(err.message || 'Failed to update workflow status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDuplicate = async (id) => {
    const toastId = toast.loading('Duplicating workflow...');
    try {
      await apiClient.post(`/automations/${id}/duplicate`, {});
      toast.success('Workflow duplicated!', { id: toastId });
      loadAllData();
    } catch (error) {
      toast.error(error.message || 'Failed to duplicate workflow', { id: toastId });
    }
  };

  const handleCreateFromRecipe = async (recipe) => {
    setCreatingFromRecipe(true);
    const toastId = toast.loading(`Creating "${recipe.name}"...`);
    try {
      const payload = {
        name: recipe.name,
        description: recipe.description || '',
        trigger_event: recipe.trigger_event,
        status: 'Draft',
        canvas_nodes: recipe.nodes,
        canvas_edges: recipe.edges,
        steps: recipeToStepsPayload(recipe),
      };
      const res = await apiClient.post('/automations', payload);
      const createdId = res?.data?.id;
      toast.success('Workflow created from recipe!', { id: toastId });
      if (createdId) {
        navigate(`/automations/${createdId}`);
      } else {
        loadAllData();
      }
    } catch (error) {
      toast.dismiss(toastId);
      toast.error(error.message || 'Could not create recipe via backend; opening canvas draft');
      navigate('/automations/new', { state: { recipe } });
    } finally {
      setCreatingFromRecipe(false);
    }
  };

  const openExecutionHistory = async (auto) => {
    setHistoryWorkflow(auto);
    setLoadingHistory(true);
    try {
      const res = await apiClient.get('/automations/data/runs', { automation_id: auto.id });
      setHistoryRuns(res?.data || []);
    } catch {
      setHistoryRuns(runs.filter((r) => r.automation_id === auto.id));
    } finally {
      setLoadingHistory(false);
    }
  };

  const logsByRunId = useMemo(() => {
    const map = new Map();
    for (const log of logs) {
      const runId = log.automation_run_id || log.automation_run?.id;
      if (!runId) continue;
      if (!map.has(runId)) map.set(runId, []);
      map.get(runId).push(log);
    }
    return map;
  }, [logs]);

  const filteredAutomations = (automations || []).filter((a) => {
    if (statusFilter !== 'All' && a.status !== statusFilter) return false;
    const q = searchQuery.toLowerCase();
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.trigger_event || '').toLowerCase().includes(q) ||
      (TRIGGER_LABELS[a.trigger_event] || '').toLowerCase().includes(q)
    );
  });

  const filteredRuns = (runs || []).filter(
    (r) =>
      (r.status || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.customer?.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.customer?.name || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredLogs = (logs || []).filter(
    (l) =>
      (l.channel || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.status || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.customer?.email || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const standaloneTabs = [
    { id: 'workflows', label: 'Workflows', icon: Zap, badge: automations.length },
    { id: 'runs', label: 'Execution Runs', icon: PlayCircle, badge: runs.length },
    { id: 'logs', label: 'Step Logs', icon: FileText, badge: logs.length },
    {
      id: 'templates',
      label: 'Templates',
      icon: Mail,
      badge: emailTemplates.length + waTemplates.length,
    },
  ];

  const getRunStatusTone = (status) => {
    if (status === 'completed') return 'success';
    if (status === 'running' || status === 'waiting') return 'info';
    return 'danger';
  };

  const getLogStatusTone = (status) => {
    if (status === 'Sent' || status === 'Delivered' || status === 'Read') return 'success';
    if (status === 'Queued') return 'warning';
    return 'danger';
  };

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={loadAllData}
        disabled={isLoading}
        className="sw-btn-secondary"
        title="Refresh Data"
      >
        <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${isLoading ? 'animate-spin' : ''}`} />
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setIsRecipesOpen(true)}
        disabled={creatingFromRecipe}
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
  );

  if (isLoading && automations.length === 0 && !backendError) {
    return (
      <div className="sw-card p-12 flex flex-col items-center justify-center text-[#52645a]">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32] mb-3" />
        <p className="text-sm font-medium">Loading automation workflows...</p>
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-5' : 'max-w-7xl mx-auto space-y-6 pb-12'}>
      {!embedded && (
        <PageHeader
          icon={Zap}
          title="Workflows & Automations"
          subtitle="Design automated triggers, abandoned cart recoveries, and multi-channel customer journeys."
          actions={actionButtons}
        />
      )}

      {backendError && (
        <div className="bg-[#fef6e7] border border-[#f2d49b] text-[#7a4f0c] px-4 py-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-[#b7740c] shrink-0" />
            <div>
              <span className="font-semibold">Automation backend unavailable: </span>
              <span>{backendError}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={loadAllData}
            className="sw-btn-secondary text-xs py-1.5 px-3 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {embedded ? (
        <div className="sw-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#eaf3ee] border border-[#d1e4d8]">
              <button
                type="button"
                onClick={() => setActiveTab('workflows')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'workflows'
                    ? 'bg-[#0a5a32] text-white shadow-sm'
                    : 'text-[#52645a] hover:text-[#112018]'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                Workflows ({automations.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('runs')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'runs'
                    ? 'bg-[#0a5a32] text-white shadow-sm'
                    : 'text-[#52645a] hover:text-[#112018]'
                }`}
              >
                <PlayCircle className="w-3.5 h-3.5" />
                Recent Runs ({runs.length})
              </button>
            </div>

            {activeTab === 'workflows' && (
              <div className="inline-flex items-center gap-1">
                {['All', 'Active', 'Draft', 'Paused'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      statusFilter === st
                        ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#c8d8cd]'
                        : 'bg-white text-[#52645a] border-[#e1ebe4]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a] pointer-events-none" />
              <input
                type="text"
                placeholder="Search workflows or runs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="sw-input w-full pl-9 pr-3 py-1.5"
              />
            </div>
          </div>

          {!hideActionButtons && actionButtons}
        </div>
      ) : (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1">
            <TabsBar tabs={standaloneTabs} activeTab={activeTab} onChange={setActiveTab} />
          </div>
          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a] pointer-events-none" />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="sw-input w-full pl-9 pr-3 py-1.5"
            />
          </div>
        </div>
      )}

      {/* Tab 1: Workflows */}
      {activeTab === 'workflows' && (
        <>
          {filteredAutomations.length === 0 ? (
            <EmptyState
              icon={Zap}
              title={backendError ? 'Could not load workflows' : 'No automation workflows found'}
              description={
                backendError
                  ? 'Start the Express backend or check your connection, then click Retry.'
                  : 'Create a blank workflow on the 2D canvas or start from a proven Swadyum recipe.'
              }
              action={
                backendError ? (
                  <button type="button" onClick={loadAllData} className="sw-btn-primary">
                    <RefreshCw className="w-4 h-4" />
                    Retry Connection
                  </button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('/automations/new')}
                      className="sw-btn-primary"
                    >
                      <Plus className="w-4 h-4" />
                      + New Blank Workflow
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsRecipesOpen(true)}
                      className="sw-btn-secondary"
                    >
                      <Sparkles className="w-4 h-4 text-[#e8a83a]" />
                      + New From Recipe
                    </button>
                  </div>
                )
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredAutomations.map((auto) => {
                const isActive = auto.status === 'Active';
                const nodeCount = getNodeCount(auto);
                const triggerLabel = TRIGGER_LABELS[auto.trigger_event] || auto.trigger_event;

                return (
                  <div
                    key={auto.id}
                    className="sw-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-[#c8d8cd] transition-colors"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-base font-bold text-[#112018] truncate">
                          {auto.name}
                        </h3>
                        <StatusBadge
                          tone={isActive ? 'brand' : auto.status === 'Paused' ? 'warning' : 'neutral'}
                          label={auto.status}
                          dot
                        />
                        <span className="text-[11px] font-mono text-[#52645a]">
                          v{auto.version || 1}
                        </span>
                      </div>

                      {auto.description && (
                        <p className="text-xs text-[#52645a] line-clamp-1">{auto.description}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] font-semibold">
                          <Zap className="w-3 h-3" />
                          {triggerLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#f6f8f6] text-[#52645a] border border-[#e1ebe4] font-medium">
                          <GitBranch className="w-3 h-3" />
                          {nodeCount} node{nodeCount === 1 ? '' : 's'}
                        </span>
                        <span className="text-[#52645a]">
                          Enrolled: <strong className="text-[#112018]">{auto.total_enrolled || 0}</strong>
                        </span>
                        <span className="text-[#52645a]">
                          Running: <strong className="text-[#0a5a32]">{auto.currently_running || 0}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      {/* Active Toggle Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        disabled={togglingId === auto.id}
                        onClick={() => handleToggleStatus(auto)}
                        className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#e1ebe4] bg-[#f6f8f6] hover:bg-white transition-colors"
                        title={isActive ? 'Pause workflow' : 'Activate workflow'}
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                            isActive ? 'bg-[#0a5a32]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                              isActive ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                        <span className="text-xs font-semibold text-[#112018]">
                          {isActive ? 'Active' : 'Off'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openExecutionHistory(auto)}
                        className="sw-btn-secondary text-xs py-1.5 px-3"
                        title="Execution History & Step Logs"
                      >
                        <History className="w-3.5 h-3.5 text-[#0a5a32]" />
                        History
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(auto.id)}
                        className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg border border-[#e1ebe4] transition-colors"
                        title="Duplicate Workflow"
                      >
                        <Copy className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate(`/automations/${auto.id}`)}
                        className="sw-btn-primary text-xs py-1.5 px-3.5"
                      >
                        Open 2D Canvas
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Tab 2: Recent Execution Runs */}
      {activeTab === 'runs' && (
        <div className="sw-card overflow-hidden overflow-x-auto">
          <table className="min-w-full divide-y divide-[#e1ebe4]">
            <thead className="bg-[#f0f5f1]">
              <tr>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Customer
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Current Step
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Started At
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Details / Error
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-[#e1ebe4]">
              {filteredRuns.map((run) => (
                <tr key={run.id} className="hover:bg-[#f6f8f6] transition-colors">
                  <td className="px-6 py-4">
                    <div className="text-sm font-medium text-[#112018]">
                      {run.customer?.name || run.customer?.email || 'Customer'}
                    </div>
                    <div className="text-xs text-[#52645a] font-mono">{run.customer_id}</div>
                  </td>
                  <td className="px-6 py-4 text-sm text-[#112018] font-mono">
                    Step {run.current_step_order || 1}
                  </td>
                  <td className="px-6 py-4">
                    <StatusBadge tone={getRunStatusTone(run.status)} label={run.status} dot />
                  </td>
                  <td className="px-6 py-4 text-xs text-[#52645a]">
                    {run.started_at ? new Date(run.started_at).toLocaleString() : '—'}
                  </td>
                  <td className="px-6 py-4 text-xs text-[#52645a]">
                    {run.error_message ? (
                      <span className="text-red-700 flex items-center gap-1 font-mono">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {run.error_message}
                      </span>
                    ) : (
                      <span className="text-[#52645a]/60">None</span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredRuns.length === 0 && (
                <tr>
                  <td colSpan="5" className="px-6 py-10 text-center text-[#52645a] text-sm">
                    No active or historical automation runs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Standalone-only Tab 3: Communication Logs */}
      {!embedded && activeTab === 'logs' && (
        <div className="sw-card overflow-hidden overflow-x-auto">
          <table className="min-w-full divide-y divide-[#e1ebe4]">
            <thead className="bg-[#f0f5f1]">
              <tr>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Channel
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Customer
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Template
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Sent At
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-[#e1ebe4]">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#f6f8f6] transition-colors">
                  <td className="px-6 py-4">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                      {log.channel === 'WhatsApp' ? (
                        <MessageSquare className="w-3.5 h-3.5" />
                      ) : (
                        <Mail className="w-3.5 h-3.5" />
                      )}
                      {log.channel}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-[#112018] font-medium">
                    {log.customer?.email || log.customer?.name || 'Customer'}
                  </td>
                  <td className="px-6 py-4 text-sm text-[#52645a]">
                    {log.template_name || 'Standard Template'}
                  </td>
                  <td className="px-6 py-4">
                    <StatusBadge tone={getLogStatusTone(log.status)} label={log.status} dot />
                  </td>
                  <td className="px-6 py-4 text-xs text-[#52645a]">
                    {log.sent_at ? new Date(log.sent_at).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan="5" className="px-6 py-10 text-center text-[#52645a] text-sm">
                    No communication logs available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Standalone-only Tab 4: Templates */}
      {!embedded && activeTab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="sw-card p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-[#112018] flex items-center gap-2">
                <Mail className="w-5 h-5 text-[#0a5a32]" />
                Email Templates ({emailTemplates.length})
              </h3>
              <button
                type="button"
                onClick={() => navigate('/templates?channel=email')}
                className="text-xs text-[#0a5a32] font-semibold hover:underline"
              >
                Manage Email Templates &rarr;
              </button>
            </div>
            <div className="space-y-2.5">
              {emailTemplates.map((tmpl) => (
                <div
                  key={tmpl.id}
                  className="p-3 border border-[#e1ebe4] rounded-xl hover:border-[#c8d8cd] transition-colors bg-[#f6f8f6]/50"
                >
                  <div className="text-sm font-semibold text-[#112018]">{tmpl.name}</div>
                  <div className="text-xs text-[#52645a] mt-1">{tmpl.subject}</div>
                </div>
              ))}
              {emailTemplates.length === 0 && (
                <p className="text-sm text-[#52645a] italic py-4 text-center">
                  No email templates configured.
                </p>
              )}
            </div>
          </div>

          <div className="sw-card p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-[#112018] flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#0a5a32]" />
                WhatsApp Templates ({waTemplates.length})
              </h3>
              <button
                type="button"
                onClick={() => navigate('/templates?channel=whatsapp')}
                className="text-xs text-[#0a5a32] font-semibold hover:underline"
              >
                Manage Meta Templates &rarr;
              </button>
            </div>
            <div className="space-y-2.5">
              {waTemplates.map((tmpl) => (
                <div
                  key={tmpl.id}
                  className="p-3 border border-[#e1ebe4] rounded-xl hover:border-[#c8d8cd] transition-colors bg-[#f6f8f6]/50"
                >
                  <div className="text-sm font-semibold text-[#112018]">{tmpl.name}</div>
                  <div className="text-xs text-[#52645a] mt-1 line-clamp-1">{tmpl.body_text}</div>
                </div>
              ))}
              {waTemplates.length === 0 && (
                <p className="text-sm text-[#52645a] italic py-4 text-center">
                  No WhatsApp templates configured.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pre-Built Recipe Picker */}
      <WorkflowTemplatesModal
        isOpen={effectiveRecipesOpen}
        onClose={closeRecipesModal}
        onSelectRecipe={handleCreateFromRecipe}
      />

      {/* Execution History & Step Logs Slide-Over */}
      <SlideOverSheet
        open={Boolean(historyWorkflow)}
        onClose={() => setHistoryWorkflow(null)}
        title={historyWorkflow ? `${historyWorkflow.name} — Execution History` : 'Execution History'}
        subtitle={
          historyWorkflow
            ? `Trigger: ${TRIGGER_LABELS[historyWorkflow.trigger_event] || historyWorkflow.trigger_event} • v${historyWorkflow.version || 1}`
            : ''
        }
        badge={
          historyWorkflow && (
            <StatusBadge
              tone={historyWorkflow.status === 'Active' ? 'brand' : 'neutral'}
              label={historyWorkflow.status}
              dot
            />
          )
        }
        footer={
          historyWorkflow && (
            <button
              type="button"
              onClick={() => {
                const targetId = historyWorkflow.id;
                setHistoryWorkflow(null);
                navigate(`/automations/${targetId}`);
              }}
              className="sw-btn-primary text-xs"
            >
              Open 2D Canvas
            </button>
          )
        }
      >
        {loadingHistory ? (
          <div className="flex flex-col items-center justify-center py-12 text-[#52645a]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0a5a32] mb-2" />
            <p className="text-xs font-medium">Loading execution runs &amp; step logs...</p>
          </div>
        ) : historyRuns.length === 0 ? (
          <EmptyState
            icon={History}
            title="No execution runs yet"
            description="Once customers trigger this workflow, each run and dispatched step log will appear here."
          />
        ) : (
          <div className="space-y-3">
            {historyRuns.map((run) => {
              const stepLogs = logsByRunId.get(run.id) || [];
              return (
                <div key={run.id} className="sw-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#112018] truncate">
                        {run.customer?.name || run.customer?.email || run.customer?.phone || 'Customer'}
                      </p>
                      <p className="text-[11px] font-mono text-[#52645a] truncate">
                        Run #{String(run.id).slice(0, 8)} • Step {run.current_step_order || 1}
                      </p>
                    </div>
                    <StatusBadge tone={getRunStatusTone(run.status)} label={run.status} dot />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#52645a]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Started: {run.started_at ? new Date(run.started_at).toLocaleString() : '—'}
                    </span>
                    {run.completed_at && (
                      <span className="inline-flex items-center gap-1 text-[#0a5a32]">
                        <CheckCircle2 className="w-3 h-3" />
                        Finished: {new Date(run.completed_at).toLocaleString()}
                      </span>
                    )}
                  </div>

                  {run.error_message && (
                    <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-mono flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{run.error_message}</span>
                    </div>
                  )}

                  {stepLogs.length > 0 && (
                    <div className="pt-2 border-t border-[#e1ebe4] space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#52645a]">
                        Step Dispatch Logs ({stepLogs.length})
                      </p>
                      {stepLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#f6f8f6] border border-[#e1ebe4] text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {log.channel === 'WhatsApp' ? (
                              <MessageSquare className="w-3.5 h-3.5 text-[#0a5a32] shrink-0" />
                            ) : (
                              <Mail className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                            )}
                            <span className="font-medium text-[#112018] truncate">
                              {log.template_name || log.channel}
                            </span>
                          </div>
                          <StatusBadge tone={getLogStatusTone(log.status)} label={log.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SlideOverSheet>
    </div>
  );
}
