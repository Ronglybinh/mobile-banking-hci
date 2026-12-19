const statusPanel = document.getElementById('statusPanel');
const loginPanel = document.getElementById('loginPanel');
const dashboardPanel = document.getElementById('dashboardPanel');
const loginForm = document.getElementById('loginForm');
const resetRequestForm = document.getElementById('resetRequestForm');
const passwordRecoveryPanel = document.getElementById('passwordRecoveryPanel');
const passwordRecoveryForm = document.getElementById('passwordRecoveryForm');
const filterForm = document.getElementById('filterForm');
const eventsBody = document.getElementById('eventsBody');
const surveyResponsesBody = document.getElementById('surveyResponsesBody');
const surveyHeaders = document.getElementById('surveyHeaders');
const comparisonBody = document.getElementById('comparisonBody');
const csvExportButton = document.getElementById('csvExportButton');
const xlsxExportButton = document.getElementById('xlsxExportButton');
const surveyCsvExportButton = document.getElementById('surveyCsvExportButton');
const surveyXlsxExportButton = document.getElementById('surveyXlsxExportButton');
const config = window.RESEARCH_BACKEND_CONFIG || {};
const publicApiKey = config.publishableKey || config.anonKey || '';
const eventColumns = [
  ['timestamp', 'Timestamp'],
  ['event_type', 'Event'],
  ['participant_id', 'Participant ID'],
  ['version', 'Version'],
  ['task_id', 'Task ID'],
  ['session_id', 'Session ID'],
  ['event_data', 'Event data'],
  ['event_id', 'Event ID']
];
const surveyQuestionColumns = Array.from({ length: 19 }, (_, index) => {
  const question = `q${String(index + 2).padStart(2, '0')}`;
  const title = question === 'q08'
    ? 'Q08. How often have autofill or automatic input-correction features been used in mobile applications?'
    : question.toUpperCase();
  return [question, title];
});
const q07Choices = [
  ['wrong_recipient', 'Q07_Wrong recipient'],
  ['incorrect_account_number', 'Q07_Incorrect account number'],
  ['incorrect_amount', 'Q07_Incorrect amount'],
  ['missing_information', 'Q07_Missing information'],
  ['confusing_error_messages', 'Q07_Confusing error messages'],
  ['none', 'Q07_None'],
  ['other', 'Q07_Other', 'Q07_Other_Selected']
];
const surveyMetadataColumns = [
  ['response_id', 'Response ID'],
  ['participant_id', 'Participant ID'],
  ['session_id', 'Session ID'],
  ['version', 'Version'],
  ['task_id', 'Task ID'],
  ['submitted_at', 'Submitted At'],
  ['age_18_confirmed', 'Age 18+ confirmed'],
  ['eligibility_status', 'Eligibility']
];
const state = { client: null, events: [], sessions: [], statsEvents: [], questionnaires: [] };
const recoveryParams = new URLSearchParams(window.location.hash.slice(1));
const queryParams = new URLSearchParams(window.location.search);
let passwordRecoveryPending = ['recovery', 'invite'].includes(recoveryParams.get('type'))
  || ['recovery', 'invite'].includes(queryParams.get('type'))
  || Boolean(queryParams.get('code'));

function setStatus(message, kind = '') {
  statusPanel.textContent = message;
  statusPanel.className = `status-panel${kind ? ` ${kind}` : ''}`;
}

function showLogin(message) {
  loginPanel.classList.remove('hidden');
  dashboardPanel.classList.add('hidden');
  passwordRecoveryPanel.classList.add('hidden');
  loginForm.classList.remove('hidden');
  resetRequestForm.classList.add('hidden');
  if (message) setStatus(message);
}

function showResetRequest() {
  loginPanel.classList.remove('hidden');
  dashboardPanel.classList.add('hidden');
  passwordRecoveryPanel.classList.add('hidden');
  loginForm.classList.add('hidden');
  resetRequestForm.classList.remove('hidden');
  document.getElementById('resetEmailInput').value = document.getElementById('emailInput').value.trim();
  setStatus('Enter the email address associated with your researcher account.');
}

