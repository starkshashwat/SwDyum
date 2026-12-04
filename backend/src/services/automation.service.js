import dns from 'node:dns/promises';
import net from 'node:net';
import { supabaseAdmin } from '../config/supabaseClient.js';
import { CommunicationService } from './communication.service.js';

function normalizePhone10(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function isBlockedIp(rawIp) {
    if (!rawIp) return true;
    let ip = String(rawIp).trim().toLowerCase();
    if (ip.startsWith('[') && ip.endsWith(']')) {
        ip = ip.slice(1, -1);
    }
    if (ip.startsWith('::ffff:')) {
        ip = ip.slice('::ffff:'.length);
    }

    if (net.isIPv4(ip)) {
        const parts = ip.split('.').map(Number);
        const [a, b] = parts;
        if (a === 0) return true; // 0.0.0.0/8
        if (a === 10) return true; // 10.0.0.0/8
        if (a === 127) return true; // 127.0.0.0/8 loopback
        if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
        if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
        if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
        if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
        if (a >= 224) return true; // multicast / reserved
        return false;
    }

    if (net.isIPv6(ip)) {
        if (ip === '::' || ip === '::1') return true;
        if (ip.startsWith('fe80:') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
        if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
        if (ip.startsWith('ff')) return true; // multicast
        return false;
    }

    return true;
}

/**
 * Validates that a webhook URL uses HTTPS and resolves exclusively to public,
 * non-loopback, non-private, non-metadata IP addresses (SSRF protection).
 */
async function validateWebhookUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') {
        throw new Error('Webhook URL is required.');
    }
    let parsed;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new Error('Invalid webhook URL.');
    }

    if (parsed.protocol !== 'https:') {
        throw new Error('Webhook URL must use https://.');
    }
    if (parsed.username || parsed.password) {
        throw new Error('Webhook URL must not include embedded credentials.');
    }

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
        !host ||
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host === 'metadata.google.internal'
    ) {
        throw new Error('Webhook URL host is blocked for security.');
    }

    if (net.isIP(host)) {
        if (isBlockedIp(host)) {
            throw new Error('Webhook target IP address is blocked.');
        }
        return parsed;
    }

    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
        throw new Error('Unable to resolve webhook hostname.');
    }
    for (const rec of records) {
        if (isBlockedIp(rec.address)) {
            throw new Error('Webhook hostname resolves to a blocked private/internal IP.');
        }
    }

    return parsed;
}

