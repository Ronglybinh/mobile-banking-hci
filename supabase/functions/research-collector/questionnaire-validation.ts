const ageGroups = new Set(['18_24', '25_34', '35_44', '45_or_above', 'prefer_not_to_say']);
const smartphoneTypes = new Set(['android', 'iphone', 'other']);
const problemTypes = new Set([
  'wrong_recipient', 'incorrect_account_number', 'incorrect_amount',
  'missing_information', 'confusing_error_messages', 'none', 'other'
]);
const requiredAnswerKeys = [
  ...Array.from({ length: 19 }, (_, index) => `q${String(index + 2).padStart(2, '0')}`),
  'age_18_confirmed',
  'q07_other'
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validParticipantId(value: unknown): value is string {
  return typeof value === 'string' && /^P-[A-Z0-9]{6,20}$/.test(value);
}

function validInteger(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

export function questionnaireValidationIssues(
  body: Record<string, unknown>,
  claims: Record<string, unknown>
): string[] {
  const issues = new Set<string>();
  const contextFields = ['session_id', 'participant_id', 'version', 'task_id'];

  if (!validUuid(body.session_id) || body.session_id !== claims.session_id) issues.add('session_id');
  if (!validParticipantId(body.participant_id) || body.participant_id !== claims.participant_id) {
    issues.add('participant_id');
  }
  if ((body.version !== 'V1' && body.version !== 'V2') || body.version !== claims.version) {
    issues.add('version');
  }
  if (typeof body.task_id !== 'string' || body.task_id.length < 1 || body.task_id.length > 64
    || body.task_id !== claims.task_id) {
    issues.add('task_id');
  }
  if (contextFields.some((field) => issues.has(field))) {
    return [...issues];
  }

  if (!validUuid(body.response_id)) issues.add('response_id');
  if (body.consent_status !== true) issues.add('consent_status');
  if (body.eligibility_status !== 'eligible') issues.add('eligibility_status');

  if (!isRecord(body.answers)) {
    issues.add('answers');
    return [...issues];
  }

  const answers = body.answers;
  for (const key of requiredAnswerKeys) {
    if (!Object.prototype.hasOwnProperty.call(answers, key)) issues.add(`answers.${key}`);
  }
  if (Object.keys(answers).some((key) => !requiredAnswerKeys.includes(key))) issues.add('answers');

  if (!ageGroups.has(String(answers.q02)) || answers.q02 !== claims.age_group) {
    issues.add('answers.q02');
  }
  if (answers.age_18_confirmed !== true) issues.add('answers.age_18_confirmed');
  if (!smartphoneTypes.has(String(answers.q03))) issues.add('answers.q03');

  for (const key of ['q04', 'q05', 'q06', 'q08']) {
    if (!validInteger(answers[key], 1, 5)) issues.add(`answers.${key}`);
  }
  for (let question = 9; question <= 18; question += 1) {
    const key = `q${String(question).padStart(2, '0')}`;
    if (!validInteger(answers[key], 1, 5)) issues.add(`answers.${key}`);
  }

  const selectedProblems = answers.q07;
  if (!Array.isArray(selectedProblems) || selectedProblems.length < 1
    || selectedProblems.some((choice) => typeof choice !== 'string' || !problemTypes.has(choice))
    || new Set(selectedProblems).size !== selectedProblems.length
    || (selectedProblems.includes('none') && selectedProblems.length !== 1)) {
    issues.add('answers.q07');
  }

  if (Array.isArray(selectedProblems) && selectedProblems.includes('other')) {
    if (typeof answers.q07_other !== 'string' || !answers.q07_other.trim()
      || answers.q07_other.length > 500) {
      issues.add('answers.q07_other');
    }
  } else if (answers.q07_other !== null) {
    issues.add('answers.q07_other');
  }

  for (const key of ['q19', 'q20']) {
    const answer = answers[key];
    if (answer !== null && (typeof answer !== 'string' || answer.length > 2000)) {
      issues.add(`answers.${key}`);
    }
  }

  if (new TextEncoder().encode(JSON.stringify(answers)).length > 24_000) issues.add('answers');
  return [...issues];
}
