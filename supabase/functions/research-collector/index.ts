import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { questionnaireValidationIssues } from './questionnaire-validation.ts';

const MAX_BODY_BYTES = 32_768;
const MAX_REQUESTS_PER_MINUTE = 60;
const allowedCorsHeaders = new Set(['authorization', 'apikey', 'content-type']);
const rateWindows = new Map<string, { start: number; count: number }>();
const eventTypes = new Set([
  'transaction_started', 'transaction_completed', 'input_error', 'validation_failed',
  'autofill_suggested', 'autofill_accepted', 'correction_suggested',
  'correction_accepted', 'correction_rejected', 'correction_time',
  'suggested_amounts_shown', 'suggested_amount_selected', 'task_matching_warning',
  'task_completion_time', 'satisfaction_response', 'confidence_response',
  'questionnaire_submitted', 'task_instructions_viewed', 'back_navigation',
  'task_abandoned'
]);
const fields = new Set([
  'recipient', 'recipient_name', 'account_number', 'amount', 'transfer_note'
]);
const errorTypes = new Set([
  'missing', 'invalid_characters', 'incomplete', 'invalid_length', 'invalid_format',
  'non_positive', 'over_limit', 'over_length', 'recipient_name_mismatch',
  'recipient_name_typo', 'account_number_mismatch', 'transfer_note_whitespace'
]);

function corsHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

function jsonResponse(status: number, body: Record<string, unknown>, origin?: string) {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Vary': 'Origin' });
  if (origin) {
    for (const [name, value] of Object.entries(corsHeaders(origin))) headers.set(name, value);
  }
  return new Response(JSON.stringify(body), {
    status,
    headers
  });
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validParticipantId(value: unknown): value is string {
  return typeof value === 'string' && /^P-[A-Z0-9]{6,20}$/.test(value);
}

function safeInteger(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

function hasOnlyKeys(value: Record<string, unknown>, expected: string[]) {
  return Object.keys(value).every((key) => expected.includes(key))
    && expected.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function validContext(value: Record<string, unknown>) {
  return validUuid(value.session_id)
    && validParticipantId(value.participant_id)
    && (value.version === 'V1' || value.version === 'V2')
    && typeof value.task_id === 'string'
    && value.task_id.length > 0
    && value.task_id.length <= 64;
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return false;
  const time = Date.parse(value);
  return time <= Date.now() + 60_000 && time >= Date.now() - 24 * 60 * 60 * 1000;
}

function validEventData(eventType: string, data: unknown): data is Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const value = data as Record<string, unknown>;
  if (new TextEncoder().encode(JSON.stringify(value)).length > 4096) return false;
  if (Object.keys(value).some((key) => /value|account|recipient_name|memo|amount_value|typed_text/i.test(key))) return false;

  switch (eventType) {
    case 'transaction_started':
      return hasOnlyKeys(value, ['trigger']) && value.trigger === 'first_transfer_open';
    case 'transaction_completed':
      return hasOnlyKeys(value, ['task_success', 'status'])
        && typeof value.task_success === 'boolean'
        && (value.status === 'correct' || value.status === 'incorrect');
    case 'input_error':
    case 'correction_suggested':
      return hasOnlyKeys(value, ['field', 'error_type'])
        && typeof value.field === 'string' && fields.has(value.field)
        && typeof value.error_type === 'string' && errorTypes.has(value.error_type);
    case 'validation_failed':
      return hasOnlyKeys(value, ['invalid_fields'])
        && Array.isArray(value.invalid_fields) && value.invalid_fields.length <= 5
        && value.invalid_fields.every((item) => typeof item === 'string'
          && /^[a-zA-Z]+:(missing|invalid_characters|incomplete|invalid_length|invalid_format|non_positive|over_limit|over_length)$/.test(item));
    case 'autofill_suggested':
    case 'autofill_accepted':
      return hasOnlyKeys(value, ['data_types'])
        && Array.isArray(value.data_types) && value.data_types.length === 2
        && value.data_types.includes('recipient_name') && value.data_types.includes('account_number');
    case 'correction_accepted':
    case 'correction_rejected':
    case 'task_matching_warning':
      return hasOnlyKeys(value, ['field'])
        && typeof value.field === 'string' && fields.has(value.field);
    case 'correction_time':
      return hasOnlyKeys(value, ['field', 'outcome', 'duration_ms', 'duration_seconds'])
        && typeof value.field === 'string' && fields.has(value.field)
        && ['accepted', 'rejected', 'corrected_manually', 'ignored'].includes(String(value.outcome))
        && safeInteger(value.duration_ms, 0, 3_600_000)
        && typeof value.duration_seconds === 'number' && Number.isFinite(value.duration_seconds);
    case 'suggested_amounts_shown':
      return hasOnlyKeys(value, ['option_count', 'input_length'])
        && safeInteger(value.option_count, 1, 32) && safeInteger(value.input_length, 1, 20);
    case 'suggested_amount_selected':
      return hasOnlyKeys(value, ['input_length', 'option_index'])
        && safeInteger(value.input_length, 1, 20) && safeInteger(value.option_index, 0, 31);
    case 'task_completion_time':
      return hasOnlyKeys(value, ['duration_ms', 'duration_seconds', 'unit'])
        && safeInteger(value.duration_ms, 0, 86_400_000)
        && typeof value.duration_seconds === 'number' && Number.isFinite(value.duration_seconds)
        && value.unit === 'milliseconds_and_seconds';
    case 'satisfaction_response':
    case 'confidence_response':
      return hasOnlyKeys(value, ['response', 'scale_min', 'scale_max'])
        && safeInteger(value.response, 1, 5)
        && value.scale_min === 1 && value.scale_max === 5;
    case 'questionnaire_submitted':
      return hasOnlyKeys(value, ['response_types'])
        && Array.isArray(value.response_types) && value.response_types.length <= 19
        && value.response_types.every((item) => typeof item === 'string' && /^q(?:0[2-9]|1[0-9]|20)$/.test(item));
    case 'back_navigation':
      return hasOnlyKeys(value, ['from', 'to'])
        && typeof value.from === 'string' && /^[a-zA-Z]+Screen$/.test(value.from)
        && typeof value.to === 'string' && /^[a-zA-Z]+Screen$/.test(value.to);
    case 'task_abandoned':
      return hasOnlyKeys(value, ['reason']) && value.reason === 'page_closed_or_reloaded';
    case 'task_instructions_viewed':
      return hasOnlyKeys(value, []);
    default:
      return false;
  }
}

function constantTimeEqual(left: string, right: string) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) mismatch |= a[index] ^ b[index];
  return mismatch === 0;
}

