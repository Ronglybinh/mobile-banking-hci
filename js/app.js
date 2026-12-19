(function () {
  const studyData = window.STUDY_DATA || {};
  const target = studyData.targetTransfer || {};
  const state = {
    currentScreen: 'welcomeScreen',
    screenHistory: [],
    currentParticipantId: '',
    condition: 'V1',
    versionLocked: false,
    metrics: null,
    preSurveyAnswers: null,
    responseId: '',
    pendingSurveyResponse: null,
    reviewData: null,
    suggestionData: null,
    dismissedSuggestionKey: '',
    lastAmountSuggestionKey: '',
    touched: new Set(),
    submissionInProgress: false,
    submissionStarted: false,
    consentGiven: false,
    taskStarted: false,
    assignmentInProgress: false
  };

  const screenOrder = [
    'welcomeScreen', 'consentScreen', 'declinedScreen', 'participantIdScreen',
    'preStudyScreen', 'ineligibleScreen', 'versionChoiceScreen',
    'instructionScreen', 'taskScreen', 'conditionScreen', 'homeScreen',
    'transferScreen', 'reviewScreen', 'completionScreen', 'postSurveyScreen',
    'thankYouScreen'
  ];
  const elements = {};
  const fieldIds = ['recipientSelect', 'recipientName', 'accountNumber', 'transferAmount', 'transferMemo'];
  const errorIds = {
    recipientSelect: 'recipientError',
    recipientName: 'recipientNameError',
    accountNumber: 'accountNumberError',
    transferAmount: 'transferAmountError',
    transferMemo: 'transferMemoError'
  };

  function init() {
    cacheElements();
    validateStudyConfig();
    renderConsentInformation();
    resetConsentState();
    bindEvents();
    populateRecipientOptions();
    state.currentParticipantId = generateParticipantId();
    elements.participantIdBox.textContent = state.currentParticipantId;
    elements.balanceValue.textContent = formatCurrency(studyData.balance || '18450.00');
    setTransferDefaults();
    updateProgressBar();
    showScreen('welcomeScreen', { pushHistory: false });
  }

  function cacheElements() {
    document.querySelectorAll('[id]').forEach((node) => { elements[node.id] = node; });
  }

  function bindEvents() {
    elements.welcomeNextBtn.addEventListener('click', () => {
      state.consentGiven = false;
      resetConsentState();
      showScreen('consentScreen');
    });
    document.querySelectorAll('.back-btn').forEach((button) => {
      button.addEventListener('click', goBackToScreen);
    });

    elements.consentNextBtn.addEventListener('click', () => {
      const choice = document.querySelector('input[name="consentChoice"]:checked')?.value;
      if (choice === 'no') {
        state.consentGiven = false;
        elements.consentError.textContent = '';
        showScreen('declinedScreen');
        return;
      }
      if (choice !== 'yes') {
        elements.consentError.textContent = 'Please select whether you agree to participate before continuing.';
        return;
      }
      const ethicsMissing = missingEthicsInformation();
      if (ethicsMissing.length) {
        elements.consentError.textContent = '';
        showToast(`Researcher setup required. Configure these approved study details in js/data.js: ${ethicsMissing.join(', ')}.`, 'error');
        return;
      }
      elements.consentError.textContent = '';
      state.consentGiven = true;
      showScreen('participantIdScreen');
    });
    document.querySelectorAll('input[name="consentChoice"]').forEach((input) => {
      input.addEventListener('change', () => { elements.consentError.textContent = ''; });
    });
    elements.generateParticipantIdBtn.addEventListener('click', () => {
      if (state.versionLocked) {
        showToast('The participant code is locked for this session.', 'error');
        return;
      }
      state.currentParticipantId = generateParticipantId();
      elements.participantIdBox.textContent = state.currentParticipantId;
      showToast('New participant code generated.', 'success');
    });
    elements.participantIdNextBtn.addEventListener('click', async () => {
      if (!state.currentParticipantId) {
        showToast('Generate a participant code before continuing.', 'error');
        return;
      }
      showScreen('preStudyScreen');
    });
    elements.preStudyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!collectPreStudyAnswers()) return;
      if (studyData.assignmentMode === 'demo-choice') {
        showScreen('versionChoiceScreen');
        return;
      }
      if (state.versionLocked) {
        continueToInstructions();
      } else {
        state.condition = resolveAssignedCondition(state.currentParticipantId);
        await lockConditionAndContinue();
      }
    });
    elements.startV1Btn.addEventListener('click', () => chooseVersion('V1'));
    elements.startV2Btn.addEventListener('click', () => chooseVersion('V2'));
    elements.instructionNextBtn.addEventListener('click', () => {
      if (!state.metrics) {
        state.metrics = new StudyMetrics(
          state.currentParticipantId,
          state.condition,
          studyData.taskId || 'TASK-01',
          {
            taskMatchingAssistanceEnabled: isTaskMatchingEnabled(),
            currency: studyData.currency || 'USD',
            sessionId: window.ResearchEventLog.state.sessionId
          }
        );
      }
      renderTaskInstructions();
      showScreen('taskScreen');
    });
    elements.taskStartBtn.addEventListener('click', () => showScreen('conditionScreen'));
    elements.conditionNextBtn.addEventListener('click', () => showScreen('homeScreen'));
    elements.homeTransferBtn.addEventListener('click', () => {
      if (!state.taskStarted) {
        window.ResearchEventLog.startTask(state.metrics);
        state.taskStarted = Boolean(state.metrics && state.metrics.startedMs !== null);
      }
      renderVersionSpecificControls();
      showScreen('transferScreen');
      refreshInputSupport();
    });
    elements.viewTaskBtn.addEventListener('click', () => openTaskModal());
    elements.taskModal.addEventListener('click', (event) => {
      if (event.target === elements.taskModal) closeTaskModal();
    });
    elements.reviewTransferBtn.addEventListener('click', reviewTransfer);
    elements.editTransferBtn.addEventListener('click', () => showScreen('transferScreen'));
    elements.confirmTransferBtn.addEventListener('click', finalizeTransfer);
    elements.completionNextBtn.addEventListener('click', () => showScreen('postSurveyScreen'));
    elements.postSurveyForm.addEventListener('submit', submitQuestionnaire);
    elements.q07Options.addEventListener('change', handleQ07Change);
    elements.q02Options.addEventListener('change', handleQ02Change);
    elements.q02ConfirmationBlock.addEventListener('change', (event) => {
      elements.q02ConfirmationError.textContent = '';
      if (event.target.value === 'no') {
        endIneligible('You must be able to confirm that you are at least 18 years old to participate.');
      }
    });
    elements.q07Other.addEventListener('input', () => {
      elements.q07Error.textContent = '';
    });
    elements.recipientSelect.addEventListener('change', () => {
      recordEdit();
      state.touched.add('recipientSelect');
      const selected = getSelectedRecipient();
      if (selected && state.condition === 'V2') {
        elements.autofillText.textContent = `Suggested recipient: ${selected.name}. Saved account: ${selected.accountNumber}.`;
        elements.autofillPanel.classList.remove('hidden');
        window.ResearchEventLog.recordAutofillSuggested();
      } else {
        elements.autofillPanel.classList.add('hidden');
      }
      refreshInputSupport();
    });
    fieldIds.slice(1).forEach((id) => {
      const input = elements[id];
      input.addEventListener('input', () => {
        recordEdit();
        state.touched.add(id);
        refreshInputSupport();
      });
      input.addEventListener('blur', () => {
        state.touched.add(id);
        refreshInputSupport();
      });
    });
    elements.applyAutofillBtn.addEventListener('click', applyAutofill);
    elements.acceptSuggestionBtn.addEventListener('click', acceptCorrection);
    elements.rejectSuggestionBtn.addEventListener('click', rejectCorrection);
  }

  function resetConsentState() {
    document.querySelectorAll('input[name="consentChoice"]').forEach((input) => {
      input.checked = false;
      input.defaultChecked = false;
    });
  }

  function chooseVersion(version) {
    if (state.assignmentInProgress) return;
    if (studyData.assignmentMode !== 'demo-choice' || !['V1', 'V2'].includes(version)) return;
    if (state.versionLocked) {
      showToast(`This session is already assigned to ${state.condition}.`, 'error');
      return;
    }
    state.condition = version;
    lockConditionAndContinue();
  }

  async function lockConditionAndContinue() {
    if (state.versionLocked || state.assignmentInProgress) return;
    if (!state.consentGiven || !state.preSurveyAnswers
      || state.preSurveyAnswers.q02 === 'under_18'
      || state.preSurveyAnswers.age_18_confirmed !== true) {
      showToast('Consent and age eligibility must be confirmed before the study session starts.', 'error');
      return;
    }
    state.assignmentInProgress = true;
    try {
      await window.ResearchEventLog.beginSession({
        consented: state.consentGiven,
        participantId: state.currentParticipantId,
        version: state.condition,
        taskId: studyData.taskId || 'TASK-01',
        ageGroup: state.preSurveyAnswers.q02,
        age18Confirmed: state.preSurveyAnswers.age_18_confirmed
      });
      state.versionLocked = true;
      continueToInstructions();
    } catch (error) {
      console.error('Unable to initialize the research session:', error);
      showToast(`Could not initialize secure research logging: ${error.message}`, 'error');
    } finally {
      state.assignmentInProgress = false;
    }
  }

  function continueToInstructions() {
    buildConditionCard();
    showScreen('instructionScreen');
  }

  function renderConsentInformation() {
    const ethics = studyData.ethics || {};
    elements.researchTitle.textContent = studyData.researchTitle || '';
    elements.ethicsDuration.textContent = ethics.expectedDuration || 'Not configured in the approved Ethics Form.';
    elements.ethicsRetention.textContent = ethics.retentionPeriod || 'Not configured in the approved Ethics Form.';
    elements.ethicsStorage.textContent = ethics.dataStorageLocation || 'Not configured in the approved Ethics Form.';
    elements.ethicsContact.textContent = ethics.withdrawalContact || 'Not configured in the approved Ethics Form.';

    const missing = missingEthicsInformation();
    elements.ethicsSetupWarning.hidden = missing.length === 0;
    if (missing.length) {
      elements.ethicsSetupWarning.textContent = `Researcher setup required: consent is blocked until these details are supplied from the approved Ethics Form and configured in js/data.js: ${missing.join('; ')}. No values have been inferred.`;
    }

    const backend = window.RESEARCH_BACKEND_CONFIG || {};
    const centralizedStorageConfigured = backend.enabled === true
      && Boolean(backend.collectorUrl && backend.publishableKey && backend.anonKey);
    elements.researchStorageWarning.hidden = centralizedStorageConfigured;
    if (!centralizedStorageConfigured) {
      const backendIssues = [];
      if (backend.enabled !== true) backendIssues.push('enabled is false');
      if (!backend.supabaseUrl) backendIssues.push('supabaseUrl is missing');
      if (!backend.publishableKey) backendIssues.push('publishableKey is missing');
      if (!backend.anonKey) backendIssues.push('anonKey (the legacy anon JWT required by verify_jwt=true) is missing');
      if (!backend.collectorUrl) backendIssues.push('collectorUrl is missing');
      elements.researchStorageWarning.textContent = `Centralized research storage is unavailable. Current browser configuration: ${backendIssues.join('; ')}. The collector CORS/authentication settings, server-side secrets, database writes, and researcher access must also be verified before enabling it. Task-event logs are stored only in this browser’s localStorage; survey answers remain in page memory and are not submitted. Do not collect participant data with this site until the approved storage setup is configured and verified.`;
    }
  }

  function missingEthicsInformation() {
    const ethics = studyData.ethics || {};
    return [
      ['expectedDuration', 'expected participation time (ethics.expectedDuration)'],
      ['retentionPeriod', 'data retention period (ethics.retentionPeriod)'],
      ['dataStorageLocation', 'data storage location (ethics.dataStorageLocation)'],
      ['withdrawalContact', 'withdrawal contact (ethics.withdrawalContact)']
    ].filter(([key]) => typeof ethics[key] !== 'string' || !ethics[key].trim())
      .map(([, label]) => label);
  }

  function handleQ07Change(event) {
    if (event.target.value === 'none' && event.target.checked) {
      elements.q07Options.querySelectorAll('input[type="checkbox"]').forEach((input) => {
        if (input.value !== 'none') input.checked = false;
      });
    } else if (event.target.checked) {
      const noneOption = elements.q07Options.querySelector('input[value="none"]');
      noneOption.checked = false;
    }
    const otherSelected = Boolean(elements.q07Options.querySelector('input[value="other"]:checked'));
    elements.q07OtherGroup.hidden = !otherSelected;
    elements.q07Other.required = otherSelected;
    if (!otherSelected) elements.q07Other.value = '';
    elements.q07Error.textContent = '';
  }

  function handleQ02Change() {
    const ageGroup = elements.q02Options.querySelector('input:checked')?.value;
    elements.q02ConfirmationBlock.hidden = ageGroup !== 'prefer_not_to_say';
    elements.q02ConfirmationBlock.querySelectorAll('input[name="age18Confirmed"]').forEach((input) => {
      input.required = ageGroup === 'prefer_not_to_say';
    });
    elements.q02ConfirmationError.textContent = '';
    elements.q02ConfirmationBlock.querySelectorAll('input[name="age18Confirmed"]').forEach((input) => {
      input.checked = false;
    });
    if (ageGroup === 'under_18') {
      endIneligible('You must be at least 18 years old to participate in this study.');
    }
  }

  function endIneligible(message) {
    state.preSurveyAnswers = null;
    elements.preStudyForm.reset();
    elements.q02ConfirmationBlock.hidden = true;
    elements.q02ConfirmationBlock.querySelectorAll('input[name="age18Confirmed"]').forEach((input) => {
      input.required = false;
    });
    elements.q07OtherGroup.hidden = true;
    elements.q07Other.required = false;
    elements.ineligibleMessage.textContent = message;
    showScreen('ineligibleScreen');
  }

  function collectPreStudyAnswers() {
    const ageGroup = elements.q02Options.querySelector('input:checked')?.value;
    if (ageGroup === 'under_18') {
      endIneligible('You must be at least 18 years old to participate in this study.');
      return false;
    }
    const ageConfirmation = elements.q02ConfirmationBlock.querySelector('input[name="age18Confirmed"]:checked')?.value;
    if (ageGroup === 'prefer_not_to_say' && !ageConfirmation) {
      elements.q02ConfirmationError.textContent = 'Please confirm whether you are at least 18 years old before continuing.';
      elements.preStudyError.textContent = 'Complete the required age confirmation before continuing.';
      return false;
    }
    if (ageGroup === 'prefer_not_to_say' && ageConfirmation === 'no') {
      endIneligible('You must be able to confirm that you are at least 18 years old to participate.');
      return false;
    }
    const unanswered = [...elements.preStudyForm.querySelectorAll('.required-group')]
      .filter((group) => !group.querySelector('input:checked'));
    unanswered.forEach((group) => {
      group.style.border = '1px solid #c13b3b';
      group.style.borderRadius = '10px';
    });
    if (unanswered.length) {
      if (!elements.q07Options.querySelector('input:checked')) {
        elements.q07Error.textContent = 'Please answer Q07 by selecting at least one option.';
      }
      elements.preStudyError.textContent = 'Answer each profile question and select at least one Q07 option to continue.';
      return false;
    }
    const selectedProblems = [...elements.q07Options.querySelectorAll('input:checked')].map((input) => input.value);
    if (selectedProblems.includes('none') && selectedProblems.length > 1) {
      elements.q07Error.textContent = '“None” cannot be selected with another option.';
      elements.preStudyError.textContent = 'Review the Q07 selection.';
      return false;
    }
    const q07Other = elements.q07Options.querySelector('input[value="other"]:checked')
      ? elements.q07Other.value.trim()
      : '';
    if (elements.q07Options.querySelector('input[value="other"]:checked') && !q07Other) {
      elements.q07Error.textContent = 'Please describe the other problem you experienced before continuing.';
      elements.preStudyError.textContent = 'Complete the required Q07 Other description before continuing.';
      return false;
    }
    const formData = new FormData(elements.preStudyForm);
    state.preSurveyAnswers = {
      q02: formData.get('q02'),
      age_18_confirmed: ageGroup === 'prefer_not_to_say' ? ageConfirmation === 'yes' : true,
      q03: formData.get('q03'),
      q04: Number(formData.get('q04')),
      q05: Number(formData.get('q05')),
      q06: Number(formData.get('q06')),
      q07: selectedProblems,
      q07_other: q07Other || null,
      q08: Number(formData.get('q08'))
    };
    elements.preStudyError.textContent = '';
    elements.q02ConfirmationError.textContent = '';
    elements.q07Error.textContent = '';
    return true;
  }

  function resolveAssignedCondition(participantId) {
    if (studyData.assignmentMode === 'researcher') {
      return studyData.researcherVersion === 'V2' ? 'V2' : 'V1';
    }
    if (typeof window.resolveAssignedCondition === 'function') {
      return window.resolveAssignedCondition(participantId);
    }
    return 'V1';
  }

  function isTaskMatchingEnabled() {
    return state.condition === 'V2' && studyData.taskMatchingAssistanceEnabled === true;
  }

  function validateStudyConfig() {
    if (!['researcher', 'demo-choice', 'auto'].includes(studyData.assignmentMode)) {
      throw new Error(`Unsupported assignmentMode: ${studyData.assignmentMode}`);
    }
    if (studyData.assignmentMode === 'researcher' && !['V1', 'V2'].includes(studyData.researcherVersion)) {
      throw new Error('researcherVersion must be either V1 or V2.');
    }
    if (!Number.isFinite(Number(studyData.maxAmount)) || Number(studyData.maxAmount) <= 0) {
      throw new Error('maxAmount must be a positive number.');
    }
    if (!Number.isInteger(studyData.amountDecimalPlaces) || studyData.amountDecimalPlaces < 0) {
      throw new Error('amountDecimalPlaces must be a non-negative integer.');
    }
    if (!Number.isFinite(Number(target.amount)) || Number(target.amount) <= 0
      || Number(target.amount) > Number(studyData.maxAmount)) {
      throw new Error('targetTransfer.amount must be positive and within maxAmount.');
    }
    try {
      new Intl.NumberFormat(studyData.currencyLocale || 'en-US', {
        style: 'currency',
        currency: studyData.currency || 'USD'
      });
    } catch (error) {
      throw new Error(`Invalid currency configuration: ${error.message}`);
    }
  }

  function generateParticipantId() {
    return typeof window.generateParticipantId === 'function'
      ? window.generateParticipantId()
      : `P-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  }

  function showScreen(screenId, options = {}) {
    if (!['welcomeScreen', 'consentScreen', 'declinedScreen'].includes(screenId) && !state.consentGiven) {
      screenId = 'consentScreen';
    }
    const { pushHistory = true } = options;
    if (screenId === 'consentScreen' && !state.consentGiven) resetConsentState();
    if (pushHistory && state.currentScreen !== screenId) {
      const previous = state.screenHistory[state.screenHistory.length - 1];
      if (previous !== state.currentScreen) state.screenHistory.push(state.currentScreen);
    }
    document.querySelectorAll('.screen').forEach((screen) => {
      screen.classList.toggle('active', screen.id === screenId);
    });
    state.currentScreen = screenId;
    if (screenId === 'consentScreen' && !state.consentGiven) {
      requestAnimationFrame(() => {
        if (state.currentScreen === screenId && !state.consentGiven) resetConsentState();
      });
    }
    updateProgressBar();
    if (screenId === 'postSurveyScreen') renderQuestionnaire();
  }

  function goBackToScreen() {
    const previous = state.screenHistory[state.screenHistory.length - 1];
    if (previous === 'consentScreen' && state.consentGiven) return;
    state.screenHistory.pop();
    if (!previous || (state.metrics?.finalized && previous !== 'completionScreen')) return;
    if (state.metrics) state.metrics.backNavigationCount += 1;
    window.ResearchEventLog.recordBackNavigation(state.currentScreen, previous);
    showScreen(previous, { pushHistory: false });
  }

  function updateProgressBar() {
    const visibleOrder = studyData.assignmentMode === 'demo-choice'
      ? screenOrder
      : screenOrder.filter((screenId) => screenId !== 'versionChoiceScreen');
    const index = visibleOrder.indexOf(state.currentScreen);
    const current = index < 0 ? 1 : index + 1;
    elements.progressFill.style.width = `${(current / visibleOrder.length) * 100}%`;
    elements.progressText.textContent = `${current} / ${visibleOrder.length}`;
  }

  function showToast(message, type = 'success') {
    elements.toast.textContent = message;
    elements.toast.className = `toast ${type}`;
    clearTimeout(showToast.timeoutId);
    showToast.timeoutId = setTimeout(() => { elements.toast.className = 'toast hidden'; }, 2400);
  }

  function populateRecipientOptions() {
    elements.recipientSelect.innerHTML = '<option value="">Select a recipient</option>';
    (studyData.recipientList || []).forEach((recipient) => {
      const option = document.createElement('option');
      option.value = recipient.id;
      option.textContent = recipient.name;
      elements.recipientSelect.appendChild(option);
    });
  }

  function setTransferDefaults() {
    elements.recipientSelect.value = '';
    ['recipientName', 'accountNumber', 'transferAmount', 'transferMemo'].forEach((id) => {
      elements[id].value = '';
    });
    state.touched.clear();
    clearAllFieldErrors();
    elements.conditionBadge.textContent = state.condition;
  }

  function renderVersionSpecificControls() {
    const isV2 = state.condition === 'V2';
    elements.recipientSelectGroup.classList.toggle('hidden', !isV2);
    elements.autofillPanel.classList.add('hidden');
    elements.suggestionBox.classList.add('hidden');
    elements.suggestedAmounts.classList.add('hidden');
    elements.taskMatchingAmount.classList.add('hidden');
    elements.taskMatchingWarning.classList.add('hidden');
    elements.taskMatchingAccount.classList.add('hidden');
    elements.conditionBadge.textContent = state.condition;
  }

  function buildConditionCard() {
    const isV2 = state.condition === 'V2';
    elements.conditionCard.innerHTML = `
      <div class="condition-banner">${state.condition}</div>
      <h3>${isV2 ? 'Smart Banking' : 'Standard Banking'}</h3>
      <p>${isV2
        ? 'Autofill, real-time input correction, optional task-matching assistance, suggested amounts, and transfer review are enabled.'
        : 'Enter all transfer details manually. Only required fields and valid formats are checked.'}</p>
      <p class="small-text">${escapeHtml(getAssignmentDescription())}</p>
    `;
  }

  function getAssignmentDescription() {
    if (studyData.assignmentMode === 'demo-choice') {
      return 'Participant-selected demo condition. Self-selection may bias results; use researcher-controlled assignment for formal research.';
    }
    if (studyData.assignmentMode === 'auto') {
      return 'Condition is deterministically assigned from the participant code and is not randomized.';
    }
    return studyData.assignmentDescription || 'This condition is set by the researcher before the session.';
  }

  function getSelectedRecipient() {
    return (studyData.recipientList || []).find((recipient) => recipient.id === elements.recipientSelect.value) || null;
  }

  function getTransferDraft() {
    const recipientName = elements.recipientName.value.trim();
    const selected = getSelectedRecipient();
    const inferred = (studyData.recipientList || []).find((item) => item.name.toLowerCase() === recipientName.toLowerCase());
    return {
      recipientId: state.condition === 'V2' ? elements.recipientSelect.value : (inferred ? inferred.id : ''),
      recipientName,
      accountNumber: elements.accountNumber.value.trim(),
      amount: elements.transferAmount.value.trim(),
      memo: elements.transferMemo.value.trim(),
      selectedRecipient: selected
    };
  }

  function getAmountPattern() {
    const places = Number.isInteger(studyData.amountDecimalPlaces) ? studyData.amountDecimalPlaces : 2;
    return places > 0 ? new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`) : /^\d+$/;
  }

  function normalizeAmount(value) {
    const amount = String(value || '').trim();
    if (!amount.includes(',')) return amount;
    return /^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(amount)
      ? amount.replace(/,/g, '')
      : amount;
  }

  function amountError(value) {
    const amount = normalizeAmount(value);
    if (!amount) return 'Please enter an amount.';
    if (!/^[\d.,]+$/.test(amount)) return 'Please enter numbers only, with a decimal point if needed.';
    if (!getAmountPattern().test(amount)) {
      const places = Number.isInteger(studyData.amountDecimalPlaces) ? studyData.amountDecimalPlaces : 2;
      return places ? `Use a valid amount with up to ${places} decimal places.` : 'Enter a whole-number amount.';
    }
    const numeric = Number(amount);
    if (!Number.isFinite(numeric)) return 'Please enter a valid amount.';
    if (numeric <= 0) return 'Amount must be greater than zero.';
    if (numeric > Number(studyData.maxAmount)) return `Amount exceeds the simulated limit of ${formatCurrency(studyData.maxAmount)}.`;
    return '';
  }

  function getFieldErrors(data) {
    const errors = {};
    if (state.condition === 'V2' && !data.recipientId) errors.recipientSelect = 'Please choose a recipient.';
    if (!data.recipientName) errors.recipientName = 'Recipient name is required.';
    if (!data.accountNumber) errors.accountNumber = 'Account number is required.';
    else if (!/^\d+$/.test(data.accountNumber)) errors.accountNumber = 'Please enter numbers only.';
    else if (data.accountNumber.length < 10) errors.accountNumber = 'Account number is incomplete. Enter 10 digits.';
    else if (data.accountNumber.length > 10) errors.accountNumber = 'Account number must contain exactly 10 digits.';
    const amountMessage = amountError(data.amount);
    if (amountMessage) errors.transferAmount = amountMessage;
    if (target.memo && !data.memo) errors.transferMemo = 'Transfer note is required.';
    else if (data.memo.length > 80) errors.transferMemo = 'Transfer note must be 80 characters or fewer.';
    return errors;
  }

  function validateTransferForm(revealAll = false) {
    const data = getTransferDraft();
    const errors = getFieldErrors(data);
    if (revealAll) fieldIds.forEach((id) => state.touched.add(id));
    fieldIds.forEach((id) => {
      const fieldName = errorIds[id];
      const message = state.touched.has(id) ? (errors[id] || '') : '';
      renderFieldError(id, fieldName, message);
    });
    if (state.metrics && revealAll) {
      const draft = getTransferDraft();
      const countedErrors = Object.entries(errors).map(([field, message]) => ({
        field,
        message,
        incomplete: field === 'recipientSelect' ? !draft.recipientId
          : field === 'recipientName' ? !draft.recipientName
            : field === 'accountNumber' ? !draft.accountNumber || /incomplete/i.test(message)
              : field === 'transferAmount' ? !draft.amount
                : field === 'transferMemo' ? !draft.memo
                  : false
      }));
      state.metrics.inputErrorCount += countedErrors.length;
      state.metrics.incompleteFieldCount += countedErrors.filter((error) => error.incomplete).length;
      countedErrors.forEach((error) => state.metrics.recordActualError(`invalid-${error.field}`));
    }
    Object.entries(errors).forEach(([field, message]) => {
      const inputId = field;
      const eventField = {
        recipientSelect: 'recipient',
        recipientName: 'recipient_name',
        accountNumber: 'account_number',
        transferAmount: 'amount',
        transferMemo: 'transfer_note'
      }[inputId];
      if (!state.touched.has(inputId) && !revealAll) return;
      window.ResearchEventLog.recordValidation(eventField, message ? classifyInputError(inputId, message) : '');
    });
    Object.keys(errorIds).forEach((field) => {
      if (!errors[field]) {
        const eventField = {
          recipientSelect: 'recipient',
          recipientName: 'recipient_name',
          accountNumber: 'account_number',
          transferAmount: 'amount',
          transferMemo: 'transfer_note'
        }[field];
        window.ResearchEventLog.recordValidation(eventField, '');
      }
    });
    if (Object.keys(errors).length) {
      const firstId = fieldIds.find((id) => errors[id]);
      if (firstId) elements[firstId].focus();
      window.ResearchEventLog.recordValidationFailed(Object.entries(errors)
        .map(([field, message]) => `${field}:${classifyInputError(field, message)}`));
      return { isValid: false, errors };
    }
    return { isValid: true, errors };
  }

  function classifyInputError(field, message) {
    const text = message.toLowerCase();
    if (field === 'accountNumber') {
      if (text.includes('numbers only')) return 'invalid_characters';
      if (text.includes('incomplete')) return 'incomplete';
      return 'invalid_length';
    }
    if (field === 'transferAmount') {
      if (text.includes('required') || text.includes('enter an amount')) return 'missing';
      if (text.includes('greater than zero')) return 'non_positive';
      if (text.includes('limit')) return 'over_limit';
      if (text.includes('numbers only')) return 'invalid_characters';
      return 'invalid_format';
    }
    if (text.includes('required') || text.includes('choose')) return 'missing';
    if (field === 'transferMemo' && text.includes('80')) return 'over_length';
    return 'missing';
  }

  function renderFieldError(inputId, errorId, message) {
    const input = elements[inputId];
    const output = elements[errorId];
    output.textContent = message;
    input.classList.toggle('touched-invalid', Boolean(message));
    input.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function clearAllFieldErrors() {
    fieldIds.forEach((id) => renderFieldError(id, errorIds[id], ''));
  }

  function refreshInputSupport() {
    if (state.currentScreen !== 'transferScreen') return;
    const errors = getFieldErrors(getTransferDraft());
    fieldIds.forEach((id) => {
      renderFieldError(id, errorIds[id], state.touched.has(id) ? (errors[id] || '') : '');
    });
    Object.entries(errorIds).forEach(([field]) => {
      if (!state.touched.has(field)) return;
      const eventField = {
        recipientSelect: 'recipient',
        recipientName: 'recipient_name',
        accountNumber: 'account_number',
        transferAmount: 'amount',
        transferMemo: 'transfer_note'
      }[field];
      window.ResearchEventLog.recordValidation(
        eventField,
        errors[field] ? classifyInputError(field, errors[field]) : ''
      );
    });
    updateTaskMatchingWarnings();
    updateCorrectionSuggestion();
    updateSuggestedAmounts();
  }

  function applyAutofill() {
    const recipient = getSelectedRecipient();
    if (!recipient || state.condition !== 'V2') return;
    elements.recipientName.value = recipient.name;
    elements.accountNumber.value = recipient.accountNumber;
    state.touched.add('recipientName');
    state.touched.add('accountNumber');
    if (state.metrics) {
      state.metrics.autofillUsageCount += 1;
      state.metrics.recordEdit();
    }
    window.ResearchEventLog.recordAutofillAccepted();
    refreshInputSupport();
  }

  function updateCorrectionSuggestion() {
    if (state.condition !== 'V2') {
      hideCorrectionSuggestion();
      return;
    }
    const data = getTransferDraft();
    const selected = data.selectedRecipient;
    let candidate = null;
    if (selected && data.recipientName && data.recipientName.toLowerCase() !== selected.name.toLowerCase()) {
      candidate = {
        field: 'recipientName',
        value: selected.name,
        errorType: 'recipient_name_mismatch',
        message: `Suggested recipient name based on your selected contact: ${selected.name}.`
      };
    } else if (!selected && data.recipientName) {
      const closeMatch = findClosestRecipient(data.recipientName);
      if (closeMatch) {
        candidate = {
          field: 'recipientName',
          value: closeMatch.name,
          errorType: 'recipient_name_typo',
          message: `This name is similar to a saved fictional contact: ${closeMatch.name}.`
        };
      }
    }
    if (!candidate && selected && data.accountNumber !== selected.accountNumber
      && (data.accountNumber.length > 0 || state.touched.has('accountNumber'))) {
      candidate = {
        field: 'accountNumber',
        value: selected.accountNumber,
        errorType: 'account_number_mismatch',
        message: `A saved 10-digit account is available for ${selected.name}. Accept to use it, or keep editing.`
      };
    }
    if (!candidate && /\s{2,}/.test(elements.transferMemo.value)) {
      candidate = {
        field: 'transferMemo',
        value: elements.transferMemo.value.trim().replace(/\s+/g, ' '),
        errorType: 'transfer_note_whitespace',
        message: 'Extra spaces detected. Accept to normalize spacing in the transfer note.'
      };
    }
    if (!candidate) {
      resolveCorrectionSuggestion(null);
      hideCorrectionSuggestion();
      return;
    }
    const key = `${candidate.field}:${candidate.value}`;
    if (key === state.dismissedSuggestionKey) {
      resolveCorrectionSuggestion(null);
      hideCorrectionSuggestion();
      return;
    }
    resolveCorrectionSuggestion(key, candidate);
    const isNewSuggestion = !state.suggestionData || state.suggestionData.key !== key;
    const originalValue = !isNewSuggestion && state.suggestionData
      ? state.suggestionData.originalValue
      : elements[candidate.field].value;
    state.suggestionData = { ...candidate, key, originalValue };
    elements.suggestionText.textContent = candidate.message;
    elements.suggestionBox.classList.remove('hidden');
    if (isNewSuggestion) {
      if (state.metrics) state.metrics.recordSuggestionShow();
      window.ResearchEventLog.suggestCorrection(key, candidate.field === 'recipientName'
        ? 'recipient_name' : candidate.field === 'accountNumber' ? 'account_number' : 'transfer_note', candidate.errorType);
    }
  }

  function resolveCorrectionSuggestion(nextKey, nextCandidate) {
    const previous = state.suggestionData;
    if (!previous || previous.key === nextKey) return;
    const currentValue = elements[previous.field].value;
    const outcome = currentValue !== previous.originalValue ? 'corrected_manually' : 'ignored';
    window.ResearchEventLog.finishCorrection(previous.key, outcome);
  }

  function findClosestRecipient(value) {
    const normalized = value.trim().toLowerCase();
    let best = null;
    let bestDistance = Infinity;
    (studyData.recipientList || []).forEach((recipient) => {
      const distance = levenshtein(normalized, recipient.name.toLowerCase());
      if (distance < bestDistance) {
        best = recipient;
        bestDistance = distance;
      }
    });
    return best && bestDistance > 0 && bestDistance <= Math.max(2, Math.floor(normalized.length * 0.25))
      ? best
      : null;
  }

  function levenshtein(left, right) {
    const row = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let i = 1; i <= left.length; i += 1) {
      let diagonal = row[0];
      row[0] = i;
      for (let j = 1; j <= right.length; j += 1) {
        const above = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
        diagonal = above;
      }
    }
    return row[right.length];
  }

  function acceptCorrection() {
    if (!state.suggestionData) return;
    const { field, value, key } = state.suggestionData;
    elements[field].value = value;
    state.dismissedSuggestionKey = '';
    if (state.metrics) {
      state.metrics.recordSuggestionAccepted();
      state.metrics.recordEdit();
    }
    window.ResearchEventLog.recordCorrectionAccepted(
      field === 'recipientName' ? 'recipient_name' : field === 'accountNumber' ? 'account_number' : 'transfer_note',
      key
    );
    hideCorrectionSuggestion();
    refreshInputSupport();
  }

  function rejectCorrection() {
    if (!state.suggestionData) return;
    state.dismissedSuggestionKey = state.suggestionData.key;
    if (state.metrics) state.metrics.recordSuggestionRejected();
    window.ResearchEventLog.recordCorrectionRejected(
      state.suggestionData.field === 'recipientName' ? 'recipient_name'
        : state.suggestionData.field === 'accountNumber' ? 'account_number' : 'transfer_note',
      state.suggestionData.key
    );
    hideCorrectionSuggestion();
  }

  function hideCorrectionSuggestion() {
    elements.suggestionBox.classList.add('hidden');
    state.suggestionData = null;
  }

  function updateSuggestedAmounts() {
    const raw = elements.transferAmount.value.trim();
    if (state.condition !== 'V2' || !getAmountPattern().test(raw)) {
      elements.suggestedAmounts.replaceChildren();
      elements.suggestedAmounts.classList.add('hidden');
      state.lastAmountSuggestionKey = '';
      return;
    }
    const base = Number(raw);
    const maxAmount = Number(studyData.maxAmount);
    if (!Number.isFinite(base) || base <= 0 || base > maxAmount) {
      elements.suggestedAmounts.replaceChildren();
      elements.suggestedAmounts.classList.add('hidden');
      state.lastAmountSuggestionKey = '';
      return;
    }
    const values = [];
    for (let multiplier = 1; multiplier <= maxAmount / base; multiplier *= 10) {
      const amount = Number((base * multiplier).toFixed(Number(studyData.amountDecimalPlaces) || 0));
      if (amount > maxAmount || values.includes(amount)) break;
      values.push(amount);
    }
    const key = values.join('|');
    if (key === state.lastAmountSuggestionKey
      && elements.suggestedAmounts.children.length === values.length) {
      elements.suggestedAmounts.classList.remove('hidden');
      return;
    }
    elements.suggestedAmounts.replaceChildren();
    values.forEach((value) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'amount-chip';
      button.textContent = formatCurrency(value);
      button.setAttribute('aria-label', `Use suggested amount ${formatCurrency(value)}`);
      button.addEventListener('click', () => {
        const inputLength = elements.transferAmount.value.trim().length;
        elements.transferAmount.value = String(value);
        state.touched.add('transferAmount');
        if (state.metrics) {
          state.metrics.suggestedAmountSelectedCount += 1;
          state.metrics.recordEdit();
        }
        window.ResearchEventLog.recordAmountSelected(inputLength, values.indexOf(value));
        refreshInputSupport();
      });
      elements.suggestedAmounts.appendChild(button);
    });
    elements.suggestedAmounts.classList.toggle('hidden', values.length === 0);
    if (key !== state.lastAmountSuggestionKey && values.length && state.metrics) {
      state.metrics.recordAmountSuggestionsShown(values.length);
    }
    if (key !== state.lastAmountSuggestionKey && values.length) {
    window.ResearchEventLog.recordAmountSuggestion(values.length, raw.length);
    }
    state.lastAmountSuggestionKey = key;
  }

  function updateTaskMatchingWarnings() {
    const data = getTransferDraft();
    const mismatch = {
      recipient: state.condition === 'V2'
        ? Boolean(data.recipientId && data.recipientId !== target.recipientId)
          || Boolean(data.recipientName
            && data.recipientName.toLowerCase() !== String(target.recipientName || '').toLowerCase())
        : Boolean(data.recipientName)
          && data.recipientName.toLowerCase() !== String(target.recipientName || '').toLowerCase(),
      account: Boolean(data.accountNumber) && data.accountNumber !== String(target.accountNumber || ''),
      amount: Boolean(data.amount) && amountError(data.amount) === ''
        && Number(normalizeAmount(data.amount)) !== Number(target.amount),
      memo: Boolean(data.memo) && data.memo.toLowerCase().replace(/\s+/g, ' ')
        !== String(target.memo || '').toLowerCase().replace(/\s+/g, ' ')
    };
    const enabled = isTaskMatchingEnabled();
    Object.entries(mismatch).forEach(([field, isMismatch]) => {
      const newlyWarned = state.metrics
        ? state.metrics.recordTaskMatchingWarning(field, enabled && isMismatch)
        : false;
      if (newlyWarned) window.ResearchEventLog.recordTaskMatchingWarning(field);
    });
    elements.taskMatchingAmount.textContent = mismatch.amount && enabled
      ? 'The amount may not match your task instructions. Please review it.'
      : '';
    elements.taskMatchingAmount.classList.toggle('hidden', !(mismatch.amount && enabled));
    elements.taskMatchingAccount.textContent = mismatch.account && enabled
      ? 'The account number may not match your task instructions. Please review it.'
      : '';
    elements.taskMatchingAccount.classList.toggle('hidden', !(mismatch.account && enabled));
    elements.taskMatchingWarning.textContent = enabled
      && (mismatch.recipient || mismatch.memo)
      ? 'Recipient or transfer-note details may not match your task instructions. Please review them.'
      : '';
    elements.taskMatchingWarning.classList.toggle('hidden', !(
      enabled && (mismatch.recipient || mismatch.memo)
    ));
  }

  function renderTaskInstructions() {
    elements.taskContains.innerHTML = taskSummaryMarkup();
    elements.conditionBadge.textContent = state.condition;
  }

  function taskSummaryMarkup() {
    return [
      ['Task ID', studyData.taskId || 'TASK-01'],
      ['Recipient', target.recipientName || '-'],
      ['Account number', target.accountNumber || '-'],
      ['Transfer amount', formatCurrency(target.amount || 0)],
      ['Transfer note', target.memo || '-']
    ].map(([label, value]) => (
      `<div class="summary-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    )).join('');
  }

  function openTaskModal() {
    window.ResearchEventLog.recordTaskInstructionsViewed();
    elements.taskModalContent.innerHTML = `
      <div class="task-modal-header">
        <h3>Task Instructions</h3>
        <button id="modalCloseButton" class="secondary-btn small-btn" type="button">Close</button>
      </div>
      <p class="small-text">Review the same task data used to evaluate your transfer. Your entries and task timer are unchanged.</p>
      <div class="summary-card task-summary">${taskSummaryMarkup()}</div>
      <div class="notice-box info-box">This is a fictional simulated transaction. Do not use real banking information.</div>
    `;
    elements.taskModalContent.querySelector('#modalCloseButton').addEventListener('click', closeTaskModal);
    elements.taskModal.classList.remove('hidden');
  }

  function closeTaskModal() {
    elements.taskModal.classList.add('hidden');
  }

  function reviewTransfer() {
    const validation = validateTransferForm(true);
    updateTaskMatchingWarnings();
    if (!validation.isValid) {
      showToast('Please fix the highlighted issues before continuing.', 'error');
      return;
    }
    state.reviewData = getTransferDraft();
    renderReviewSummary();
    showScreen('reviewScreen');
  }

  function renderReviewSummary() {
    const data = state.reviewData;
    elements.reviewSummary.innerHTML = [
      ['Recipient', data.recipientName],
      ['Account Number', data.accountNumber],
      ['Amount', formatCurrency(data.amount)],
      ['Transfer Note', data.memo]
    ].map(([label, value]) => (
      `<div class="summary-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || '-')}</strong></div>`
    )).join('');
    const warning = currentTaskMismatches(data).length > 0 && isTaskMatchingEnabled();
    elements.reviewTaskWarning.classList.toggle('hidden', !warning);
    elements.reviewTaskWarning.textContent = warning
      ? 'Some details may not match your task instructions. You can edit the transfer or confirm it as entered.'
      : '';
  }

  function currentTaskMismatches(data) {
    const fields = [];
    const nameMatches = data.recipientName.toLowerCase() === String(target.recipientName || '').toLowerCase();
    if (!nameMatches || data.recipientId !== target.recipientId) fields.push('recipient');
    if (data.accountNumber !== String(target.accountNumber || '')) fields.push('account');
    if (Number(normalizeAmount(data.amount)) !== Number(target.amount)) fields.push('amount');
    if (data.memo.toLowerCase().replace(/\s+/g, ' ') !== String(target.memo || '').toLowerCase().replace(/\s+/g, ' ')) fields.push('memo');
    return fields;
  }

  function finalizeTransfer() {
    if (!state.metrics || state.metrics.finalized) return;
    const data = state.reviewData;
    if (!data || !validateTransferForm(false).isValid) {
      showScreen('transferScreen');
      validateTransferForm(true);
      return;
    }
    const mismatches = currentTaskMismatches(data);
    const success = mismatches.length === 0;
    state.metrics.errorsRemainingAtConfirmation = mismatches.length;
    state.metrics.finalize(success ? 'success' : 'failure', true);
    window.ResearchEventLog.finishTask(state.metrics, success);
    renderCompletion(success, mismatches);
    elements.confirmTransferBtn.disabled = true;
    showScreen('completionScreen');
  }

  function renderCompletion(success, mismatches) {
    elements.completionStatus.className = `status-panel ${success ? 'success' : 'error'}`;
    elements.completionStatus.innerHTML = `
      <h3>${success ? 'Completed' : 'Incorrect'}</h3>
      <p>${success
        ? 'The simulated transfer matched the task instructions.'
        : `The transfer did not match the task instructions in: ${escapeHtml(mismatches.join(', '))}.`}</p>
      <p class="small-text">Task ID: ${escapeHtml(studyData.taskId || 'TASK-01')}</p>
    `;
    elements.completionNextBtn.disabled = false;
  }

  function renderQuestionnaire() {
    elements.postSurveyError.textContent = '';
  }

  function validateQuestionnaire() {
    let valid = true;
    elements.postSurveyForm.querySelectorAll('.required-group').forEach((group) => {
      const selected = group.querySelector('input:checked');
      if (!selected) {
        valid = false;
        group.style.border = '1px solid #c13b3b';
        group.style.borderRadius = '10px';
      } else {
        group.style.border = 'none';
      }
    });
    elements.postSurveyError.textContent = valid ? '' : 'Answer each required question before submitting. Q19 and Q20 are optional.';
    return valid;
  }

  function submitQuestionnaire(event) {
    event.preventDefault();
    if (state.submissionStarted) return;
    if (state.pendingSurveyResponse) {
      submitStudySession(state.pendingSurveyResponse);
      return;
    }
    if (!validateQuestionnaire()) return;
    const formData = new FormData(elements.postSurveyForm);
    const response = { ...state.preSurveyAnswers };
    for (let question = 9; question <= 18; question += 1) {
      const key = `q${String(question).padStart(2, '0')}`;
      response[key] = Number(formData.get(key));
    }
    response.q19 = String(formData.get('q19') || '') || null;
    response.q20 = String(formData.get('q20') || '') || null;
    state.pendingSurveyResponse = response;
    state.responseId = createUuid();
    elements.postSurveyForm.querySelectorAll('input, textarea').forEach((input) => { input.disabled = true; });
    state.metrics.setQuestionnaire(response);
    submitStudySession(response);
  }

  async function submitStudySession(response) {
    if (state.submissionInProgress || state.submissionStarted) return;
    state.submissionInProgress = true;
    const button = elements.submitStudyBtn;
    button.textContent = 'Submitting...';
    button.disabled = true;
    try {
      if (!window.ResearchEventLog.isConfigured()) {
        throw new Error('Centralized research storage is not configured. No questionnaire response was saved. Please contact the researcher; do not treat browser storage as research data.');
      }
      const eventsFlushed = await window.ResearchEventLog.flush();
      if (!eventsFlushed) throw new Error('Task events could not be confirmed by the research server. Your answers are retained on this page; retry submission.');
      const result = await window.ResearchEventLog.submitQuestionnaire(state.responseId, response);
      if (!result.centralized || !result.responseId) {
        throw new Error('The research server did not confirm storage of this questionnaire response.');
      }
      window.ResearchEventLog.recordQuestionnaire(response);
      state.submissionStarted = true;
      elements.thankYouStatus.textContent = `Survey submitted successfully. Response ID: ${result.responseId}`;
      showScreen('thankYouScreen');
    } catch (error) {
      console.error('Questionnaire submission failed:', error);
      elements.postSurveyError.textContent = `${error.message} Your submitted answers are retained and locked to this response ID so retrying cannot overwrite a saved response.`;
      button.textContent = 'Retry Submit Feedback';
      button.disabled = false;
    } finally {
      state.submissionInProgress = false;
    }
  }

  function createUuid() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }

  function recordEdit() {
    if (state.metrics && !state.metrics.finalized) state.metrics.recordEdit();
  }

  function formatCurrency(value) {
    const currency = studyData.currency || 'USD';
    const locale = studyData.currencyLocale || 'en-US';
    const numeric = Number(normalizeAmount(String(value)));
    if (!Number.isFinite(numeric)) return String(value || '');
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: Number(studyData.amountDecimalPlaces) || 0,
        maximumFractionDigits: Number(studyData.amountDecimalPlaces) || 0
      }).format(numeric);
    } catch (error) {
      console.error('Invalid currency configuration:', error);
      return `${currency} ${numeric.toFixed(Number(studyData.amountDecimalPlaces) || 0)}`;
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  document.addEventListener('DOMContentLoaded', init);
  window.addEventListener('pageshow', resetConsentState);
  window.MobileBankingStudy = {
    state,
    getTransferDraft,
    validateTransferForm,
    resolveAssignedCondition,
    formatCurrency,
    updateSuggestedAmounts
  };
})();