function showPasswordRecovery(message) {
  loginPanel.classList.add('hidden');
  dashboardPanel.classList.add('hidden');
  passwordRecoveryPanel.classList.remove('hidden');
  if (message) setStatus(message);
}

async function initialize() {
  if (config.enabled !== true || !config.supabaseUrl || !publicApiKey) {
    const blockers = [];
    if (config.enabled !== true) blockers.push('backend.enabled is false');
    if (!config.supabaseUrl) blockers.push('supabaseUrl is missing');
    if (!publicApiKey) blockers.push('publishableKey is missing');
    setStatus(`Research Logs are unavailable: ${blockers.join('; ')}. No dashboard data has been loaded. Keep the backend disabled until collector, database-write, and researcher-access checks pass.`, 'error');
    return;
  }
  try {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    state.client = createClient(config.supabaseUrl, publicApiKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    state.client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        passwordRecoveryPending = true;
        showPasswordRecovery('Verify the reset link, then choose a new password.');
      }
    });
    const { data, error } = await state.client.auth.getSession();
    if (error) throw error;
    if (passwordRecoveryPending && data.session) {
      showPasswordRecovery('Choose a new password for your account.');
    } else if (passwordRecoveryPending) {
      showLogin('This password link is invalid or expired. Sign in or request a new reset link.');
    } else if (data.session) await authorize(data.session.user);
    else showLogin('Sign in with an authorized researcher account to continue.');
  } catch (error) {
    console.error('Research dashboard initialization failed:', error);
    if (passwordRecoveryPending) {
      showLogin(`The password link could not be verified: ${error.message}. Request a new reset link.`);
    } else {
      setStatus(`The research dashboard could not initialize: ${error.message}`, 'error');
    }
  }
}

async function authorize(user) {
  dashboardPanel.classList.add('hidden');
  loginPanel.classList.add('hidden');
  passwordRecoveryPanel.classList.add('hidden');
  setStatus('Verifying researcher access…');
  let data;
  let error;
  try {
    ({ data, error } = await state.client
      .from('researcher_access')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle());
  } catch (requestError) {
    console.error('Researcher role lookup failed:', requestError);
    showLogin(`Researcher access could not be verified: ${requestError.message}`);
    return;
  }
  if (error) {
    console.error('Researcher role lookup failed:', error);
    showLogin(`Researcher access could not be verified: ${error.message}`);
    return;
  }
  if (!data || !['researcher', 'admin'].includes(data.role)) {
    const { error: signOutError } = await state.client.auth.signOut();
    showLogin(signOutError
      ? `This account is not authorized, and sign-out failed: ${signOutError.message}`
      : 'This account does not have an authorized researcher or administrator role.');
    return;
  }
  document.getElementById('signedInAs').textContent = `Signed in as ${user.email} (${data.role})`;
  dashboardPanel.classList.remove('hidden');
  setStatus('Authorized. Results below are queried from the configured database.', 'success');
  await loadDashboard();
}