export const AutomationService = {
    /**
     * Polls the automation_events table for any events that have processed=false.
     * Processes them by finding matching automations and spawning runs.
     */
    async processUnprocessedEvents() {
        try {
            const { data: events, error } = await supabaseAdmin
                .from('automation_events')
                .select('*')
                .eq('processed', false)
                .order('processed_at', { ascending: true })
                .limit(50);

            if (error) {
                console.error('AutomationService: Error fetching unprocessed events:', error);
                return;
            }

            if (!events || events.length === 0) return;

            for (const event of events) {
                await this.trackEvent(event.event_id, event.event_name, event.customer_id, event.payload, true);
            }
        } catch (err) {
            console.error('AutomationService processUnprocessedEvents Error:', err);
        }
    },

    /**
     * Entry point for triggering an event (e.g. order_placed, abandoned_cart).
     */
    async trackEvent(eventId, eventName, customerId, payload = {}, skipInsert = false) {
        if (!eventId || !eventName || !customerId) {
            console.error('AutomationService: Missing required event parameters.');
            return;
        }

        try {
            if (!skipInsert) {
                const { data: existingEvent } = await supabaseAdmin
                    .from('automation_events')
                    .select('id')
                    .eq('event_id', eventId)
                    .single();

                if (existingEvent) {
                    console.log(`AutomationService: Event ${eventId} already processed. Skipping.`);
                    return;
                }

                const { error: eventErr } = await supabaseAdmin
                    .from('automation_events')
                    .insert({
                        event_id: eventId,
                        event_name: eventName,
                        customer_id: customerId,
                        payload,
                        processed: true,
                    });

                if (eventErr) throw eventErr;
            } else {
                await supabaseAdmin
                    .from('automation_events')
                    .update({ processed: true })
                    .eq('event_id', eventId);
            }

            const { data: automations, error: autoErr } = await supabaseAdmin
                .from('automations')
                .select('id, version')
                .eq('trigger_event', eventName)
                .eq('status', 'Active');

            if (autoErr) throw autoErr;
            if (!automations || automations.length === 0) return;

            for (const automation of automations) {
                const { data: run, error: runErr } = await supabaseAdmin
                    .from('automation_runs')
                    .insert({
                        automation_id: automation.id,
                        automation_version: automation.version,
                        customer_id: customerId,
                        trigger_event_id: eventId,
                        current_step_order: 1,
                        status: 'running',
                        context_data: payload,
                    })
                    .select('*')
                    .single();

                if (runErr) {
                    console.error('AutomationService: Error creating run:', runErr);
                    continue;
                }

                await this.executeNextStep(run.id);
            }
        } catch (error) {
            console.error('AutomationService trackEvent Error:', error);
        }
    },

    /**
     * Evaluates a single condition against the run's context data.
     */
    async evaluateCondition(conditionType, config = {}, run) {
        const contextData = run.context_data || {};

        switch (conditionType) {
            case 'order_completed': {
                const { data: orderExists } = await supabaseAdmin
                    .from('orders')
                    .select('id')
                    .eq('customer_id', run.customer_id)
                    .in('payment_status', ['Paid', 'Captured'])
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .single();

                const expected = config.expected_value === 'Yes';
                const actual = !!orderExists;
                return expected === actual;
            }

            case 'customer_type': {
                const { count } = await supabaseAdmin
                    .from('orders')
                    .select('id', { count: 'exact', head: true })
                    .eq('customer_id', run.customer_id)
                    .in('payment_status', ['Paid', 'Captured']);

                const orderCount = count || 0;
                const expectedType = config.expected_value;
                if (expectedType === 'first_time') return orderCount <= 1;
                if (expectedType === 'returning') return orderCount > 1;
                return true;
            }

            case 'order_value': {
                const orderValue = parseFloat(contextData.total ?? contextData.order_value ?? contextData.cart_value ?? 0);
                const threshold = parseFloat(config.value ?? config.expected_value ?? config.amount ?? 0);
                const operator = config.operator || '>=';

                switch (operator) {
                    case '>': return orderValue > threshold;
                    case '<': return orderValue < threshold;
                    case '=':
                    case '==': return orderValue === threshold;
                    case '>=': return orderValue >= threshold;
                    case '<=': return orderValue <= threshold;
                    default: return true;
                }
            }

            case 'product': {
                const productId = config.product_id || config.expected_value;
                if (!productId) return true;

                const orderId = contextData.id || contextData.order_id;
                if (orderId) {
                    const { data: items } = await supabaseAdmin
                        .from('order_items')
                        .select('product_id')
                        .eq('order_id', orderId)
                        .eq('product_id', productId);
                    return Boolean(items && items.length > 0);
                }

                const items = contextData.items || [];
                return items.some((item) => item.product_id === productId || item.slug === config.product_slug);
            }

            case 'category': {
                const categoryId = config.category_id || config.expected_value;
                if (!categoryId) return true;

                const orderId = contextData.id || contextData.order_id;
                if (orderId) {
                    const { data: items } = await supabaseAdmin
                        .from('order_items')
                        .select('product_id')
                        .eq('order_id', orderId);

                    if (!items || items.length === 0) return false;

                    const productIds = items.map((i) => i.product_id).filter(Boolean);
                    if (productIds.length === 0) return false;

                    const { data: products } = await supabaseAdmin
                        .from('products')
                        .select('id')
                        .in('id', productIds)
                        .eq('category_id', categoryId);

                    return Boolean(products && products.length > 0);
                }
                return false;
            }

            case 'payment_method': {
                const expectedMethod = String(config.expected_value || config.value || '').trim().toLowerCase();
                if (!expectedMethod) return true;
                const actualMethod = String(contextData.payment_method || '').trim().toLowerCase();
                return actualMethod === expectedMethod || actualMethod.includes(expectedMethod);
            }

            case 'has_tag': {
                const tagName = String(config.tag_name || config.expected_value || config.value || '').trim();
                let tagId = config.tag_id || null;

                if (!tagId && tagName) {
                    const { data: tagRow } = await supabaseAdmin
                        .from('customer_tags')
                        .select('id')
                        .ilike('name', tagName)
                        .limit(1)
                        .single();
                    tagId = tagRow?.id || null;
                }
                if (!tagId) return false;

                if (run.customer_id) {
                    const { data: custMatch } = await supabaseAdmin
                        .from('customer_tag_assignments')
                        .select('id')
                        .eq('customer_id', run.customer_id)
                        .eq('tag_id', tagId)
                        .limit(1);
                    if (custMatch && custMatch.length > 0) return true;
                }

                const candidateKeys = [
                    run.customer_id,
                    normalizePhone10(run.customer?.phone || contextData.customer_phone),
                    String(run.customer?.email || contextData.customer_email || '').trim().toLowerCase(),
                ].filter(Boolean);

                if (candidateKeys.length > 0) {
                    try {
                        const { data: entMatch } = await supabaseAdmin
                            .from('entity_tag_assignments')
                            .select('id')
                            .eq('entity_type', 'contact')
                            .eq('tag_id', tagId)
                            .in('entity_id', candidateKeys)
                            .limit(1);
                        if (entMatch && entMatch.length > 0) return true;
                    } catch {
                        // ignore if entity_tag_assignments not yet migrated
                    }
                }
                return false;
            }

            case 'shipping_state': {
                const expectedState = String(config.expected_value || config.state || config.value || '').trim().toLowerCase();
                if (!expectedState) return true;
                const actualState = String(
                    contextData.shipping_address?.state ||
                        contextData.shipping_state ||
                        run.customer?.state ||
                        ''
                )
                    .trim()
                    .toLowerCase();
                return actualState === expectedState;
            }

            default:
                console.log(`Unknown condition type: ${conditionType}`);
                return true;
        }
    },

    /**
     * Evaluates multiple conditions with AND logic.
     */
    async evaluateConditions(conditions, run) {
        if (!conditions || conditions.length === 0) return true;

        for (const condition of conditions) {
            const passed = await this.evaluateCondition(
                condition.condition_type,
                condition,
                run
            );
            if (!passed) return false;
        }
        return true;
    },

    /**
     * Executes a single workflow node/step action.
     * Shared across 2D canvas graph execution and linear step execution.
     */
    async executeStepAction(stepType, config = {}, run) {
        switch (stepType) {
            case 'Wait': {
                const waitValue = parseInt(config.value, 10);
                const waitUnit = config.unit; // 'minutes', 'hours', 'days'
                if (waitValue > 0) {
                    const nextRunTime = new Date();
                    if (waitUnit === 'minutes') nextRunTime.setMinutes(nextRunTime.getMinutes() + waitValue);
                    else if (waitUnit === 'hours') nextRunTime.setHours(nextRunTime.getHours() + waitValue);
                    else if (waitUnit === 'days') nextRunTime.setDate(nextRunTime.getDate() + waitValue);
                    return { waitUntil: nextRunTime.toISOString() };
                }
                return {};
            }

            case 'Send Email': {
                if (run.context_data?.trigger_type === 'cart_abandoned') {
                    const purchaseCompleted = await this.evaluateCondition('order_completed', { expected_value: 'Yes' }, run);
                    if (purchaseCompleted) {
                        await supabaseAdmin.from('abandoned_carts').update({ status: 'recovered' }).eq('customer_id', run.customer_id);
                        return { stoppedByCondition: true, reason: 'Stopped: Customer completed purchase before message was sent.' };
                    }
                }

                const canSendEmail = await CommunicationService.checkPreference(run.customer_id, 'email');
                if (!canSendEmail) {
                    console.log(`Customer ${run.customer_id} opted out of email. Skipping.`);
                    return {};
                }

                await CommunicationService.sendEmail(
                    run.customer,
                    config.template_id,
                    run.context_data,
                    run.id
                );
                return {};
            }

            case 'Send WhatsApp': {
                if (run.context_data?.trigger_type === 'cart_abandoned') {
                    const purchaseCompleted = await this.evaluateCondition('order_completed', { expected_value: 'Yes' }, run);
                    if (purchaseCompleted) {
                        await supabaseAdmin.from('abandoned_carts').update({ status: 'recovered' }).eq('customer_id', run.customer_id);
                        return { stoppedByCondition: true, reason: 'Stopped: Customer completed purchase before message was sent.' };
                    }
                }

                const canSendWA = await CommunicationService.checkPreference(run.customer_id, 'whatsapp');
                if (!canSendWA) {
                    console.log(`Customer ${run.customer_id} opted out of WhatsApp. Skipping.`);
                    return {};
                }

                await CommunicationService.sendWhatsApp(
                    run.customer,
                    config.template_id,
                    run.context_data,
                    run.id
                );
                return {};
            }

            case 'Condition': {
                const conditions = config.conditions || [
                    { condition_type: config.condition_type, ...config },
                ];
                const conditionPassed = await this.evaluateConditions(conditions, run);
                return { conditionPassed };
            }

            case 'Add Customer Tag': {
                const tagName = String(config.tag_name || '').trim();
                if (tagName) {
                    let { data: tag } = await supabaseAdmin
                        .from('customer_tags')
                        .select('id')
                        .eq('name', tagName)
                        .single();

                    if (!tag) {
                        const { data: newTag } = await supabaseAdmin
                            .from('customer_tags')
                            .insert({ name: tagName })
                            .select('id')
                            .single();
                        tag = newTag;
                    }

                    if (tag) {
                        if (run.customer_id) {
                            await supabaseAdmin
                                .from('customer_tag_assignments')
                                .upsert(
                                    {
                                        customer_id: run.customer_id,
                                        tag_id: tag.id,
                                        source: 'automation',
                                        automation_run_id: run.id,
                                    },
                                    { onConflict: 'customer_id,tag_id' }
                                );
                        }

                        const contactKey =
                            normalizePhone10(run.customer?.phone || run.context_data?.customer_phone) ||
                            String(run.customer?.email || run.context_data?.customer_email || '').trim().toLowerCase() ||
                            run.customer_id;

                        if (contactKey) {
                            try {
                                await supabaseAdmin
                                    .from('entity_tag_assignments')
                                    .upsert(
                                        {
                                            tag_id: tag.id,
                                            entity_type: 'contact',
                                            entity_id: contactKey,
                                            source: 'automation',
                                        },
                                        { onConflict: 'tag_id,entity_type,entity_id' }
                                    );
                            } catch {
                                // optional if entity_tag_assignments not yet migrated
                            }
                        }
                    }
                }
                return {};
            }

            case 'Remove Customer Tag': {
                const tagName = String(config.tag_name || '').trim();
                let tagId = config.tag_id || null;

                if (!tagId && tagName) {
                    const { data: tag } = await supabaseAdmin
                        .from('customer_tags')
                        .select('id')
                        .ilike('name', tagName)
                        .limit(1)
                        .single();
                    tagId = tag?.id || null;
                }

                if (tagId) {
                    if (run.customer_id) {
                        await supabaseAdmin
                            .from('customer_tag_assignments')
                            .delete()
                            .eq('customer_id', run.customer_id)
                            .eq('tag_id', tagId);
                    }

                    const candidateKeys = [
                        run.customer_id,
                        normalizePhone10(run.customer?.phone || run.context_data?.customer_phone),
                        String(run.customer?.email || run.context_data?.customer_email || '').trim().toLowerCase(),
                    ].filter(Boolean);

                    if (candidateKeys.length > 0) {
                        try {
                            await supabaseAdmin
                                .from('entity_tag_assignments')
                                .delete()
                                .eq('entity_type', 'contact')
                                .eq('tag_id', tagId)
                                .in('entity_id', candidateKeys);
                        } catch {
                            // optional if entity_tag_assignments not yet migrated
                        }
                    }
                }
                return {};
            }

            case 'Generate Coupon': {
                const code = `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
                const expiryDays = parseInt(config.expiry_days || '30', 10);
                const expiryDate = new Date();
                expiryDate.setDate(expiryDate.getDate() + expiryDays);

                const minVal = parseFloat(config.min_cart_value ?? config.min_order_value ?? '0');
                const maxUses = parseInt(config.usage_limit ?? config.max_uses ?? '1', 10);

                const { data: coupon, error: couponErr } = await supabaseAdmin
                    .from('coupons')
                    .insert({
                        code,
                        description: config.description || 'Auto-generated coupon for automation',
                        discount_type: config.discount_type || 'percentage',
                        discount_value: parseFloat(config.discount_value || '10'),
                        min_order_value: minVal,
                        min_cart_value: minVal,
                        max_uses: maxUses,
                        usage_limit: maxUses,
                        expiry_date: expiryDate.toISOString(),
                        is_active: true,
                    })
                    .select('*')
                    .single();

                if (couponErr) {
                    console.error('Generate Coupon error:', couponErr);
                } else {
                    const updatedContext = {
                        ...run.context_data,
                        coupon_code: coupon.code,
                        coupon_discount: `${coupon.discount_value}${coupon.discount_type === 'percentage' ? '%' : '₹'}`,
                        coupon_expiry: expiryDate.toLocaleDateString('en-IN'),
                        coupon_min_order: coupon.min_cart_value ?? coupon.min_order_value,
                    };
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({ context_data: updatedContext })
                        .eq('id', run.id);
                    run.context_data = updatedContext;
                }
                return {};
            }

            case 'Send Coupon': {
                const channel = config.channel || 'email';
                const templateId = config.template_id;

                if (!run.context_data?.coupon_code) {
                    console.warn('Send Coupon: No coupon_code found in context_data. Ensure Generate Coupon step comes first.');
                }

                if (channel === 'email') {
                    const canSend = await CommunicationService.checkPreference(run.customer_id, 'email');
                    if (canSend) {
                        await CommunicationService.sendEmail(run.customer, templateId, run.context_data, run.id);
                    }
                } else {
                    const canSend = await CommunicationService.checkPreference(run.customer_id, 'whatsapp');
                    if (canSend) {
                        await CommunicationService.sendWhatsApp(run.customer, templateId, run.context_data, run.id);
                    }
                }
                return {};
            }

            case 'Webhook': {
                const parsedUrl = await validateWebhookUrl(config.url);
                const method = ['GET', 'POST', 'PUT'].includes(String(config.method || '').toUpperCase())
                    ? String(config.method).toUpperCase()
                    : 'POST';

                const headers = { 'Content-Type': 'application/json' };
                if (config.secret_header) {
                    headers['X-Webhook-Secret'] = String(config.secret_header);
                }

                const fetchOpts = {
                    method,
                    headers,
                    redirect: 'error',
                    signal: AbortSignal.timeout(10000),
                };
                if (method !== 'GET') {
                    fetchOpts.body = JSON.stringify({
                        automation_id: run.automation_id,
                        run_id: run.id,
                        customer_id: run.customer_id,
                        context: run.context_data,
                    });
                }

                const resp = await fetch(parsedUrl.toString(), fetchOpts);
                if (!resp.ok) {
                    throw new Error(`Webhook returned HTTP ${resp.status}`);
                }
                return {};
            }

            case 'End Automation': {
                return { end: true };
            }

            default:
                console.log(`Unknown step type: ${stepType}`);
                return {};
        }
    },

    /**
     * Executes the current step or canvas node of an automation run.
     */
    async executeNextStep(runId, depth = 0) {
        try {
            if (depth > 100) {
                throw new Error('Automation execution exceeded maximum hop limit (possible cycle).');
            }

            const { data: run, error: runErr } = await supabaseAdmin
                .from('automation_runs')
                .select('*, customer:profiles(*)')
                .eq('id', runId)
                .single();

            if (runErr || !run) throw new Error('Run not found');

            if (['completed', 'cancelled', 'stopped_by_condition', 'failed'].includes(run.status)) {
                return;
            }

            const { data: automation } = await supabaseAdmin
                .from('automations')
                .select('status, canvas_nodes, canvas_edges')
                .eq('id', run.automation_id)
                .single();

            if (automation && automation.status === 'Paused') {
                console.log(`Automation ${run.automation_id} is paused. Keeping run ${runId} waiting.`);
                return;
            }

            // ----------------------------------------------------------------
            // Mode A: 2D Canvas Graph Traversal (canvas_nodes + canvas_edges)
            // ----------------------------------------------------------------
            const canvasNodes = Array.isArray(automation?.canvas_nodes) ? automation.canvas_nodes : [];
            const canvasEdges = Array.isArray(automation?.canvas_edges) ? automation.canvas_edges : [];

            if (canvasNodes.length > 0) {
                const nodeMap = new Map(canvasNodes.map((n) => [n.id, n]));
                const outEdgesMap = new Map();
                const inDegreeMap = new Map();
                for (const edge of canvasEdges) {
                    if (!outEdgesMap.has(edge.source)) outEdgesMap.set(edge.source, []);
                    outEdgesMap.get(edge.source).push(edge);
                    inDegreeMap.set(edge.target, (inDegreeMap.get(edge.target) || 0) + 1);
                }

                let currentNodeId = run.context_data?._current_node_id || null;
                if (currentNodeId === '__COMPLETED__') {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({ status: 'completed', completed_at: new Date().toISOString(), next_execution_at: null })
                        .eq('id', run.id);
                    return;
                }

                if (!currentNodeId) {
                    const triggerNode =
                        canvasNodes.find((n) => n.type === 'triggerNode' || n.id === 'trigger') ||
                        canvasNodes.find((n) => (inDegreeMap.get(n.id) || 0) === 0);

                    const firstEdge = triggerNode ? (outEdgesMap.get(triggerNode.id) || [])[0] : null;
                    currentNodeId = firstEdge?.target || null;
                }

                const currentNode = currentNodeId ? nodeMap.get(currentNodeId) : null;
                if (!currentNode) {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({ status: 'completed', completed_at: new Date().toISOString(), next_execution_at: null })
                        .eq('id', run.id);
                    return;
                }

                const stepType = currentNode.data?.step_type || currentNode.type;
                const config = currentNode.data?.config || {};
                const outcome = await this.executeStepAction(stepType, config, run);

                if (outcome.stoppedByCondition) {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({
                            status: 'stopped_by_condition',
                            completed_at: new Date().toISOString(),
                            error_message: outcome.reason || 'Stopped by condition.',
                        })
                        .eq('id', run.id);
                    return;
                }

                if (outcome.end) {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({ status: 'completed', completed_at: new Date().toISOString(), next_execution_at: null })
                        .eq('id', run.id);
                    return;
                }

                let nextNodeId = null;
                const outEdges = outEdgesMap.get(currentNode.id) || [];

                if (stepType === 'Condition') {
                    if (outcome.conditionPassed) {
                        const yesEdge =
                            outEdges.find((e) => e.sourceHandle === 'yes') ||
                            outEdges.find((e) => e.sourceHandle !== 'no');
                        nextNodeId = yesEdge?.target || null;
                    } else {
                        const noEdge = outEdges.find((e) => e.sourceHandle === 'no');
                        if (!noEdge?.target) {
                            await supabaseAdmin
                                .from('automation_runs')
                                .update({
                                    status: 'stopped_by_condition',
                                    completed_at: new Date().toISOString(),
                                    error_message: 'Condition failed, stopping automation.',
                                })
                                .eq('id', run.id);
                            return;
                        }
                        nextNodeId = noEdge.target;
                    }
                } else {
                    nextNodeId = outEdges[0]?.target || null;
                }

                if (outcome.waitUntil) {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({
                            status: 'waiting',
                            next_execution_at: outcome.waitUntil,
                            context_data: {
                                ...run.context_data,
                                _current_node_id: nextNodeId || '__COMPLETED__',
                            },
                        })
                        .eq('id', run.id);
                    return;
                }

                if (!nextNodeId) {
                    await supabaseAdmin
                        .from('automation_runs')
                        .update({ status: 'completed', completed_at: new Date().toISOString(), next_execution_at: null })
                        .eq('id', run.id);
                    return;
                }

                await supabaseAdmin
                    .from('automation_runs')
                    .update({
                        status: 'running',
                        next_execution_at: null,
                        context_data: {
                            ...run.context_data,
                            _current_node_id: nextNodeId,
                        },
                    })
                    .eq('id', run.id);

                await this.executeNextStep(run.id, depth + 1);
                return;
            }

            // ----------------------------------------------------------------
            // Mode B: Linear Fallback (automation_steps table)
            // ----------------------------------------------------------------
            const { data: step, error: stepErr } = await supabaseAdmin
                .from('automation_steps')
                .select('*')
                .eq('automation_id', run.automation_id)
                .eq('automation_version', run.automation_version)
                .eq('step_order', run.current_step_order)
                .single();

            if (stepErr && stepErr.code === 'PGRST116') {
                await supabaseAdmin
                    .from('automation_runs')
                    .update({
                        status: 'completed',
                        completed_at: new Date().toISOString(),
                        next_execution_at: null,
                    })
                    .eq('id', run.id);
                return;
            } else if (stepErr) {
                throw stepErr;
            }

            let nextStepOrder = run.current_step_order + 1;
            const outcome = await this.executeStepAction(step.step_type, step.config || {}, run);

            if (outcome.stoppedByCondition) {
                await supabaseAdmin
                    .from('automation_runs')
                    .update({
                        status: 'stopped_by_condition',
                        completed_at: new Date().toISOString(),
                        error_message: outcome.reason || 'Stopped by condition.',
                    })
                    .eq('id', run.id);
                return;
            }

            if (outcome.end) {
                await supabaseAdmin
                    .from('automation_runs')
                    .update({
                        status: 'completed',
                        completed_at: new Date().toISOString(),
                        next_execution_at: null,
                    })
                    .eq('id', run.id);
                return;
            }

            if (step.step_type === 'Condition') {
                if (!outcome.conditionPassed) {
                    const noBranchStepOrder = step.config?.no_branch_step_order;
                    if (noBranchStepOrder) {
                        nextStepOrder = noBranchStepOrder;
                    } else {
                        await supabaseAdmin
                            .from('automation_runs')
                            .update({
                                status: 'stopped_by_condition',
                                completed_at: new Date().toISOString(),
                                error_message: 'Condition failed, stopping automation.',
                            })
                            .eq('id', run.id);
                        return;
                    }
                } else {
                    const yesBranchStepOrder = step.config?.yes_branch_step_order;
                    if (yesBranchStepOrder) {
                        nextStepOrder = yesBranchStepOrder;
                    }
                }
            }

            if (outcome.waitUntil) {
                await supabaseAdmin
                    .from('automation_runs')
                    .update({
                        status: 'waiting',
                        next_execution_at: outcome.waitUntil,
                        current_step_order: nextStepOrder,
                    })
                    .eq('id', run.id);
                return;
            }

            await supabaseAdmin
                .from('automation_runs')
                .update({
                    current_step_order: nextStepOrder,
                    status: 'running',
                    next_execution_at: null,
                })
                .eq('id', run.id);

            await this.executeNextStep(run.id, depth + 1);
        } catch (error) {
            console.error('executeNextStep error:', error);
            await supabaseAdmin
                .from('automation_runs')
                .update({
                    status: 'failed',
                    error_message: error.message,
                })
                .eq('id', runId);
        }
    },
};
