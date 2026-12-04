import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3"
import crypto from "node:crypto"
import { Buffer } from "node:buffer"
import { getCorsHeaders } from "../_shared/cors.ts"

const VELOCITY_BASE_URL = Deno.env.get('VELOCITY_BASE_URL') || 'https://shazam.velocity.in'

// ── Crypto Helpers ──────────────────────────────────────────────────────────

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12

function getEncryptionKey() {
    const keyStr = Deno.env.get('SHIPPING_ENCRYPTION_KEY') || Deno.env.get('CREDENTIAL_ENCRYPTION_KEY')
    if (!keyStr) {
        throw Object.assign(
            new Error('Server misconfiguration: SHIPPING_ENCRYPTION_KEY or CREDENTIAL_ENCRYPTION_KEY is missing'),
            { status: 500 }
        )
    }
    const key = Buffer.from(keyStr, 'utf-8')
    if (key.length === 32) return key
    const paddedKey = Buffer.alloc(32)
    key.copy(paddedKey)
    return paddedKey
}

function encrypt(text: string) {
    const key = getEncryptionKey()
    const iv = crypto.randomBytes(IV_LENGTH)
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
    let encrypted = cipher.update(text, 'utf8', 'hex')
    encrypted += cipher.final('hex')
    const authTag = cipher.getAuthTag()
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
}

function decrypt(encryptedText: string) {
    if (!encryptedText || typeof encryptedText !== 'string') return ''
    const parts = encryptedText.split(':')
    if (parts.length !== 3) return ''

    const key = getEncryptionKey()
    try {
        const iv = Buffer.from(parts[0], 'hex')
        const authTag = Buffer.from(parts[1], 'hex')
        const encryptedData = parts[2]
        
        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
        decipher.setAuthTag(authTag)
        let decrypted = decipher.update(encryptedData, 'hex', 'utf8')
        decrypted += decipher.final('utf8')
        return decrypted
    } catch {
        return ''
    }
}

function calculateOrderWeightKg(items: any[]): number {
    let totalWeightGrams = 0
    for (const item of items || []) {
        let itemWeightGrams = 0
        if (item.weight_label) {
            const label = String(item.weight_label).toLowerCase()
            if (label.includes('kg')) {
                itemWeightGrams = parseFloat(label.replace('kg', '')) * 1000
            } else if (label.includes('g')) {
                itemWeightGrams = parseFloat(label.replace('g', ''))
            }
        }
        if (Number.isNaN(itemWeightGrams) || itemWeightGrams <= 0) {
            itemWeightGrams = 500
        }
        totalWeightGrams += itemWeightGrams * Number(item.quantity || 1)
    }
    return Math.max(0.1, totalWeightGrams / 1000)
}

async function selectPackageDimensions(supabaseAdmin: any, totalWeightKg: number) {
    const { data: presets } = await supabaseAdmin
        .from('package_dimension_presets')
        .select('*')
        .order('sort_order', { ascending: true })

    if (!presets || presets.length === 0) {
        return { length_cm: 15, breadth_cm: 10, height_cm: 8 }
    }

    for (const preset of presets) {
        if (totalWeightKg >= Number(preset.min_weight_kg) && totalWeightKg <= Number(preset.max_weight_kg)) {
            return preset
        }
    }
    return presets[presets.length - 1]
}

// ── Velocity Helpers ─────────────────────────────────────────────────────────

async function getOrCreateVelocityProvider(supabaseAdmin: any) {
    const { data: provider } = await supabaseAdmin
        .from('shipping_providers')
        .select('id')
        .eq('code', 'velocity')
        .maybeSingle()

    if (provider?.id) return provider.id

    const { data: newProvider, error } = await supabaseAdmin
        .from('shipping_providers')
        .insert([{ name: 'Velocity', code: 'velocity', active: true }])
        .select('id')
        .single()

    if (error) throw error
    return newProvider.id
}

