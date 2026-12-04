import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { apiClient } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import { toast } from 'react-hot-toast';
import {
  ArrowLeft,
  Save,
  Loader2,
  WifiOff,
  RefreshCw,
  Clock,
  MessageSquare,
  Mail,
  GitBranch,
  Tag,
  Ticket,
  Globe,
  StopCircle,
  Sparkles,
  LayoutGrid,
  Trash2,
  Zap,
  Sliders,
  Plus,
} from 'lucide-react';
import { TriggerNode, ActionNode, ConditionNode } from './workflows/WorkflowNodes';
import { TRIGGER_LABELS } from './workflows/workflowConstants';
import WorkflowTemplatesModal from './workflows/WorkflowTemplatesModal';

const workflowNodeTypes = {
  triggerNode: TriggerNode,
  actionNode: ActionNode,
  conditionNode: ConditionNode,
};

const TRIGGER_EVENTS = Object.keys(TRIGGER_LABELS);

const PALETTE_ITEMS = [
  {
    step_type: 'Wait',
    label: 'Wait',
    subtitle: 'Delay execution',
    icon: Clock,
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    step_type: 'Send WhatsApp',
    label: 'Send WhatsApp',
    subtitle: 'Meta approved template',
    icon: MessageSquare,
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    step_type: 'Send Email',
    label: 'Send Email',
    subtitle: 'HTML email template',
    icon: Mail,
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    step_type: 'Condition',
    label: 'If/Else Condition',
    subtitle: 'YES / NO branch split',
    icon: GitBranch,
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  {
    step_type: 'Add Customer Tag',
    label: 'Add Tag',
    subtitle: 'Segment contact',
    icon: Tag,
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    step_type: 'Remove Customer Tag',
    label: 'Remove Tag',
    subtitle: 'Unsegment contact',
    icon: Tag,
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    step_type: 'Generate Coupon',
    label: 'Generate Coupon',
    subtitle: 'Unique promo code',
    icon: Ticket,
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  {
    step_type: 'Send Coupon',
    label: 'Send Coupon',
    subtitle: 'Deliver promo code',
    icon: Ticket,
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  {
    step_type: 'Webhook',
    label: 'Webhook',
    subtitle: 'HTTP JSON callback',
    icon: Globe,
    badge: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  {
    step_type: 'End Automation',
    label: 'End',
    subtitle: 'Terminate branch',
    icon: StopCircle,
    badge: 'bg-red-50 text-red-700 border-red-200',
  },
];

function defaultConfigForStep(stepType) {
  switch (stepType) {
    case 'Wait':
      return { value: '1', unit: 'hours' };
    case 'Condition':
      return {
        condition_type: 'order_completed',
        expected_value: 'Yes',
        operator: '>=',
        value: '1000',
      };
    case 'Add Customer Tag':
    case 'Remove Customer Tag':
      return { tag_name: '' };
    case 'Generate Coupon':
      return {
        discount_type: 'percentage',
        discount_value: '10',
        expiry_days: '7',
        min_order_value: '0',
        max_uses: '1',
      };
    case 'Send Coupon':
      return {
        channel: 'email',
        template_id: '',
        coupon_type: 'percentage',
        discount_value: '10',
      };
    case 'Webhook':
      return { method: 'POST', url: '', secret_header: '' };
    case 'End Automation':
      return {};
    default:
      return { template_id: '' };
  }
}

function buildEdgeObject(params) {
  const isYes = params.sourceHandle === 'yes';
  const isNo = params.sourceHandle === 'no';
  return {
    ...params,
    id:
      params.id ||
      `edge-${params.source}-${params.sourceHandle || 'out'}-${params.target}-${Date.now()}`,
    type: 'smoothstep',
    animated: isYes || isNo,
    ...(isYes
      ? {
          label: 'YES',
          labelStyle: { fill: '#047857', fontWeight: 700, fontSize: 11 },
          labelBgStyle: { fill: '#ecfdf5', stroke: '#a7f3d0' },
          labelBgPadding: [6, 3],
          style: { stroke: '#059669', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#059669' },
        }
      : isNo
      ? {
          label: 'NO',
          labelStyle: { fill: '#b91c1c', fontWeight: 700, fontSize: 11 },
          labelBgStyle: { fill: '#fef2f2', stroke: '#fecaca' },
          labelBgPadding: [6, 3],
          style: { stroke: '#dc2626', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#dc2626' },
        }
      : {
          style: { stroke: '#6b8274', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#6b8274' },
        }),
  };
}

function buildGraphFromLegacySteps(triggerEvent, rawSteps = []) {
  const sortedSteps = [...rawSteps].sort((a, b) => (a.step_order || 0) - (b.step_order || 0));
  const nodes = [
    {
      id: 'trigger',
      type: 'triggerNode',
      position: { x: 260, y: 30 },
      deletable: false,
      data: { trigger_event: triggerEvent || 'order_placed' },
    },
  ];
  const edges = [];
  const orderToNodeId = {};

  sortedSteps.forEach((step, idx) => {
    const order = step.step_order || idx + 1;
    const nodeId = `step_${order}_${idx}`;
    orderToNodeId[order] = nodeId;
    nodes.push({
      id: nodeId,
      type: step.step_type === 'Condition' ? 'conditionNode' : 'actionNode',
      position: { x: 260, y: 200 + idx * 170 },
      data: {
        step_type: step.step_type,
        step_order: order,
        config: { ...(step.config || {}) },
      },
    });
  });

  if (sortedSteps.length > 0) {
    const firstOrder = sortedSteps[0].step_order || 1;
    edges.push(
      buildEdgeObject({
        id: 'edge-trigger-first',
        source: 'trigger',
        target: orderToNodeId[firstOrder],
      })
    );
  }

  sortedSteps.forEach((step, idx) => {
    const currentOrder = step.step_order || idx + 1;
    const currentId = orderToNodeId[currentOrder];
    const nextOrder = sortedSteps[idx + 1]?.step_order || idx + 2;
    const nextId = orderToNodeId[nextOrder];

    if (step.step_type === 'Condition') {
      const yesTargetId =
        orderToNodeId[step.config?.yes_branch_step_order] || nextId || null;
      const noTargetId = orderToNodeId[step.config?.no_branch_step_order] || null;
      if (yesTargetId) {
        edges.push(
          buildEdgeObject({
            id: `edge-${currentId}-yes`,
            source: currentId,
            sourceHandle: 'yes',
            target: yesTargetId,
          })
        );
      }
      if (noTargetId) {
        edges.push(
          buildEdgeObject({
            id: `edge-${currentId}-no`,
            source: currentId,
            sourceHandle: 'no',
            target: noTargetId,
          })
        );
      }
    } else if (step.step_type !== 'End Automation' && nextId) {
      edges.push(
        buildEdgeObject({
          id: `edge-${currentId}-${nextId}`,
          source: currentId,
          target: nextId,
        })
      );
    }
  });

  return { nodes, edges };
}

function autoLayoutGraph(nodes, edges) {
  const trigger = nodes.find((n) => n.id === 'trigger') || nodes[0];
  if (!trigger) return nodes;

  const childrenMap = new Map();
  edges.forEach((e) => {
    if (!childrenMap.has(e.source)) childrenMap.set(e.source, []);
    childrenMap.get(e.source).push(e);
  });

  const depthMap = new Map();
  const xOffsetMap = new Map();
  const queue = [{ id: trigger.id, depth: 0, x: 300 }];
  depthMap.set(trigger.id, 0);
  xOffsetMap.set(trigger.id, 300);

  while (queue.length > 0) {
    const { id, depth, x } = queue.shift();
    const outEdges = childrenMap.get(id) || [];
    outEdges.forEach((edge, idx) => {
      if (depthMap.has(edge.target)) return;
      let childX = x;
      if (edge.sourceHandle === 'yes') childX = x - 185;
      else if (edge.sourceHandle === 'no') childX = x + 185;
      else if (outEdges.length > 1) childX = x + (idx - (outEdges.length - 1) / 2) * 310;

      depthMap.set(edge.target, depth + 1);
      xOffsetMap.set(edge.target, childX);
      queue.push({ id: edge.target, depth: depth + 1, x: childX });
    });
  }

  // Place disconnected nodes cleanly to the right
  let disconnectedIdx = 0;
  const rowOccupancy = new Map();

  return nodes.map((node) => {
    if (!depthMap.has(node.id)) {
      const pos = { x: 680, y: 120 + disconnectedIdx * 165 };
      disconnectedIdx += 1;
      return { ...node, position: pos };
    }
    const row = depthMap.get(node.id);
    let x = xOffsetMap.get(node.id) ?? 300;
    const used = rowOccupancy.get(row) || [];
    while (used.some((ux) => Math.abs(ux - x) < 280)) {
      x += 310;
    }
    used.push(x);
    rowOccupancy.set(row, used);
    return {
      ...node,
      position: { x, y: 30 + row * 175 },
    };
  });
}

function convertGraphToSteps(nodes, edges) {
  const stepNodes = nodes.filter((n) => n.id !== 'trigger' && n.type !== 'triggerNode');
  if (stepNodes.length === 0) return { steps: [], orderedNodes: nodes };

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outEdgesMap = new Map();
  edges.forEach((e) => {
    if (!outEdgesMap.has(e.source)) outEdgesMap.set(e.source, []);
    outEdgesMap.get(e.source).push(e);
  });

  // BFS from trigger so reachable steps come in execution order
  const visited = new Set();
  const orderedStepIds = [];
  const queue = ['trigger'];

  while (queue.length > 0) {
    const currId = queue.shift();
    if (visited.has(currId)) continue;
    visited.add(currId);
    if (currId !== 'trigger' && nodeMap.has(currId)) {
      orderedStepIds.push(currId);
    }
    const out = outEdgesMap.get(currId) || [];
    // Sort YES before NO for deterministic numbering
    out
      .slice()
      .sort((a, b) => {
        if (a.sourceHandle === 'yes' && b.sourceHandle === 'no') return -1;
        if (a.sourceHandle === 'no' && b.sourceHandle === 'yes') return 1;
        return 0;
      })
      .forEach((edge) => {
        if (!visited.has(edge.target)) queue.push(edge.target);
      });
  }

  // Append any orphan nodes at the end
  stepNodes.forEach((n) => {
    if (!visited.has(n.id)) orderedStepIds.push(n.id);
  });

  const idToOrder = new Map();
  orderedStepIds.forEach((id, idx) => {
    idToOrder.set(id, idx + 1);
  });

  const steps = orderedStepIds.map((nodeId, idx) => {
    const node = nodeMap.get(nodeId);
    const stepType = node.data?.step_type || 'Wait';
    const config = { ...(node.data?.config || {}) };

    if (stepType === 'Condition') {
      const out = outEdgesMap.get(nodeId) || [];
      const yesEdge = out.find((e) => e.sourceHandle === 'yes') || out[0];
      const noEdge = out.find((e) => e.sourceHandle === 'no');
      config.yes_branch_step_order = yesEdge ? idToOrder.get(yesEdge.target) || null : null;
      config.no_branch_step_order = noEdge ? idToOrder.get(noEdge.target) || null : null;
      if (config.condition_type === 'order_value' && config.expected_value !== undefined) {
        config.value = config.expected_value;
      }
    }

    return {
      step_order: idx + 1,
      step_type: stepType,
      config,
    };
  });

  const orderedNodes = nodes.map((n) =>
    n.id === 'trigger'
      ? n
      : { ...n, data: { ...n.data, step_order: idToOrder.get(n.id) || n.data?.step_order } }
  );

  return { steps, orderedNodes };
}

function AutomationCanvasEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isNew = id === 'new';
  const reactFlowWrapper = useRef(null);
  const { screenToFlowPosition, fitView } = useReactFlow();

  const [isLoading, setIsLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  const [emailTemplates, setEmailTemplates] = useState([]);
  const [waTemplates, setWaTemplates] = useState([]);
  const [customerTags, setCustomerTags] = useState([]);

  const [meta, setMeta] = useState({
    name: '',
    description: '',
    trigger_event: 'order_placed',
    status: 'Draft',
  });

  const [nodes, setNodes, onNodesChange] = useNodesState([
    {
      id: 'trigger',
      type: 'triggerNode',
      position: { x: 260, y: 40 },
      deletable: false,
      data: { trigger_event: 'order_placed' },
    },
  ]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selectedNodeId, setSelectedNodeId] = useState('trigger');
  const [selectedEdgeId, setSelectedEdgeId] = useState(null);
  const [isRecipesOpen, setIsRecipesOpen] = useState(false);

  const templateLookup = useMemo(() => {
    const map = {};
    emailTemplates.forEach((t) => {
      if (t.id) map[t.id] = t.name;
    });
    waTemplates.forEach((t) => {
      if (t.id) map[t.id] = t.name;
    });
    return map;
  }, [emailTemplates, waTemplates]);

  const fetchSupportingData = useCallback(async () => {
    try {
      const [emailRes, waRes] = await Promise.all([
        apiClient.get('/automations/config/templates', { channel: 'email' }).catch(() => ({ data: [] })),
        apiClient.get('/automations/config/templates', { channel: 'whatsapp' }).catch(() => ({ data: [] })),
      ]);
      setEmailTemplates(emailRes?.data || []);
      setWaTemplates(waRes?.data || []);
    } catch (err) {
      console.error('Failed to load templates:', err);
    }

    // Load customer_tags via API with graceful Supabase fallback
    try {
      const tagRes = await apiClient.get('/tags');
      setCustomerTags(tagRes?.data || []);
    } catch {
      try {
        const { data } = await supabase
          .from('customer_tags')
          .select('id, name, color')
          .order('name');
        setCustomerTags(data || []);
      } catch {
        setCustomerTags([]);
      }
    }
  }, []);

  const applyRecipeToCanvas = useCallback(
    (recipe) => {
      setMeta((prev) => ({
        ...prev,
        name: recipe.name,
        description: recipe.description || '',
        trigger_event: recipe.trigger_event,
        status: recipe.status || 'Draft',
      }));
      setNodes(recipe.nodes.map((n) => ({ ...n, data: { ...n.data, templateLookup } })));
      setEdges(recipe.edges);
      setSelectedNodeId('trigger');
      setSelectedEdgeId(null);
      setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 80);
      toast.success(`Loaded recipe: ${recipe.name}`);
    },
    [fitView, setEdges, setNodes, templateLookup]
  );

  const loadAutomation = useCallback(async () => {
    try {
      const res = await apiClient.get(`/automations/${id}`);
      const data = res?.data;
      if (data) {
        setMeta({
          name: data.name || '',
          description: data.description || '',
          trigger_event: data.trigger_event || 'order_placed',
          status: data.status || 'Draft',
        });

        const hasCanvasNodes = Array.isArray(data.canvas_nodes) && data.canvas_nodes.length > 0;
        if (hasCanvasNodes) {
          const loadedNodes = data.canvas_nodes.map((n) =>
            n.id === 'trigger'
              ? { ...n, deletable: false, data: { ...n.data, trigger_event: data.trigger_event } }
              : n
          );
          setNodes(loadedNodes);
          setEdges(Array.isArray(data.canvas_edges) ? data.canvas_edges : []);
        } else {
          // Auto-convert legacy linear steps into 2D vertical layout
          const allSteps = data.automation_steps || [];
          const currentVerSteps = data.version
            ? allSteps.filter((s) => !s.automation_version || s.automation_version === data.version)
            : allSteps;
          const legacyGraph = buildGraphFromLegacySteps(
            data.trigger_event,
            currentVerSteps.length > 0 ? currentVerSteps : allSteps
          );
          setNodes(legacyGraph.nodes);
          setEdges(legacyGraph.edges);
        }
        setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 100);
      }
      setLoadError(null);
    } catch (error) {
      setLoadError(error.message || 'Failed to load automation from backend');
      toast.error(error.message || 'Failed to load automation');
    } finally {
      setIsLoading(false);
    }
  }, [fitView, id, setEdges, setNodes]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSupportingData();
      if (!isNew) {
        loadAutomation();
      } else if (location.state?.recipe) {
        applyRecipeToCanvas(location.state.recipe);
      }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew]);

  // Keep templateLookup refreshed on nodes for config pills
  const decoratedNodes = useMemo(
    () =>
      nodes.map((n) =>
        n.type === 'triggerNode'
          ? { ...n, data: { ...n.data, trigger_event: meta.trigger_event } }
          : { ...n, data: { ...n.data, templateLookup } }
      ),
    [meta.trigger_event, nodes, templateLookup]
  );

  const selectedNode = useMemo(
    () => decoratedNodes.find((n) => n.id === selectedNodeId) || null,
    [decoratedNodes, selectedNodeId]
  );

  const onConnect = useCallback(
    (connection) => {
      setEdges((eds) => {
        // Prevent duplicate edges from same source+sourceHandle
        const filtered = eds.filter(
          (e) =>
            !(
              e.source === connection.source &&
              (e.sourceHandle || null) === (connection.sourceHandle || null)
            )
        );
        return addEdge(buildEdgeObject(connection), filtered);
      });
    },
    [setEdges]
  );

  const createNodeAtPosition = useCallback(
    (stepType, position) => {
      const newId = `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const isCondition = stepType === 'Condition';
      const newNode = {
        id: newId,
        type: isCondition ? 'conditionNode' : 'actionNode',
        position,
        data: {
          step_type: stepType,
          config: defaultConfigForStep(stepType),
        },
      };

      setNodes((nds) => [...nds, newNode]);
      setSelectedNodeId(newId);
      setSelectedEdgeId(null);

      // Auto-link from selected node if it has no outgoing connection on its primary handle
      if (selectedNodeId) {
        const srcNode = nodes.find((n) => n.id === selectedNodeId);
        if (srcNode && srcNode.data?.step_type !== 'End Automation') {
          const existingOut = edges.filter((e) => e.source === selectedNodeId);
          if (srcNode.type === 'conditionNode') {
            const hasYes = existingOut.some((e) => e.sourceHandle === 'yes');
            const hasNo = existingOut.some((e) => e.sourceHandle === 'no');
            if (!hasYes) {
              setEdges((eds) =>
                addEdge(
                  buildEdgeObject({ source: selectedNodeId, sourceHandle: 'yes', target: newId }),
                  eds
                )
              );
            } else if (!hasNo) {
              setEdges((eds) =>
                addEdge(
                  buildEdgeObject({ source: selectedNodeId, sourceHandle: 'no', target: newId }),
                  eds
                )
              );
            }
          } else if (existingOut.length === 0) {
            setEdges((eds) =>
              addEdge(buildEdgeObject({ source: selectedNodeId, target: newId }), eds)
            );
          }
        }
      }
    },
    [edges, nodes, selectedNodeId, setEdges, setNodes]
  );

  const handleAddFromPalette = (stepType) => {
    const lastNode = nodes[nodes.length - 1];
    const pos = lastNode
      ? { x: lastNode.position.x, y: lastNode.position.y + 170 }
      : { x: 260, y: 200 };
    createNodeAtPosition(stepType, pos);
  };

  const handleDragStart = (event, stepType) => {
    event.dataTransfer.setData('application/swadyum-step', stepType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = useCallback((event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event) => {
      event.preventDefault();
      const stepType = event.dataTransfer.getData('application/swadyum-step');
      if (!stepType) return;
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      createNodeAtPosition(stepType, position);
    },
    [createNodeAtPosition, screenToFlowPosition]
  );

  const updateSelectedNodeConfig = (key, value) => {
    if (!selectedNodeId || selectedNodeId === 'trigger') return;
    setNodes((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId
          ? {
              ...n,
              data: {
                ...n.data,
                config: { ...(n.data?.config || {}), [key]: value },
              },
            }
          : n
      )
    );
  };

  const deleteNodeById = (nodeId) => {
    if (!nodeId || nodeId === 'trigger') return;
    setNodes((nds) => nds.filter((n) => n.id !== nodeId));
    setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
    if (selectedNodeId === nodeId) setSelectedNodeId('trigger');
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((eds) => eds.filter((e) => e.id !== selectedEdgeId));
    setSelectedEdgeId(null);
  };

  const handleAutoLayout = () => {
    const laidOut = autoLayoutGraph(nodes, edges);
    setNodes(laidOut);
    setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 50);
    toast.success('Canvas auto-arranged');
  };

  const handleSave = async () => {
    if (!meta.name.trim()) {
      toast.error('Please enter a workflow name.');
      return;
    }

    const { steps, orderedNodes } = convertGraphToSteps(nodes, edges);
    const payload = {
      name: meta.name.trim(),
      description: meta.description || '',
      trigger_event: meta.trigger_event,
      status: meta.status,
      canvas_nodes: orderedNodes,
      canvas_edges: edges,
      steps,
    };

    setIsSaving(true);
    try {
      if (isNew) {
        await apiClient.post('/automations', payload);
        toast.success('Workflow saved!');
        navigate('/automations');
      } else {
        await apiClient.put(`/automations/${id}`, payload);
        toast.success('Workflow updated (new version saved)');
        setNodes(orderedNodes);
      }
    } catch (error) {
      toast.error(error.message || 'Failed to save workflow');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-[#52645a]">
        <Loader2 className="w-8 h-8 animate-spin text-[#0a5a32] mb-2" />
        <p className="text-sm font-medium">Loading workflow canvas...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-xl mx-auto mt-12 sw-card p-6 space-y-4">
        <div className="flex items-center gap-3 text-[#7a4f0c]">
          <WifiOff className="w-6 h-6 text-[#b7740c] shrink-0" />
          <div>
            <h2 className="font-bold text-[#112018]">Could not load workflow</h2>
            <p className="text-sm text-[#52645a] mt-0.5">{loadError}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/automations')}
            className="sw-btn-secondary"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Workflows
          </button>
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              setLoadError(null);
              loadAutomation();
            }}
            className="sw-btn-primary"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-5.5rem)] min-h-[640px] bg-[#f6f8f6] rounded-2xl border border-[#e1ebe4] overflow-hidden">
      {/* Top Toolbar */}
      <header className="bg-white border-b border-[#e1ebe4] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 flex-1 min-w-[240px]">
          <button
            type="button"
            onClick={() => navigate('/automations')}
            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors"
            title="Back to Workflows"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <input
            type="text"
            value={meta.name}
            onChange={(e) => setMeta((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Untitled Workflow Name..."
            className="text-base font-bold text-[#112018] border border-transparent hover:border-[#e1ebe4] focus:border-[#0a5a32] px-2.5 py-1.5 rounded-lg bg-transparent focus:bg-white flex-1 min-w-[180px] outline-none"
          />
          <select
            value={meta.status}
            onChange={(e) => setMeta((prev) => ({ ...prev, status: e.target.value }))}
            className="sw-input py-1.5 px-3 bg-white text-xs font-semibold"
          >
            <option value="Draft">Draft</option>
            <option value="Active">Active</option>
            <option value="Paused">Paused</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedEdgeId && (
            <button
              type="button"
              onClick={deleteSelectedEdge}
              className="sw-btn-secondary text-xs py-1.5 px-3 text-red-700 border-red-200 hover:bg-red-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Connection
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsRecipesOpen(true)}
            className="sw-btn-secondary text-xs py-1.5 px-3"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#e8a83a]" />
            Load Recipe Template
          </button>
          <button
            type="button"
            onClick={handleAutoLayout}
            className="sw-btn-secondary text-xs py-1.5 px-3"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#0a5a32]" />
            Auto-Layout
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="sw-btn-primary text-xs py-1.5 px-4"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {isSaving ? 'Saving...' : 'Save Workflow'}
          </button>
        </div>
      </header>

      {/* 3-Column Builder Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Palette */}
        <aside className="w-60 bg-white border-r border-[#e1ebe4] flex flex-col shrink-0 overflow-y-auto">
          <div className="px-4 py-3 border-b border-[#e1ebe4] bg-[#f6f8f6]/70">
            <p className="text-xs font-bold uppercase tracking-wider text-[#112018]">
              Action Palette
            </p>
            <p className="text-[11px] text-[#52645a] mt-0.5">
              Click or drag nodes onto canvas
            </p>
          </div>
          <div className="p-3 space-y-2">
            {PALETTE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.step_type}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragStart(e, item.step_type)}
                  onClick={() => handleAddFromPalette(item.step_type)}
                  className="w-full text-left p-2.5 rounded-xl border border-[#e1ebe4] bg-white hover:border-[#0a5a32] hover:bg-[#f6f8f6] transition-all flex items-center gap-2.5 group cursor-grab active:cursor-grabbing"
                >
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${item.badge}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#112018] truncate">
                      {item.label}
                    </div>
                    <div className="text-[10px] text-[#52645a] truncate">{item.subtitle}</div>
                  </div>
                  <Plus className="w-3.5 h-3.5 text-[#52645a] opacity-0 group-hover:opacity-100 shrink-0" />
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center 2D React Flow Canvas */}
        <div
          ref={reactFlowWrapper}
          className="flex-1 h-full relative bg-[#f6f8f6]"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <ReactFlow
            nodes={decoratedNodes}
            edges={edges}
            nodeTypes={workflowNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              setSelectedNodeId(node.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_, edge) => {
              setSelectedEdgeId(edge.id);
            }}
            onPaneClick={() => {
              setSelectedEdgeId(null);
            }}
            deleteKeyCode={['Backspace', 'Delete']}
            fitView
            defaultEdgeOptions={{ type: 'smoothstep' }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#c8d8cd" gap={20} size={1.5} />
            <Controls className="!bg-white !border !border-[#e1ebe4] !rounded-xl !shadow-sm" />
            <MiniMap
              nodeColor={(n) =>
                n.type === 'triggerNode'
                  ? '#0a5a32'
                  : n.type === 'conditionNode'
                  ? '#7e22ce'
                  : '#52645a'
              }
              className="!bg-white !border !border-[#e1ebe4] !rounded-xl"
            />
          </ReactFlow>
        </div>

        {/* Right Node Inspector Drawer */}
        <aside className="w-80 bg-white border-l border-[#e1ebe4] flex flex-col shrink-0 overflow-y-auto">
          <div className="px-4 py-3 border-b border-[#e1ebe4] bg-[#f6f8f6]/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#0a5a32]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#112018]">
                Node Inspector
              </span>
            </div>
            {selectedNode && selectedNode.id !== 'trigger' && (
              <button
                type="button"
                onClick={() => deleteNodeById(selectedNode.id)}
                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 transition-colors"
                title="Delete Node"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {!selectedNode ? (
            <div className="p-6 text-center text-xs text-[#52645a] space-y-2">
              <Zap className="w-8 h-8 text-[#0a5a32]/50 mx-auto" />
              <p className="font-semibold text-[#112018]">Select any node on the canvas</p>
              <p>Click a Trigger, Condition, or Action card to configure its properties.</p>
            </div>
          ) : selectedNode.id === 'trigger' ? (
            <div className="p-4 space-y-4">
              <div className="p-3 rounded-xl bg-[#eaf3ee] border border-[#cbe0d3]">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0a5a32]">
                  Trigger Event
                </span>
                <p className="text-xs text-[#52645a] mt-1">
                  Starts this workflow automatically whenever the event fires.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                  Event Trigger
                </label>
                <select
                  value={meta.trigger_event}
                  onChange={(e) =>
                    setMeta((prev) => ({ ...prev, trigger_event: e.target.value }))
                  }
                  className="sw-input w-full px-3 py-2 bg-white"
                >
                  {TRIGGER_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {TRIGGER_LABELS[ev]} ({ev})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                  Description (Optional)
                </label>
                <textarea
                  rows={3}
                  value={meta.description}
                  onChange={(e) =>
                    setMeta((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Describe what this workflow automates..."
                  className="sw-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="p-4 space-y-4">
              <div className="p-3 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4]">
                <span className="text-xs font-bold text-[#112018]">
                  {selectedNode.data?.step_type}
                </span>
                <p className="text-[11px] text-[#52645a] mt-0.5">
                  Configure step parameters below. Changes update the canvas live.
                </p>
              </div>

              {/* Wait */}
              {selectedNode.data?.step_type === 'Wait' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Duration
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={selectedNode.data.config?.value || '1'}
                      onChange={(e) => updateSelectedNodeConfig('value', e.target.value)}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Unit
                    </label>
                    <select
                      value={selectedNode.data.config?.unit || 'hours'}
                      onChange={(e) => updateSelectedNodeConfig('unit', e.target.value)}
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days">Days</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Send WhatsApp / Send Email */}
              {(selectedNode.data?.step_type === 'Send WhatsApp' ||
                selectedNode.data?.step_type === 'Send Email') && (
                <div>
                  <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                    Select Template
                  </label>
                  <select
                    value={selectedNode.data.config?.template_id || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const list =
                        selectedNode.data.step_type === 'Send Email'
                          ? emailTemplates
                          : waTemplates;
                      const found = list.find((t) => String(t.id) === String(val));
                      updateSelectedNodeConfig('template_id', val);
                      if (found) {
                        updateSelectedNodeConfig('template_name', found.name);
                      }
                    }}
                    className="sw-input w-full px-3 py-2 bg-white"
                  >
                    <option value="">-- Choose Template --</option>
                    {(selectedNode.data.step_type === 'Send Email'
                      ? emailTemplates
                      : waTemplates
                    ).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Condition */}
              {selectedNode.data?.step_type === 'Condition' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                      Condition Rule
                    </label>
                    <select
                      value={selectedNode.data.config?.condition_type || 'order_completed'}
                      onChange={(e) =>
                        updateSelectedNodeConfig('condition_type', e.target.value)
                      }
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="order_completed">Order Completed?</option>
                      <option value="order_value">Order Total Amount (₹)</option>
                      <option value="customer_type">Customer Type</option>
                      <option value="payment_method">Payment Method</option>
                      <option value="product">Contains Product ID</option>
                      <option value="category">Contains Category ID</option>
                    </select>
                  </div>

                  {selectedNode.data.config?.condition_type === 'order_value' && (
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={selectedNode.data.config?.operator || '>='}
                        onChange={(e) => updateSelectedNodeConfig('operator', e.target.value)}
                        className="sw-input px-2 py-2 bg-white"
                      >
                        <option value=">=">&gt;=</option>
                        <option value=">">&gt;</option>
                        <option value="=">=</option>
                        <option value="<">&lt;</option>
                        <option value="<=">&lt;=</option>
                      </select>
                      <input
                        type="number"
                        placeholder="1000"
                        value={
                          selectedNode.data.config?.expected_value ??
                          selectedNode.data.config?.value ??
                          ''
                        }
                        onChange={(e) => {
                          updateSelectedNodeConfig('expected_value', e.target.value);
                          updateSelectedNodeConfig('value', e.target.value);
                        }}
                        className="sw-input col-span-2 px-3 py-2"
                      />
                    </div>
                  )}

                  {selectedNode.data.config?.condition_type === 'order_completed' && (
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1">
                        Expected State for YES branch
                      </label>
                      <select
                        value={selectedNode.data.config?.expected_value || 'Yes'}
                        onChange={(e) =>
                          updateSelectedNodeConfig('expected_value', e.target.value)
                        }
                        className="sw-input w-full px-3 py-2 bg-white"
                      >
                        <option value="Yes">Yes (Paid / Completed)</option>
                        <option value="No">No (Not Completed)</option>
                      </select>
                    </div>
                  )}

                  {selectedNode.data.config?.condition_type === 'customer_type' && (
                    <select
                      value={selectedNode.data.config?.expected_value || 'returning'}
                      onChange={(e) =>
                        updateSelectedNodeConfig('expected_value', e.target.value)
                      }
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="first_time">First-time Buyer</option>
                      <option value="returning">Returning Buyer</option>
                    </select>
                  )}

                  {selectedNode.data.config?.condition_type === 'payment_method' && (
                    <select
                      value={selectedNode.data.config?.expected_value || 'COD'}
                      onChange={(e) =>
                        updateSelectedNodeConfig('expected_value', e.target.value)
                      }
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="COD">COD</option>
                      <option value="UPI">UPI</option>
                      <option value="Card">Card</option>
                      <option value="Net Banking">Net Banking</option>
                    </select>
                  )}

                  {(selectedNode.data.config?.condition_type === 'product' ||
                    selectedNode.data.config?.condition_type === 'category') && (
                    <input
                      type="text"
                      placeholder="Enter UUID"
                      value={
                        selectedNode.data.config?.product_id ||
                        selectedNode.data.config?.category_id ||
                        selectedNode.data.config?.expected_value ||
                        ''
                      }
                      onChange={(e) => {
                        const key =
                          selectedNode.data.config?.condition_type === 'product'
                            ? 'product_id'
                            : 'category_id';
                        updateSelectedNodeConfig(key, e.target.value);
                        updateSelectedNodeConfig('expected_value', e.target.value);
                      }}
                      className="sw-input w-full px-3 py-2"
                    />
                  )}

                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-[11px] text-purple-900">
                    Drag from the green <strong>YES</strong> handle (left) and red{' '}
                    <strong>NO</strong> handle (right) to branch your workflow.
                  </div>
                </div>
              )}

              {/* Add / Remove Customer Tag */}
              {(selectedNode.data?.step_type === 'Add Customer Tag' ||
                selectedNode.data?.step_type === 'Remove Customer Tag') && (
                <div className="space-y-3">
                  {customerTags.length > 0 && (
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                        Pick Existing Tag
                      </label>
                      <select
                        value={selectedNode.data.config?.tag_name || ''}
                        onChange={(e) => updateSelectedNodeConfig('tag_name', e.target.value)}
                        className="sw-input w-full px-3 py-2 bg-white"
                      >
                        <option value="">-- Select Tag --</option>
                        {customerTags.map((t) => (
                          <option key={t.id} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                      Tag Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. vip, abandoned-cart"
                      value={selectedNode.data.config?.tag_name || ''}
                      onChange={(e) => updateSelectedNodeConfig('tag_name', e.target.value)}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                </div>
              )}

              {/* Generate Coupon */}
              {selectedNode.data?.step_type === 'Generate Coupon' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1">
                        Discount Type
                      </label>
                      <select
                        value={selectedNode.data.config?.discount_type || 'percentage'}
                        onChange={(e) =>
                          updateSelectedNodeConfig('discount_type', e.target.value)
                        }
                        className="sw-input w-full px-3 py-2 bg-white"
                      >
                        <option value="percentage">Percentage (%)</option>
                        <option value="fixed">Fixed (₹)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1">
                        Value
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={selectedNode.data.config?.discount_value || '10'}
                        onChange={(e) =>
                          updateSelectedNodeConfig('discount_value', e.target.value)
                        }
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1">
                        Expiry (Days)
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={selectedNode.data.config?.expiry_days || '7'}
                        onChange={(e) =>
                          updateSelectedNodeConfig('expiry_days', e.target.value)
                        }
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#112018] mb-1">
                        Min Cart (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={selectedNode.data.config?.min_order_value || '0'}
                        onChange={(e) =>
                          updateSelectedNodeConfig('min_order_value', e.target.value)
                        }
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Send Coupon */}
              {selectedNode.data?.step_type === 'Send Coupon' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Channel
                    </label>
                    <select
                      value={selectedNode.data.config?.channel || 'email'}
                      onChange={(e) => updateSelectedNodeConfig('channel', e.target.value)}
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="email">Email</option>
                      <option value="whatsapp">WhatsApp</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Template
                    </label>
                    <select
                      value={selectedNode.data.config?.template_id || ''}
                      onChange={(e) => updateSelectedNodeConfig('template_id', e.target.value)}
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="">-- Choose Template --</option>
                      {(selectedNode.data.config?.channel === 'whatsapp'
                        ? waTemplates
                        : emailTemplates
                      ).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Webhook */}
              {selectedNode.data?.step_type === 'Webhook' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      HTTP Method
                    </label>
                    <select
                      value={selectedNode.data.config?.method || 'POST'}
                      onChange={(e) => updateSelectedNodeConfig('method', e.target.value)}
                      className="sw-input w-full px-3 py-2 bg-white"
                    >
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="GET">GET</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Endpoint URL
                    </label>
                    <input
                      type="url"
                      placeholder="https://hooks.example.com/swadyum"
                      value={selectedNode.data.config?.url || ''}
                      onChange={(e) => updateSelectedNodeConfig('url', e.target.value)}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#112018] mb-1">
                      Secret Header (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="X-Webhook-Secret"
                      value={selectedNode.data.config?.secret_header || ''}
                      onChange={(e) =>
                        updateSelectedNodeConfig('secret_header', e.target.value)
                      }
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                </div>
              )}

              {/* End Automation */}
              {selectedNode.data?.step_type === 'End Automation' && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                  This terminal node marks the automation run as completed when reached.
                </p>
              )}
            </div>
          )}
        </aside>
      </div>

      <WorkflowTemplatesModal
        isOpen={isRecipesOpen}
        onClose={() => setIsRecipesOpen(false)}
        onSelectRecipe={applyRecipeToCanvas}
      />
    </div>
  );
}

export default function AutomationEditor() {
  return (
    <ReactFlowProvider>
      <AutomationCanvasEditor />
    </ReactFlowProvider>
  );
}
