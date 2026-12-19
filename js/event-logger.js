(function () {
  const EVENT_STORAGE_KEY = 'mobile-banking-hci-research-events';
  const QUEUE_STORAGE_PREFIX = 'mobile-banking-hci-pending-events:';
  const CONFIG = window.RESEARCH_BACKEND_CONFIG || {};
  const publicApiKey = CONFIG.publishableKey || CONFIG.anonKey || '';
  const authorizationToken = CONFIG.anonKey || '';
  const state = {
    participantId: '',
    sessionId: '',
    version: '',
    taskId: '',
    consented: false,
    token: '',
    started: false,
    completed: false,
    validationState: new Map(),
    correctionTimers: new Map(),
    flushPromise: null,
    error: ''
  };

  function uuid() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }

  function readStorage(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || '[]');
    } catch (error) {
      console.error(`Unable to read ${key}:`, error);
      return [];
    }
  }

  function persist(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      state.error = `Local event storage failed: ${error.message}`;
      console.error(state.error);
      return false;
    }
  }

  function isConfigured() {
    return CONFIG.enabled === true
      && Boolean(CONFIG.collectorUrl && publicApiKey && authorizationToken);
  }

  function queueStorageKey() {
    return `${QUEUE_STORAGE_PREFIX}${state.sessionId}`;
  }

  async function request(payload, keepalive = false) {
    const response = await fetch(CONFIG.collectorUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: publicApiKey,
        Authorization: `Bearer ${authorizationToken}`
      },
      body: JSON.stringify(payload),
      keepalive
    });
    if (!response.ok) {
      const detail = await response.text();
      let errorMessage = `Research collector returned ${response.status}`;
      try {
        const errorBody = JSON.parse(detail);
        if (typeof errorBody.code === 'string') errorMessage += ` (${errorBody.code})`;
        if (Array.isArray(errorBody.invalid_fields)
          && errorBody.invalid_fields.every((field) => typeof field === 'string')) {
          errorMessage += `: ${errorBody.invalid_fields.join(', ')}`;
        } else if (typeof errorBody.error === 'string') {
          errorMessage += `: ${errorBody.error}`;
        }
      } catch {
        errorMessage += `: ${detail.slice(0, 300)}`;
      }
      throw new Error(errorMessage);
    }
    return response.json();
  }

  function saveEvent(event, queueForRemote = true) {
    const events = readStorage(EVENT_STORAGE_KEY);
    events.push(event);
    persist(EVENT_STORAGE_KEY, events);
    if (queueForRemote && isConfigured()) {
      const key = queueStorageKey();
      const queue = readStorage(key);
      queue.push(event);
      persist(key, queue);
      flush();
    }
    return event;
  }

  function buildEvent(eventType, eventData = {}) {
    if (!state.consented || !state.participantId || !state.sessionId) return null;
    return {
      event_id: uuid(),
      participant_id: state.participantId,
      session_id: state.sessionId,
      version: state.version,
      task_id: state.taskId,
      event_type: eventType,
      timestamp: new Date().toISOString(),
      event_data: eventData
    };
  }

  function log(eventType, eventData = {}) {
    const postTaskEvent = ['satisfaction_response', 'confidence_response', 'questionnaire_submitted'].includes(eventType);
    if (!state.consented || (state.completed && !postTaskEvent)) return null;
    const event = buildEvent(eventType, eventData);
    return event ? saveEvent(event) : null;
  }

  async function beginSession(context) {
    if (!context.consented) throw new Error('Participant consent is required before research logging.');
    if (context.age18Confirmed !== true) throw new Error('Age eligibility must be confirmed before research logging.');
    state.participantId = context.participantId;
    state.sessionId = uuid();
    state.version = context.version;
    state.taskId = context.taskId;
    state.consented = true;
    state.started = false;
    state.completed = false;
    state.token = '';
    state.questionnaire = {};
    state.validationState.clear();
    state.correctionTimers.clear();
    state.error = '';
    if (!isConfigured()) {
      saveEvent(buildEvent('consent_given', { consented: true }), false);
      return { sessionId: state.sessionId, centralized: false };
    }
    try {
      const result = await request({
        type: 'session_start',
        consented: true,
        participant_id: state.participantId,
        session_id: state.sessionId,
        version: state.version,
        task_id: state.taskId,
        age_group: context.ageGroup,
        age_18_confirmed: context.age18Confirmed,
        timestamp: new Date().toISOString()
      });
      if (typeof result.session_token !== 'string' || !result.session_token) {
        throw new Error('Research collector did not return a session token.');
      }
      state.token = result.session_token;
      saveEvent(buildEvent('consent_given', { consented: true }), false);
      return { sessionId: state.sessionId, centralized: true };
    } catch (error) {
      state.consented = false;
      state.error = error.message;
      throw error;
    }
  }

  function startTask(metrics) {
    if (!state.consented || state.started) return false;
    state.started = true;
    const timestamp = new Date().toISOString();
    const nowMs = performance.now();
    if (metrics) {
      metrics.sessionId = state.sessionId;
      metrics.startTask(timestamp, nowMs);
    }
    log('transaction_started', { trigger: 'first_transfer_open' });
    return true;
  }

  function recordValidation(field, errorType) {
    if (!state.consented || state.completed) return;
    if (!errorType) {
      state.validationState.delete(field);
      return;
    }
    const issueKey = `${field}:${errorType}`;
    if (state.validationState.get(field) === issueKey) return;
    state.validationState.set(field, issueKey);
    log('input_error', { field, error_type: errorType });
  }

  function recordValidationFailed(errors) {
    if (!state.consented || !errors.length) return;
    log('validation_failed', { invalid_fields: errors });
  }

  function recordAutofillSuggested() {
    log('autofill_suggested', { data_types: ['recipient_name', 'account_number'] });
  }

  function recordAutofillAccepted() {
    log('autofill_accepted', { data_types: ['recipient_name', 'account_number'] });
  }

  function suggestCorrection(key, field, errorType) {
    if (state.correctionTimers.has(key)) return;
    state.correctionTimers.set(key, { startedAt: performance.now(), field, errorType });
    log('correction_suggested', { field, error_type: errorType });
  }

  function finishCorrection(key, outcome) {
    const timer = state.correctionTimers.get(key);
    if (!timer) return;
    state.correctionTimers.delete(key);
    const durationMs = Math.max(0, Math.round(performance.now() - timer.startedAt));
    log('correction_time', {
      field: timer.field,
      outcome,
      duration_ms: durationMs,
      duration_seconds: Number((durationMs / 1000).toFixed(3))
    });
  }

  function recordAmountSuggestion(count, inputLength) {
    log('suggested_amounts_shown', { option_count: count, input_length: inputLength });
  }

  function recordTaskMatchingWarning(field) {
    const normalizedField = field === 'account' ? 'account_number'
      : field === 'memo' ? 'transfer_note' : field;
    log('task_matching_warning', { field: normalizedField });
  }

  function finishTask(metrics, success, questionnaire) {
    if (!state.started || state.completed) return false;
    state.correctionTimers.forEach((_, key) => finishCorrection(key, 'ignored'));
    if (metrics && metrics.startedMs !== null) {
      const durationMs = metrics.durationMs;
      log('task_completion_time', {
        duration_ms: durationMs,
        duration_seconds: Number((durationMs / 1000).toFixed(3)),
        unit: 'milliseconds_and_seconds'
      });
    }
    log('transaction_completed', { task_success: Boolean(success), status: success ? 'correct' : 'incorrect' });
    state.questionnaire = questionnaire || {};
    state.completed = true;
    return true;
  }

  function recordQuestionnaire(questionnaire) {
    const satisfaction = questionnaire.q17;
    const confidence = questionnaire.q12;
    if (Number.isInteger(satisfaction)) log('satisfaction_response', { response: satisfaction, scale_min: 1, scale_max: 5 });
    if (Number.isInteger(confidence)) log('confidence_response', { response: confidence, scale_min: 1, scale_max: 5 });
    log('questionnaire_submitted', {
      response_types: Object.keys(questionnaire).filter((key) => /^q(?:0[2-9]|1[0-9]|20)$/.test(key))
    });
  }

  function recordBackNavigation(from, to) {
    log('back_navigation', { from, to });
  }

  function recordTaskInstructionsViewed() {
    log('task_instructions_viewed', {});
  }

  function recordCorrectionAccepted(field, key) {
    log('correction_accepted', { field });
    finishCorrection(key, 'accepted');
  }

  function recordCorrectionRejected(field, key) {
    log('correction_rejected', { field });
    finishCorrection(key, 'rejected');
  }

  function recordAmountSelected(inputLength, optionIndex) {
    log('suggested_amount_selected', { input_length: inputLength, option_index: optionIndex });
  }

  function recordAbandoned() {
    if (state.started && !state.completed) {
      log('task_abandoned', { reason: 'page_closed_or_reloaded' });
    }
  }

  async function submitQuestionnaire(responseId, answers) {
    if (!isConfigured() || !state.token) return { centralized: false };
    const result = await request({
      type: 'questionnaire',
      session_token: state.token,
      response_id: responseId,
      consent_status: true,
      eligibility_status: 'eligible',
      participant_id: state.participantId,
      session_id: state.sessionId,
      version: state.version,
      task_id: state.taskId,
      answers
    });
    if (result.accepted !== true || result.response_id !== responseId) {
      throw new Error('Research server did not confirm the expected response ID.');
    }
    return { centralized: true, responseId: result.response_id };
  }

  function flush() {
    if (!isConfigured() || !state.token || state.flushPromise) return state.flushPromise;
    state.flushPromise = (async () => {
      const key = queueStorageKey();
      while (true) {
        const queue = readStorage(key);
        if (!queue.length) return true;
        const event = queue[0];
        try {
          await request({ type: 'event', session_token: state.token, event }, true);
          const latestQueue = readStorage(key)
            .filter((queuedEvent) => queuedEvent.event_id !== event.event_id);
          persist(key, latestQueue);
        } catch (error) {
          state.error = error.message;
          console.error('Unable to send research event:', error);
          return false;
        }
      }
    })().finally(() => { state.flushPromise = null; });
    return state.flushPromise;
  }

  window.ResearchEventLog = {
    state,
    beginSession,
    startTask,
    log,
    recordValidation,
    recordValidationFailed,
    recordAutofillSuggested,
    recordAutofillAccepted,
    suggestCorrection,
    finishCorrection,
    recordAmountSuggestion,
    recordTaskMatchingWarning,
    finishTask,
    recordQuestionnaire,
    recordBackNavigation,
    recordTaskInstructionsViewed,
    recordCorrectionAccepted,
    recordCorrectionRejected,
    recordAmountSelected,
    recordAbandoned,
    submitQuestionnaire,
    flush,
    isConfigured,
    getLocalEvents: () => readStorage(EVENT_STORAGE_KEY)
  };

  window.addEventListener('pagehide', () => {
    if (!state.started || state.completed) return;
    recordAbandoned();
    flush();
  });
})();