async function getVelocityAuthToken(supabaseAdmin: any) {
  const { data: creds, error } = await supabaseAdmin
      .from('shipping_credentials')
      .select('encrypted_username, encrypted_api_key')
      .eq('active', true)
      .maybeSingle()

  if (error || !creds) throw new Error('Velocity credentials not configured')
  
  const username = decrypt(creds.encrypted_username)
  const password = decrypt(creds.encrypted_api_key)

  if (!username || !password) {
      throw new Error('Could not decrypt Velocity credentials. Please re-enter them.')
  }

  let formattedUsername = username.trim()
  if (/^\d{10}$/.test(formattedUsername)) {
      formattedUsername = `+91${formattedUsername}`
  }

  const response = await fetch(`${VELOCITY_BASE_URL}/custom/api/v1/auth-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: formattedUsername, password })
  })
  
  if (!response.ok) {
      const txt = await response.text()
      throw new Error(`Velocity Auth failed (${response.status}): ${txt}`)
  }
  const res = await response.json()
  return res.token
}

async function fetchVelocity(endpoint: string, options: any, supabaseAdmin: any) {
    const token = await getVelocityAuthToken(supabaseAdmin)
    const response = await fetch(`${VELOCITY_BASE_URL}${endpoint}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': token,
            ...options.headers
        }
    })
    
    if (!response.ok) {
        const txt = await response.text()
        throw new Error(`Velocity error ${response.status}: ${txt}`)
    }
    
    return await response.json()
}

