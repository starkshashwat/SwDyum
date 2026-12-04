import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3"
import { getCorsHeaders } from "../_shared/cors.ts"

const ALLOWED_ORDER_UPDATE_FIELDS = [
  'status',
  'payment_status',
  'tracking_number',
  'courier_name',
  'shipping_address',
  'notes',
  'updated_at',
] as const

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req)
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) throw new Error('Unauthorized: Missing Authorization header')

    const token = authHeader.replace(/^Bearer\s+/i, '')
    const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !user) throw new Error('Unauthorized: Invalid or expired session')

    const { data: profile } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle()
    const userRole = (profile?.role || '').toLowerCase()
    if (!['admin', 'super admin', 'super_admin', 'editor', 'manager'].some(r => userRole.includes(r))) {
      throw new Error(`Forbidden: Admin access required (Current role: ${profile?.role || 'none'})`)
    }

    const { action, order_id, payload, status, note } = await req.json()

    if (!order_id) throw new Error('Missing order_id')

    if (action === 'update_order') {
      const safeUpdate: Record<string, unknown> = {}
      if (payload && typeof payload === 'object') {
        for (const key of ALLOWED_ORDER_UPDATE_FIELDS) {
          if (payload[key] !== undefined) {
            safeUpdate[key] = payload[key]
          }
        }
      }
      safeUpdate.updated_at = new Date().toISOString()

      if (Object.keys(safeUpdate).length <= 1) {
        throw new Error('No permitted order fields provided for update')
      }

      const { data, error } = await supabaseAdmin
        .from('orders')
        .update(safeUpdate)
        .eq('id', order_id)
        .select()
        .single()
      
      if (error) throw error

      return new Response(JSON.stringify({ data }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    if (action === 'update_status') {
      // 1. Fetch original order
      const { data: originalOrder, error: fetchError } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('id', order_id)
        .single()
        
      if (fetchError) throw fetchError

      // 2. Append tracking history
      const history = Array.isArray(originalOrder.tracking_history) ? [...originalOrder.tracking_history] : []
      if (note || status) {
         history.push({
             status: status || originalOrder.status,
             note: note || `Status updated to ${status}`,
             timestamp: new Date().toISOString()
         })
      }

      // 3. Update order
      const { data, error } = await supabaseAdmin
        .from('orders')
        .update({ 
            status: status || originalOrder.status, 
            tracking_history: history,
            updated_at: new Date().toISOString() 
        })
        .eq('id', order_id)
        .select('*, order_items(*)')
        .single()

      if (error) throw error

      // 4. Trigger Automations if status changed
      if (status && originalOrder.status !== status) {
          let eventName = null;
          if (status === 'Paid') eventName = 'order_confirmed';
          else if (status === 'Processing') eventName = 'order_processing';
          else if (status === 'Shipped') eventName = 'order_shipped';
          else if (status === 'Out for Delivery' || status === 'Out For Delivery') eventName = 'out_for_delivery';
          else if (status === 'Delivered') eventName = 'order_delivered';
          else if (status === 'Cancelled') eventName = 'order_cancelled';
          else if (status === 'Refund Initiated') eventName = 'refund_initiated';
          else if (status === 'Refunded') eventName = 'refund_completed';

          if (eventName) {
              try {
                const eventId = `${data.id}_${eventName}`
                const baseRow = {
                  event_id: eventId,
                  event_name: eventName,
                  customer_id: data.customer_id || null,
                  payload: data,
                  processed: false,
                }
                let { error: autoErr } = await supabaseAdmin
                  .from('automation_events')
                  .insert({ ...baseRow, order_id: data.id })
                if (autoErr && (autoErr.code === 'PGRST204' || String(autoErr.message || '').includes('order_id'))) {
                  await supabaseAdmin.from('automation_events').insert(baseRow)
                }
              } catch (err) {
                console.error('Failed to trigger automation:', err)
              }
          }
      }

      return new Response(JSON.stringify({ data }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    throw new Error('Unknown action')

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})