async function fetchAllRows(makeQuery) {
  const pageSize = 1000;
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await makeQuery().range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

function readFilters() {
  const from = document.getElementById('fromFilter').value;
  const to = document.getElementById('toFilter').value;
  if (from && to && from > to) throw new Error('The start date must not be after the end date.');
  return {
    version: document.getElementById('versionFilter').value,
    task: document.getElementById('taskFilter').value.trim(),
    participantId: document.getElementById('participantFilter').value.trim().toUpperCase(),
    eventType: document.getElementById('eventTypeFilter').value,
    from,
    to
  };
}

function applyCommonFilters(query, filters) {
  if (filters.version) query = query.eq('version', filters.version);
  if (filters.task) query = query.eq('task_id', filters.task);
  if (filters.participantId) query = query.eq('participant_id', filters.participantId);
  return query;
}

function applyDateFilters(query, column, filters) {
  if (filters.from) query = query.gte(column, `${filters.from}T00:00:00.000Z`);
  if (filters.to) query = query.lte(column, `${filters.to}T23:59:59.999Z`);
  return query;
}

async function loadDashboard() {
  setStatus('Loading filtered research records from Supabase…');
  csvExportButton.disabled = true;
  xlsxExportButton.disabled = true;
  state.events = [];
  state.sessions = [];
  state.statsEvents = [];
  state.questionnaires = [];
  renderDashboard();
  try {
    const filters = readFilters();
    const eventsPromise = fetchAllRows(() => {
      let query = state.client.from('research_events')
        .select('event_id, session_id, participant_id, version, task_id, event_type, timestamp, event_data')
        .order('timestamp', { ascending: false });
      query = applyCommonFilters(query, filters);
      if (filters.eventType) query = query.eq('event_type', filters.eventType);
      return applyDateFilters(query, 'timestamp', filters);
    });
    const sessionsPromise = fetchAllRows(() => {
      let query = state.client.from('study_sessions')
        .select('session_id, participant_id, version, task_id, started_at, completed_at, task_success, task_completion_time_ms')
        .not('started_at', 'is', null)
        .order('started_at', { ascending: false });
      query = applyCommonFilters(query, filters);
      return applyDateFilters(query, 'started_at', filters);
    });
    const [events, sessions] = await Promise.all([eventsPromise, sessionsPromise]);
    const eventSessionIds = filters.eventType
      ? new Set(events.map((event) => event.session_id))
      : null;
    state.events = events;
    state.sessions = eventSessionIds
      ? sessions.filter((session) => eventSessionIds.has(session.session_id))
      : sessions;
    state.statsEvents = eventSessionIds
      ? await loadEventsForSessions([...eventSessionIds])
      : events;
    state.questionnaires = await loadQuestionnaires(filters);
    renderDashboard();
    csvExportButton.disabled = state.events.length === 0;
    xlsxExportButton.disabled = state.events.length === 0;
    surveyCsvExportButton.disabled = state.questionnaires.length === 0;
    surveyXlsxExportButton.disabled = state.questionnaires.length === 0;
    setStatus(`Loaded ${state.sessions.length} matching task sessions and ${state.events.length} matching event records from the database.`, 'success');
  } catch (error) {
    console.error('Research dashboard query failed:', error);
    state.events = [];
    state.sessions = [];
    state.statsEvents = [];
    state.questionnaires = [];
    renderDashboard();
    eventsBody.innerHTML = '';
    addTableMessage(eventsBody, 8, `Unable to load database results: ${error.message}`);
    surveyResponsesBody.replaceChildren();
    addTableMessage(surveyResponsesBody, 40, `Unable to load database survey results: ${error.message}`);
    csvExportButton.disabled = true;
    xlsxExportButton.disabled = true;
    surveyCsvExportButton.disabled = true;
    surveyXlsxExportButton.disabled = true;
    setStatus(`Database query failed: ${error.message}`, 'error');
  }
}

async function loadEventsForSessions(sessionIds) {
  const rows = [];
  for (let index = 0; index < sessionIds.length; index += 100) {
    const { data, error } = await state.client.from('research_events')
      .select('session_id, event_type')
      .in('session_id', sessionIds.slice(index, index + 100));
    if (error) throw error;
    rows.push(...(data || []));
  }
  return rows;
}

async function loadQuestionnaires(filters) {
  return fetchAllRows(() => {
    let query = state.client.from('questionnaire_responses')
      .select('response_id, participant_id, session_id, version, task_id, submitted_at, consent_status, eligibility_status, age_18_confirmed, q02, q03, q04, q05, q06, q07, q07_other, q08, q09, q10, q11, q12, q13, q14, q15, q16, q17, q18, q19, q20')
      .eq('consent_status', true)
      .eq('eligibility_status', 'eligible')
      .not('q09', 'is', null)
      .order('submitted_at', { ascending: false });
    query = applyCommonFilters(query, filters);
    return applyDateFilters(query, 'submitted_at', filters);
  });
}

function renderDashboard() {
  const sessions = state.sessions;
  const completed = sessions.filter((session) => session.completed_at);
  const successful = completed.filter((session) => session.task_success === true);
  const durations = completed.map((session) => session.task_completion_time_ms)
    .filter((value) => Number.isFinite(value));
  const inputErrors = state.events.filter((event) => event.event_type === 'input_error');
  const participants = new Set(sessions.map((session) => session.participant_id));
  setText('participantsStat', participants.size);
  setText('sessionsStat', sessions.length);
  setText('completedStat', completed.length);
  setText('successStat', completed.length ? `${(successful.length * 100 / completed.length).toFixed(1)}%` : '—');
  setText('durationStat', durations.length ? `${(durations.reduce((sum, value) => sum + value, 0) / durations.length / 1000).toFixed(2)} s` : '—');
  setText('errorsStat', inputErrors.length);
  renderComparison(sessions, state.statsEvents || state.events, state.questionnaires);
  renderEvents(state.events);
  renderSurveyResponses(state.questionnaires);
  renderSurveyStatistics(state.questionnaires);
}

function renderComparison(sessions, events, questionnaires) {
  comparisonBody.replaceChildren();
  if (!sessions.length) {
    addTableMessage(comparisonBody, 10, 'No task sessions match these filters.');
    return;
  }
  ['V1', 'V2'].forEach((version) => {
    const group = sessions.filter((session) => session.version === version);
    const completed = group.filter((session) => session.completed_at);
    const successCount = completed.filter((session) => session.task_success === true).length;
    const completedIds = new Set(group.map((session) => session.session_id));
    const errorsBySession = new Map();
    const groupEvents = events.filter((event) => completedIds.has(event.session_id));
    events.forEach((event) => {
      if (event.event_type === 'input_error' && completedIds.has(event.session_id)) {
        errorsBySession.set(event.session_id, (errorsBySession.get(event.session_id) || 0) + 1);
      }
    });
    const averages = group.map((session) => errorsBySession.get(session.session_id) || 0);
    const groupDurations = completed.map((session) => session.task_completion_time_ms)
      .filter((value) => Number.isFinite(value));
    const questionnaireIds = new Set(completedIds);
    const groupQuestionnaires = questionnaires.filter((answer) => questionnaireIds.has(answer.session_id));
    const satisfactionRatings = groupQuestionnaires.map((answer) => answer.q17);
    const confidenceRatings = groupQuestionnaires.map((answer) => answer.q12);
    const cells = [
      version,
      group.length,
      completed.length,
      completed.length ? `${(successCount * 100 / completed.length).toFixed(1)}%` : '—',
      mean(groupDurations.map((value) => value / 1000)),
      mean(averages),
      mean(satisfactionRatings),
      mean(confidenceRatings),
      groupEvents.filter((event) => event.event_type === 'autofill_accepted').length,
      groupEvents.filter((event) => event.event_type === 'correction_accepted').length
    ];
    const row = document.createElement('tr');
    cells.forEach((value) => appendCell(row, value));
    comparisonBody.appendChild(row);
  });
}

function renderEvents(events) {
  eventsBody.replaceChildren();
  if (!events.length) addTableMessage(eventsBody, 8, 'No database records match these filters.');
  events.slice(0, 500).forEach((event) => {
    const row = document.createElement('tr');
    [
      new Date(event.timestamp).toLocaleString(),
      event.event_type,
      event.participant_id,
      event.version,
      event.task_id,
      event.session_id,
      JSON.stringify(event.event_data),
      event.event_id
    ].forEach((value, index) => {
      const cell = appendCell(row, value);
      if (index === 6) {
        const pre = document.createElement('pre');
        pre.textContent = String(value);
        cell.replaceChildren(pre);
      }
    });
    eventsBody.appendChild(row);
  });
  document.getElementById('recordCount').textContent = events.length > 500
    ? `Showing 500 of ${events.length} filtered database records. Exports include all ${events.length} records.`
    : `${events.length} filtered database record${events.length === 1 ? '' : 's'}.`;
}

function renderSurveyResponses(responses) {
  const columns = [
    ...surveyMetadataColumns,
    ...surveyQuestionColumns,
    ...q07Choices.map(([, title, exportTitle = title]) => [exportTitle, exportTitle]),
    ['q07_other', 'Q07_Other']
  ];
  surveyHeaders.replaceChildren();
  columns.forEach(([, title]) => {
    const header = document.createElement('th');
    header.textContent = title;
    surveyHeaders.appendChild(header);
  });
  surveyResponsesBody.replaceChildren();
  responses.forEach((response) => {
    const row = document.createElement('tr');
    const choices = Array.isArray(response.q07) ? response.q07 : [];
    const values = [
      ...surveyMetadataColumns.map(([key]) => response[key]),
      ...surveyQuestionColumns.map(([key]) => key === 'q07' ? JSON.stringify(choices) : response[key]),
      ...q07Choices.map(([choice]) => choices.includes(choice) ? 1 : 0),
      response.q07_other
    ];
    values.forEach((value) => appendCell(row, value));
    surveyResponsesBody.appendChild(row);
  });
  document.getElementById('surveyRecordCount').textContent =
    `${responses.length} valid response${responses.length === 1 ? '' : 's'} from Supabase. Each row is one session.`;
  if (!responses.length) addTableMessage(surveyResponsesBody, columns.length, 'No survey responses match these filters.');
}

function renderSurveyStatistics(responses) {
  setText('eligibleParticipantsStat', new Set(responses
    .filter((response) => response.eligibility_status === 'eligible')
    .map((response) => response.participant_id)).size);
  setText('validV1Stat', responses.filter((response) =>
    response.version === 'V1' && response.eligibility_status === 'eligible').length);
  setText('validV2Stat', responses.filter((response) =>
    response.version === 'V2' && response.eligibility_status === 'eligible').length);

  const meansBody = document.getElementById('surveyMeansBody');
  meansBody.replaceChildren();
  for (let question = 9; question <= 18; question += 1) {
    const key = `q${question}`;
    const row = document.createElement('tr');
    appendCell(row, key.toUpperCase());
    ['V1', 'V2'].forEach((version) => {
      const values = responses.filter((response) => response.version === version)
        .map((response) => response[key]).filter((value) => Number.isInteger(value));
      appendCell(row, values.length
        ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2)
        : '—');
    });
    meansBody.appendChild(row);
  }

  const distributionBody = document.getElementById('surveyDistributionBody');
  distributionBody.replaceChildren();
  ['V1', 'V2'].forEach((version) => {
    const versionRows = responses.filter((response) => response.version === version);
    for (let question = 9; question <= 18; question += 1) {
      const key = `q${question}`;
      const row = document.createElement('tr');
      appendCell(row, version);
      appendCell(row, key.toUpperCase());
      for (let rating = 1; rating <= 5; rating += 1) {
        appendCell(row, versionRows.filter((response) => response[key] === rating).length);
      }
      distributionBody.appendChild(row);
    }
  });

  const q07Body = document.getElementById('q07StatsBody');
  q07Body.replaceChildren();
  q07Choices.forEach(([choice, label]) => {
    const row = document.createElement('tr');
    appendCell(row, label.replace(/^Q07_/, ''));
    ['V1', 'V2', 'All'].forEach((version) => {
      const group = version === 'All' ? responses : responses.filter((response) => response.version === version);
      appendCell(row, group.filter((response) => Array.isArray(response.q07)
        && response.q07.includes(choice)).length);
    });
    q07Body.appendChild(row);
  });

  const profileBody = document.getElementById('profileStatsBody');
  profileBody.replaceChildren();
  [
    { question: 'Q04', key: 'q04', labels: ['Never', 'Rarely', 'Sometimes', 'Often', 'Very often'] },
    { question: 'Q05', key: 'q05', labels: ['Not at all familiar', '2', '3', '4', 'Extremely familiar'] }
  ].forEach(({ question, key, labels }) => {
    labels.forEach((label, index) => {
      const rating = index + 1;
      const row = document.createElement('tr');
      appendCell(row, question);
      appendCell(row, label);
      ['V1', 'V2', 'All'].forEach((version) => {
        const group = version === 'All' ? responses : responses.filter((response) => response.version === version);
        appendCell(row, group.filter((response) => response[key] === rating).length);
      });
      profileBody.appendChild(row);
    });
  });
}

