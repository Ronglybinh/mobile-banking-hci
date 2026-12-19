(function () {
  function getTimestamp() {
    return new Date().toISOString();
  }

  function getNowMs() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  }

  class StudyMetrics {
    constructor(participantId, version, taskId, options = {}) {
      this.participantId = participantId;
      this.version = version;
      this.taskId = taskId;
      this.taskMatchingAssistanceEnabled = Boolean(options.taskMatchingAssistanceEnabled);
      this.currency = options.currency || 'USD';
      this.sessionId = options.sessionId || '';
      this.startedAt = null;
      this.startedMs = null;
      this.finishedAt = null;
      this.durationSeconds = 0;
      this.durationMs = 0;
      this.editCount = 0;
      this.actualDataErrors = 0;
      this.userFixedErrors = 0;
      this.errorsRemainingAtConfirmation = 0;
      this.systemDetectedErrors = 0;
      this.correctionSuggestionCount = 0;
      this.correctionAcceptedCount = 0;
      this.correctionRejectedCount = 0;
      this.suggestedAmountsShownCount = 0;
      this.suggestedAmountSelectedCount = 0;
      this.autofillUsageCount = 0;
      this.taskMatchingWarningCount = 0;
      this.backNavigationCount = 0;
      this.incompleteFieldCount = 0;
      this.inputErrorCount = 0;
      this.errorTypes = [];
      this.questionnaire = {};
      this.completed = false;
      this.status = 'incomplete';
      this.taskResult = 'pending';
      this.taskSuccess = false;
      this.finalized = false;
      this.activeTaskWarnings = new Set();
    }

    startTask(timestamp = getTimestamp(), nowMs = getNowMs()) {
      if (this.startedMs !== null) return false;
      this.startedAt = timestamp;
      this.startedMs = nowMs;
      return true;
    }

    recordEdit() {
      this.editCount += 1;
    }

    recordActualError(type) {
      this.actualDataErrors += 1;
      this.errorTypes.push(type);
    }

    recordUserFixedError(type) {
      this.userFixedErrors += 1;
      if (!this.errorTypes.includes(type)) {
        this.errorTypes.push(type);
      }
    }

    recordSuggestionShow() {
      this.correctionSuggestionCount += 1;
      this.systemDetectedErrors += 1;
    }

    recordSuggestionAccepted() {
      this.correctionAcceptedCount += 1;
    }

    recordSuggestionRejected() {
      this.correctionRejectedCount += 1;
    }

    recordAmountSuggestionsShown(count) {
      this.suggestedAmountsShownCount += count;
    }

    recordTaskMatchingWarning(field, isActive) {
      if (isActive && !this.activeTaskWarnings.has(field)) {
        this.activeTaskWarnings.add(field);
        this.taskMatchingWarningCount += 1;
        return true;
      } else if (!isActive) {
        this.activeTaskWarnings.delete(field);
      }
      return false;
    }

    recordValidationErrors(errors) {
      Object.entries(errors).forEach(([field, message]) => {
        if (!message) return;
        this.inputErrorCount += 1;
        if (/incomplete|required|choose|provide|enter/i.test(message)) {
          this.incompleteFieldCount += 1;
        }
        this.recordActualError(`invalid-${field}`);
      });
    }

    setQuestionnaire(payload) {
      this.questionnaire = { ...payload };
    }

    finalize(result, isCompleted = true) {
      if (this.finalized) return;
      this.finalized = true;
      this.finishedAt = getTimestamp();
      this.durationMs = this.startedMs === null ? 0 : Math.max(0, Math.round(getNowMs() - this.startedMs));
      this.durationSeconds = Number((this.durationMs / 1000).toFixed(3));
      this.completed = isCompleted;
      this.status = isCompleted ? 'completed' : 'abandoned';
      this.taskResult = result;
      this.taskSuccess = result === 'success';
    }

    toPayload() {
      return {
        participant_id: this.participantId,
        selected_version: this.version,
        task_id: this.taskId,
        session_id: this.sessionId,
        task_duration: this.durationSeconds,
        task_duration_ms: this.durationMs,
        task_success: this.taskSuccess,
        satisfaction_response: this.questionnaire.q17 || null,
        confidence_response: this.questionnaire.q12 || null,
        input_error_count: this.inputErrorCount,
        incomplete_field_count: this.incompleteFieldCount,
        correction_suggestion_count: this.correctionSuggestionCount,
        correction_accepted_count: this.correctionAcceptedCount,
        correction_rejected_count: this.correctionRejectedCount,
        suggested_amounts_shown_count: this.suggestedAmountsShownCount,
        suggested_amount_selected_count: this.suggestedAmountSelectedCount,
        autofill_usage_count: this.autofillUsageCount,
        task_matching_warning_count: this.taskMatchingWarningCount,
        task_matching_assistance_enabled: this.taskMatchingAssistanceEnabled,
        back_navigation_count: this.backNavigationCount,
        questionnaire_answers: this.questionnaire,
        currency: this.currency,
        participantId: this.participantId,
        version: this.version,
        taskId: this.taskId,
        sessionId: this.sessionId,
        startedAt: this.startedAt,
        finishedAt: this.finishedAt,
        durationSeconds: this.durationSeconds,
        editCount: this.editCount,
        actualDataErrors: this.actualDataErrors,
        userFixedErrors: this.userFixedErrors,
        errorsRemainingAtConfirmation: this.errorsRemainingAtConfirmation,
        systemDetectedErrors: this.systemDetectedErrors,
        suggestionShown: this.correctionSuggestionCount,
        suggestionAccepted: this.correctionAcceptedCount,
        suggestionRejected: this.correctionRejectedCount,
        errorTypes: this.errorTypes,
        taskResult: this.taskResult,
        status: this.status,
        questionnaire: this.questionnaire
      };
    }
  }

  async function submitStudyResults(payload, remoteResult = {}) {
    if (!remoteResult.centralized) {
      return {
        submitted: false,
        mode: 'not-saved',
        message: 'Centralized storage did not confirm the response. No local copy was treated as a research result.',
        ...(remoteResult.error ? { error: remoteResult.error } : {})
      };
    }
    return { submitted: true, mode: 'centralized', payload };
  }

  window.StudyMetrics = StudyMetrics;
  window.submitStudyResults = submitStudyResults;
})();