function base64UrlEncode(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function signClaims(claims: Record<string, unknown>, secret: string) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const encodedClaims = base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedClaims));
  return `${encodedClaims}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function verifyToken(token: unknown, secret: string) {
  if (typeof token !== 'string' || token.length > 2048) throw new Error('Session token is required.');
  const [encodedClaims, signature] = token.split('.');
  if (!encodedClaims || !signature) throw new Error('Invalid session token.');
  const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedClaims)));
  const expected = await signClaims(claims, secret);
  if (!constantTimeEqual(expected.split('.')[1], signature) || claims.expires_at < Date.now()) {
    throw new Error('Session token is invalid or expired.');
  }
  return claims as Record<string, unknown>;
}

function withinRateLimit(request: Request) {
  const address = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const current = rateWindows.get(address);
  if (!current || now - current.start >= 60_000) {
    rateWindows.set(address, { start: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= MAX_REQUESTS_PER_MINUTE;
}

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => {
      if (!item) return false;
      try {
        const parsed = new URL(item);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
          && parsed.origin === item;
      } catch {
        return false;
      }
    });
  if (!allowedOrigins.includes(origin)) {
    return jsonResponse(403, { error: 'Origin is not allowed.' });
  }
  if (request.method === 'OPTIONS') {
    const requestedMethod = request.headers.get('Access-Control-Request-Method');
    const requestedHeaders = (request.headers.get('Access-Control-Request-Headers') || '')
      .split(',')
      .map((header) => header.trim().toLowerCase())
      .filter(Boolean);
    if (requestedMethod !== 'POST'
      || requestedHeaders.some((header) => !allowedCorsHeaders.has(header))) {
      return jsonResponse(403, { error: 'Preflight request is not allowed.' }, origin);
    }
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, origin);
  if (!withinRateLimit(request)) return jsonResponse(429, { error: 'Rate limit exceeded.' }, origin);

  const publishableKeys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}') as Record<string, unknown>;
  const acceptedApiKeys = [
    Deno.env.get('SUPABASE_ANON_KEY') || '',
    ...Object.values(publishableKeys).filter((key): key is string => typeof key === 'string')
  ].filter(Boolean);
  if (!acceptedApiKeys.some((key) => constantTimeEqual(request.headers.get('apikey') || '', key))) {
    return jsonResponse(401, { error: 'Invalid application key.' }, origin);
  }
  const secret = Deno.env.get('RESEARCH_SESSION_HMAC_SECRET') || '';
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, unknown>;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    || (typeof secretKeys.default === 'string' ? secretKeys.default : '');
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  if (secret.length < 32 || !serviceRoleKey || !supabaseUrl) {
    return jsonResponse(503, { error: 'Research collector server configuration is incomplete.' }, origin);
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_BODY_BYTES) return jsonResponse(413, { error: 'Request is too large.' }, origin);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse(413, { error: 'Request is too large.' }, origin);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { error: 'Request body must be valid JSON.' }, origin);
  }
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    if (body.type === 'session_start') {
      if (body.consented !== true || !validContext(body) || !validTimestamp(body.timestamp)
        || body.age_18_confirmed !== true
        || !['18_24', '25_34', '35_44', '45_or_above', 'prefer_not_to_say'].includes(String(body.age_group))) {
        return jsonResponse(400, { error: 'A valid consented session is required.' }, origin);
      }
      const claims = {
        session_id: body.session_id,
        participant_id: body.participant_id,
        version: body.version,
        task_id: body.task_id,
        age_group: body.age_group,
        age_18_confirmed: body.age_18_confirmed,
        expires_at: Date.now() + 4 * 60 * 60 * 1000
      };
      const sessionToken = await signClaims(claims, secret);
      const consentEvent = {
        event_id: crypto.randomUUID(),
        ...body,
        event_type: 'consent_given',
        event_data: { consented: true }
      };
      delete consentEvent.type;
      delete consentEvent.timestamp;
      consentEvent.timestamp = body.timestamp;
      const { error } = await client.rpc('ingest_research_event', { p_event: consentEvent });
      if (error) throw error;
      return jsonResponse(201, { session_token: sessionToken }, origin);
    }

    const claims = await verifyToken(body.session_token, secret);
    if (body.type === 'event') {
      const event = body.event as Record<string, unknown>;
      if (!event || !validContext(event) || !eventTypes.has(String(event.event_type))
        || !validUuid(event.event_id) || !validTimestamp(event.timestamp)
        || !validEventData(String(event.event_type), event.event_data)
        || String(event.event_type) === 'consent_given') {
        return jsonResponse(400, { error: 'Research event failed validation.' }, origin);
      }
      for (const key of ['session_id', 'participant_id', 'version', 'task_id']) {
        if (event[key] !== claims[key]) return jsonResponse(403, { error: 'Event does not match this session.' }, origin);
      }
      const { data, error } = await client.rpc('ingest_research_event', { p_event: event });
      if (error) throw error;
      return jsonResponse(200, { accepted: true, inserted: data }, origin);
    }

    if (body.type === 'questionnaire') {
      const invalidFields = questionnaireValidationIssues(body, claims);
      if (invalidFields.length) {
        return jsonResponse(400, {
          error: 'Questionnaire response failed validation.',
          code: 'QUESTIONNAIRE_VALIDATION_FAILED',
          invalid_fields: invalidFields
        }, origin);
      }
      const { data, error } = await client.rpc('ingest_questionnaire', {
        p_response: {
          response_id: body.response_id,
          session_id: body.session_id,
          participant_id: body.participant_id,
          version: body.version,
          task_id: body.task_id,
          consent_status: body.consent_status,
          eligibility_status: body.eligibility_status,
          answers: body.answers
        }
      });
      if (error) throw error;
      return jsonResponse(200, { accepted: true, response_id: data }, origin);
    }

    return jsonResponse(400, { error: 'Unsupported collector operation.' }, origin);
  } catch (error) {
    console.error('Research collector request failed:', error);
    return jsonResponse(500, { error: 'The research collector could not persist this request.' }, origin);
  }
});