function mean(values) {
  return values.length
    ? (values.reduce((total, value) => total + value, 0) / values.length).toFixed(2)
    : '—';
}

function appendCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = value === null || value === undefined ? '—' : String(value);
  row.appendChild(cell);
  return cell;
}

function addTableMessage(body, span, message) {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = span;
  cell.textContent = message;
  row.appendChild(cell);
  body.appendChild(row);
}

function setText(id, value) {
  document.getElementById(id).textContent = String(value);
}

function safeSpreadsheetText(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
}

function exportRows() {
  return state.events.map((event) => ({
    timestamp: event.timestamp,
    event_type: event.event_type,
    participant_id: event.participant_id,
    version: event.version,
    task_id: event.task_id,
    session_id: event.session_id,
    event_data: JSON.stringify(event.event_data),
    event_id: event.event_id
  }));
}

function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  const header = eventColumns.map(([, title]) => title);
  const lines = [header, ...exportRows().map((row) =>
    eventColumns.map(([key]) => safeSpreadsheetText(row[key]))
  )].map((values) => values.map((value) =>
    `"${String(value).replace(/"/g, '""')}"`
  ).join(','));
  download(`\uFEFF${lines.join('\r\n')}`, 'mobile-banking-research-events.csv', 'text/csv;charset=utf-8');
}