// ── Main Handler ─────────────────────────────────────────────────────────────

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

    const payload = await req.json()
    const { action } = payload

    if (action === 'save_credentials') {
        const { username, password } = payload
        if (!username || !password) throw new Error('Username and password are required')

        const providerId = await getOrCreateVelocityProvider(supabaseAdmin)
        const lastFour = username.trim().slice(-4).padStart(4, '0')

        await supabaseAdmin.from('shipping_credentials').update({ active: false }).eq('provider_id', providerId).eq('active', true)

        const { data, error } = await supabaseAdmin.from('shipping_credentials').insert([{
            provider_id: providerId,
            encrypted_username: encrypt(username.trim()),
            encrypted_api_key: encrypt(password.trim()),
            key_last_four: lastFour,
            active: true,
            updated_by_admin_id: user.id,
            created_by_admin_id: user.id
        }]).select().single()

        if (error) throw error
        return new Response(JSON.stringify({ success: true, data }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (action === 'credential_status') {
        const { data, error } = await supabaseAdmin
            .from('shipping_credentials')
            .select('key_last_four, test_status, last_tested_at, updated_by_admin_id')
            .eq('active', true)
            .maybeSingle()

        if (error) throw error

        if (!data) {
            return new Response(JSON.stringify({ data: { status: 'not_configured' } }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }

        let updatedByAdminName = null
        if (data.updated_by_admin_id) {
            const { data: adminProfile } = await supabaseAdmin.from('profiles').select('name').eq('id', data.updated_by_admin_id).maybeSingle()
            if (adminProfile) updatedByAdminName = adminProfile.name
        }

        return new Response(JSON.stringify({
            data: {
                key_masked: `••••••${data.key_last_four || '****'}`,
                test_status: data.test_status || 'not_tested',
                last_tested_at: data.last_tested_at,
                updated_by: updatedByAdminName
            }
        }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (action === 'test_connection') {
        let testStatus = 'connected'
        let message = 'Successfully connected to Velocity API.'
        const lastTestedAt = new Date().toISOString()
        try {
            await getVelocityAuthToken(supabaseAdmin)
            await supabaseAdmin.from('shipping_credentials').update({ test_status: 'connected', last_tested_at: lastTestedAt }).eq('active', true)
        } catch (e: any) {
            testStatus = 'invalid_key'
            message = e.message || 'Authentication failed'
            await supabaseAdmin.from('shipping_credentials').update({ test_status: 'invalid_key', last_tested_at: lastTestedAt }).eq('active', true)
        }

        return new Response(JSON.stringify({ status: testStatus, message }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (action === 'sync_warehouse') {
        const { warehouse_id } = payload
        const { data: warehouse } = await supabaseAdmin.from('warehouses').select('*').eq('id', warehouse_id).single()
        if (!warehouse) throw new Error('Warehouse not found')

        const velocityPayload = {
            name: warehouse.name,
            phone_number: warehouse.phone || '',
            email: warehouse.email || '',
            contact_person: warehouse.name,
            address_attributes: {
                street_address: warehouse.address || '',
                zip: warehouse.pincode || '',
                city: warehouse.city || '',
                state: warehouse.state || '',
                country: warehouse.country || 'India'
            }
        }

        const res = await fetchVelocity('/custom/api/v1/warehouse', {
            method: 'POST',
            body: JSON.stringify(velocityPayload)
        }, supabaseAdmin)

        const velocityWarehouseId = res?.payload?.warehouse_id || res?.data?.warehouse_id || res?.warehouse_id || res?.id

        if (velocityWarehouseId) {
            await supabaseAdmin.from('warehouses').update({
                velocity_warehouse_id: String(velocityWarehouseId),
                updated_at: new Date().toISOString()
            }).eq('id', warehouse_id)

            return new Response(JSON.stringify({ success: true, velocity_warehouse_id: velocityWarehouseId }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        throw new Error(`Velocity did not return a warehouse ID: ${JSON.stringify(res)}`)
    }

    if (action === 'sync_shipment') {
        const { shipment_id } = payload
        const { data: shipment } = await supabaseAdmin.from('shipments').select('*').eq('id', shipment_id).single()
        if (!shipment) throw new Error('Shipment not found')

        const trackingRes = await fetchVelocity('/custom/api/v1/order-tracking', {
            method: 'POST',
            body: JSON.stringify({ awbs: [shipment.awb_code] })
        }, supabaseAdmin)

        if (trackingRes.meta?.success && trackingRes.data?.length > 0) {
            const newStatus = trackingRes.data[0].status || shipment.velocity_status
            await supabaseAdmin.from('shipments').update({
                velocity_status: newStatus,
                customer_visible_status: newStatus,
                last_synced_at: new Date().toISOString()
            }).eq('id', shipment_id)
            return new Response(JSON.stringify({ success: true, status: newStatus }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }
        throw new Error('Failed to track shipment from Velocity')
    }

    if (action === 'cancel_shipment') {
        const { shipment_id } = payload
        const { data: shipment } = await supabaseAdmin.from('shipments').select('*').eq('id', shipment_id).single()
        if (!shipment) throw new Error('Shipment not found')

        const res = await fetchVelocity('/custom/api/v1/cancel-order', {
            method: 'POST',
            body: JSON.stringify({ awbs: [shipment.awb_code] })
        }, supabaseAdmin)

        await supabaseAdmin.from('shipments').update({ is_canceled: true, velocity_status: 'Cancelled' }).eq('id', shipment_id)
        await supabaseAdmin.from('shipment_events').insert([{ shipment_id, velocity_status: 'Cancelled', event_time: new Date().toISOString(), created_by_admin_id: user.id }])

        return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    if (action === 'create_shipment') {
        const orderId = payload.order_id
        if (!orderId) throw new Error('order_id is required')

        const { data: order, error: orderErr } = await supabaseAdmin
            .from('orders')
            .select('*, order_items(*)')
            .eq('id', orderId)
            .single()

        if (orderErr || !order) throw new Error('Order not found.')

        const pStatus = String(order.payment_status || '').toLowerCase()
        const pMethod = String(order.payment_method || '').toLowerCase()
        if (pStatus !== 'paid' && pMethod !== 'cod' && pMethod !== 'cash on delivery') {
            throw new Error('Order must be Paid or COD to create a shipment.')
        }

        const providerId = await getOrCreateVelocityProvider(supabaseAdmin)

        let { data: existingShipment, error: idempErr } = await supabaseAdmin
            .from('shipments')
            .select('*')
            .eq('order_id', orderId)
            .eq('provider_id', providerId)
            .eq('direction', 'forward')
            .eq('is_canceled', false)
            .maybeSingle()

        if (idempErr) {
            const fallbackRes = await supabaseAdmin
                .from('shipments')
                .select('*')
                .eq('order_id', orderId)
                .eq('provider_id', providerId)
                .eq('direction', 'forward')
                .neq('internal_status', 'cancelled')
                .maybeSingle()
            existingShipment = fallbackRes.data
        }

        if (existingShipment && existingShipment.internal_status !== 'cancelled') {
            return new Response(JSON.stringify({ success: true, data: existingShipment }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        let warehouse: any = null
        if (payload.warehouse_id) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').eq('id', payload.warehouse_id).maybeSingle()
            warehouse = data
        }
        if (!warehouse) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').eq('is_default', true).maybeSingle()
            warehouse = data
        }
        if (!warehouse) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').limit(1).maybeSingle()
            warehouse = data
        }
        if (!warehouse) {
            throw new Error('No warehouse configured. Please configure a warehouse in Shipping Settings.')
        }

        const items = Array.isArray(order.order_items) ? order.order_items : []
        const calcWeightKg = calculateOrderWeightKg(items)
        const preset = await selectPackageDimensions(supabaseAdmin, calcWeightKg)

        const length = Number(payload.length_cm || preset.length_cm || 15)
        const breadth = Number(payload.breadth_cm || preset.breadth_cm || 10)
        const height = Number(payload.height_cm || preset.height_cm || 8)
        const weight = Number(payload.weight_kg || calcWeightKg)

        const shippingAddress = order.shipping_address || order.shipping_details || {}
        const billingAddress = order.billing_address || order.billing_details || shippingAddress
        const isCod = pMethod === 'cod' || pMethod === 'cash on delivery'
        const paymentMethod = isCod ? 'COD' : 'Prepaid'

        const velocityPayload = {
            order_id: order.id,
            order_date: new Date(order.created_at).toISOString().split('T')[0],
            billing_customer_name: order.customer_name || shippingAddress.name || 'Customer',
            billing_address: billingAddress.address || billingAddress.address_line1 || billingAddress.house_number || '',
            billing_city: billingAddress.city || '',
            billing_pincode: billingAddress.pin_code || billingAddress.zip || '',
            billing_state: billingAddress.state || '',
            billing_country: billingAddress.country || 'India',
            billing_phone: order.customer_phone || shippingAddress.phone || '9999999999',
            shipping_is_billing: true,
            print_label: true,
            order_items: items.map((item: any) => ({
                name: item.product_name,
                sku: item.sku || `SKU-${item.product_id}`,
                units: item.quantity,
                selling_price: item.unit_price,
                discount: 0,
                tax: 0,
                hsn: ''
            })),
            payment_method: paymentMethod,
            sub_total: order.total,
            cod_collectible: isCod ? order.total : 0,
            length,
            breadth,
            height,
            weight,
            pickup_location: warehouse.pickup_location,
            warehouse_id: warehouse.velocity_warehouse_id,
            request_pickup: payload.creation_type === 'order_only' ? false : true
        }

        const velocityRes = await fetchVelocity('/custom/api/v1/forward-order-orchestration', {
            method: 'POST',
            body: JSON.stringify(velocityPayload)
        }, supabaseAdmin)

        const vPayload = velocityRes?.payload || velocityRes || {}

        const shipmentData = {
            order_id: orderId,
            provider_id: providerId,
            direction: 'forward',
            warehouse_id: warehouse.id,
            velocity_order_id: vPayload.order_id,
            velocity_shipment_id: vPayload.shipment_id,
            awb_code: vPayload.awb_code,
            courier_company_id: vPayload.courier_company_id?.toString(),
            courier_name: vPayload.courier_name,
            payment_method: paymentMethod,
            cod_collectible: velocityPayload.cod_collectible,
            sub_total: order.total,
            length_cm: length,
            breadth_cm: breadth,
            height_cm: height,
            weight_kg: weight,
            label_url: vPayload.label_url,
            manifest_url: vPayload.manifest_url,
            velocity_status: 'Order Created',
            internal_status: 'shipment_created',
            customer_visible_status: 'Preparing shipment',
            charges_json: vPayload.charges || {},
            last_synced_at: new Date().toISOString(),
            created_by_admin_id: user.id
        }

        const { data: newShipment, error: insertErr } = await supabaseAdmin
            .from('shipments')
            .insert([shipmentData])
            .select()
            .single()

        if (insertErr) {
            throw new Error(`Shipment created in Velocity but failed to save in database. AWB: ${vPayload.awb_code || ''}`)
        }

        await supabaseAdmin.from('shipment_events').insert([{
            shipment_id: newShipment.id,
            velocity_status: 'Order Created',
            internal_status: 'shipment_created',
            message: 'Shipment created successfully.'
        }])

        const existingHistory = Array.isArray(order.tracking_history) ? order.tracking_history : []
        await supabaseAdmin.from('orders').update({
            status: 'Processing',
            tracking_number: vPayload.awb_code || order.tracking_number || null,
            tracking_history: [
                ...existingHistory,
                {
                    status: 'Processing',
                    timestamp: new Date().toISOString(),
                    note: `Shipment created via Velocity. AWB: ${vPayload.awb_code || 'pending'}`
                }
            ],
            updated_at: new Date().toISOString()
        }).eq('id', orderId)

        return new Response(JSON.stringify({ success: true, data: newShipment }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
    }

    if (action === 'create_reverse_shipment') {
        const orderId = payload.order_id
        if (!orderId) throw new Error('order_id is required')

        const { data: order, error: orderErr } = await supabaseAdmin
            .from('orders')
            .select('*, order_items(*)')
            .eq('id', orderId)
            .single()

        if (orderErr || !order) throw new Error('Order not found.')

        const providerId = await getOrCreateVelocityProvider(supabaseAdmin)

        let warehouse: any = null
        if (payload.warehouse_id) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').eq('id', payload.warehouse_id).maybeSingle()
            warehouse = data
        }
        if (!warehouse) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').eq('is_default', true).maybeSingle()
            warehouse = data
        }
        if (!warehouse) {
            const { data } = await supabaseAdmin.from('warehouses').select('*').limit(1).maybeSingle()
            warehouse = data
        }
        if (!warehouse) throw new Error('No warehouse configured for return delivery.')

        const shipping = order.shipping_address || order.shipping_details || {}
        const items = Array.isArray(order.order_items) ? order.order_items : []

        const velocityReversePayload = {
            order_id: `RET-${orderId}`,
            order_date: new Date(order.created_at).toISOString().split('T')[0],
            carrier_id: payload.carrier_id || '',
            pickup_customer_name: shipping.name || order.customer_name || 'Customer',
            pickup_address: shipping.address || shipping.address_line1 || [shipping.house_number, shipping.street].filter(Boolean).join(', '),
            pickup_city: shipping.city || '',
            pickup_state: shipping.state || '',
            pickup_country: shipping.country || 'India',
            pickup_pincode: shipping.pin_code || shipping.zip || '',
            pickup_phone: shipping.phone || order.customer_phone || '',
            pickup_email: shipping.email || order.customer_email || '',
            shipping_customer_name: warehouse.name || 'Swadyum Warehouse',
            shipping_address: warehouse.address || '',
            shipping_city: warehouse.city || '',
            shipping_state: warehouse.state || '',
            shipping_country: warehouse.country || 'India',
            shipping_pincode: warehouse.pincode || '',
            shipping_phone: warehouse.phone || '',
            shipping_email: warehouse.email || '',
            warehouse_id: warehouse.velocity_warehouse_id || '',
            order_items: items.map((item: any) => ({
                name: item.product_name,
                sku: item.sku || `SKU-${item.product_id}`,
                units: item.quantity,
                selling_price: item.unit_price,
                discount: 0
            })),
            payment_method: 'PREPAID',
            sub_total: order.total,
            length: Number(payload.length || payload.length_cm || 15),
            breadth: Number(payload.breadth || payload.breadth_cm || 10),
            height: Number(payload.height || payload.height_cm || 8),
            weight: Number(payload.weight || payload.weight_kg || 0.5),
            request_pickup: true
        }

        const res = await fetchVelocity('/custom/api/v1/reverse-order-orchestration', {
            method: 'POST',
            body: JSON.stringify(velocityReversePayload)
        }, supabaseAdmin)

        const vPayload = res?.payload || res || {}

        const shipmentData = {
            order_id: orderId,
            provider_id: providerId,
            direction: 'reverse',
            warehouse_id: warehouse.id,
            velocity_order_id: vPayload.order_id,
            velocity_shipment_id: vPayload.shipment_id,
            awb_code: vPayload.awb_code,
            courier_company_id: vPayload.courier_company_id?.toString(),
            courier_name: vPayload.courier_name,
            payment_method: 'PREPAID',
            sub_total: order.total,
            length_cm: velocityReversePayload.length,
            breadth_cm: velocityReversePayload.breadth,
            height_cm: velocityReversePayload.height,
            weight_kg: velocityReversePayload.weight,
            velocity_status: 'Return Order Created',
            internal_status: 'return_created',
            customer_visible_status: 'Return initiated',
            charges_json: vPayload.charges || {},
            last_synced_at: new Date().toISOString(),
            created_by_admin_id: user.id
        }

        const { data: newShipment, error: insertErr } = await supabaseAdmin
            .from('shipments')
            .insert([shipmentData])
            .select()
            .single()

        if (insertErr) {
            throw new Error('Reverse shipment created in Velocity but failed to save locally.')
        }

        await supabaseAdmin.from('shipment_events').insert([{
            shipment_id: newShipment.id,
            velocity_status: 'Return Order Created',
            internal_status: 'return_created',
            message: 'Reverse pickup shipment created.'
        }])

        return new Response(JSON.stringify({ success: true, data: newShipment }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
    }

    throw new Error(`Unknown action: ${action}`)

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: err?.status || 400,
    })
  }
})