async function exportXlsx() {
  try {
    const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const values = [
      eventColumns.map(([, title]) => title),
      ...exportRows().map((row) => eventColumns.map(([key]) => safeSpreadsheetText(row[key])))
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(values, { cellDates: false });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Research Events');
    const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    download(bytes, 'mobile-banking-research-events.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (error) {
    console.error('XLSX export failed:', error);
    setStatus(`XLSX export failed: ${error.message}`, 'error');
  }
}

function surveyExportHeaders() {
  return [
    ...surveyMetadataColumns.map(([, title]) => title),
    ...surveyQuestionColumns.map(([, title]) => title),
    ...q07Choices.map(([, title, exportTitle = title]) => exportTitle),
    'Q07_Other'
  ];
}

function surveyExportRows() {
  return state.questionnaires.map((response) => {
    const choices = Array.isArray(response.q07) ? response.q07 : [];
    return [
      ...surveyMetadataColumns.map(([key]) => response[key]),
      ...surveyQuestionColumns.map(([key]) => key === 'q07' ? JSON.stringify(choices) : response[key]),
      ...q07Choices.map(([choice]) => choices.includes(choice) ? 1 : 0),
      response.q07_other
    ];
  });
}

function exportSurveyCsv() {
  const lines = [surveyExportHeaders(), ...surveyExportRows()].map((values) =>
    values.map((value) => {
      const safeValue = typeof value === 'string' ? safeSpreadsheetText(value) : value ?? '';
      return `"${String(safeValue).replace(/"/g, '""')}"`;
    }).join(',')
  );
  download(`\uFEFF${lines.join('\r\n')}`, 'mobile-banking-survey-responses.csv', 'text/csv;charset=utf-8');
}

async function exportSurveyXlsx() {
  try {
    const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const rows = surveyExportRows().map((row) => row.map((value) =>
      typeof value === 'string' ? safeSpreadsheetText(value) : value ?? ''
    ));
    const worksheet = XLSX.utils.aoa_to_sheet([surveyExportHeaders(), ...rows], { cellDates: false });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Survey Responses');
    const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    download(bytes, 'mobile-banking-survey-responses.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch (error) {
    console.error('Survey XLSX export failed:', error);
    setStatus(`Survey XLSX export failed: ${error.message}`, 'error');
  }
}

function selectDataView(view) {
  const showSurvey = view === 'survey';
  document.getElementById('eventsView').classList.toggle('hidden', showSurvey);
  document.getElementById('surveyView').classList.toggle('hidden', !showSurvey);
  document.getElementById('eventsTab').classList.toggle('active-tab', !showSurvey);
  document.getElementById('surveyTab').classList.toggle('active-tab', showSurvey);
  document.getElementById('eventsTab').setAttribute('aria-selected', String(!showSurvey));
  document.getElementById('surveyTab').setAttribute('aria-selected', String(showSurvey));
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus('Signing in…');
  let data;
  let error;
  try {
    ({ data, error } = await state.client.auth.signInWithPassword({
      email: document.getElementById('emailInput').value.trim(),
      password: document.getElementById('passwordInput').value
    }));
  } catch (requestError) {
    console.error('Researcher sign-in failed:', requestError);
    setStatus(`Sign-in failed: ${requestError.message}`, 'error');
    return;
  }
  if (error) {
    console.error('Researcher sign-in failed:', error);
    setStatus(`Sign-in failed: ${error.message}`, 'error');
    return;
  }
  await authorize(data.user);
});

document.getElementById('forgotPasswordButton').addEventListener('click', showResetRequest);
document.getElementById('cancelResetRequestButton').addEventListener('click', () => {
  showLogin('Password reset cancelled.');
});

resetRequestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = resetRequestForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setStatus('Requesting a password-reset email…');
  try {
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { error } = await state.client.auth.resetPasswordForEmail(
      document.getElementById('resetEmailInput').value.trim(),
      { redirectTo }
    );
    if (error) throw error;
    setStatus('If an account exists for that email, a password-reset link has been sent.', 'success');
  } catch (error) {
    console.error('Password-reset email request failed:', error);
    setStatus(`Password-reset email request failed: ${error.message}`, 'error');
  } finally {
    submitButton.disabled = false;
  }
});

passwordRecoveryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const newPassword = document.getElementById('newPasswordInput').value;
  const confirmPassword = document.getElementById('confirmPasswordInput').value;
  if (newPassword !== confirmPassword) {
    setStatus('The passwords do not match.', 'error');
    return;
  }
  if (!passwordRecoveryPending) {
    setStatus('Use a valid password-reset link before updating the password.', 'error');
    return;
  }

  const submitButton = passwordRecoveryForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setStatus('Updating password…');
  try {
    const { data, error } = await state.client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    if (!data.user) throw new Error('Supabase did not return the updated account.');
    passwordRecoveryPending = false;
    passwordRecoveryForm.reset();
    window.history.replaceState(null, document.title, `${window.location.origin}${window.location.pathname}`);
    setStatus('Password updated. Verifying researcher access…', 'success');
    await authorize(data.user);
  } catch (error) {
    console.error('Password update failed:', error);
    setStatus(`Password update failed: ${error.message}`, 'error');
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById('backToSignInButton').addEventListener('click', async () => {
  passwordRecoveryForm.reset();
  try {
    const { error } = await state.client.auth.signOut();
    if (error) throw error;
    passwordRecoveryPending = false;
    window.history.replaceState(null, document.title, `${window.location.origin}${window.location.pathname}`);
    showLogin('Return to sign in, or request a new password-reset link.');
  } catch (error) {
    console.error('Password-recovery sign-out failed:', error);
    setStatus(`Could not end the password-reset session: ${error.message}`, 'error');
  }
});

document.getElementById('signOutButton').addEventListener('click', async () => {
  let error;
  try {
    ({ error } = await state.client.auth.signOut());
  } catch (requestError) {
    setStatus(`Sign out failed: ${requestError.message}`, 'error');
    return;
  }
  if (error) {
    setStatus(`Sign out failed: ${error.message}`, 'error');
    return;
  }
  showLogin('You have signed out.');
});

filterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  await loadDashboard();
});
csvExportButton.addEventListener('click', exportCsv);
xlsxExportButton.addEventListener('click', exportXlsx);
surveyCsvExportButton.addEventListener('click', exportSurveyCsv);
surveyXlsxExportButton.addEventListener('click', exportSurveyXlsx);
document.getElementById('eventsTab').addEventListener('click', () => selectDataView('events'));
document.getElementById('surveyTab').addEventListener('click', () => selectDataView('survey'));

initialize();
