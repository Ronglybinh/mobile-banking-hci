import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { questionnaireValidationIssues } from './questionnaire-validation.ts';

const migrationPath = fileURLToPath(new URL('../../migrations/20261111000000_questionnaire_schema_alignment.sql', import.meta.url));
const migrationSql = readFileSync(migrationPath, 'utf8');
const claims = {
  session_id: '123e4567-e89b-42d3-a456-426614174000',
  participant_id: 'P-ABC123',
  version: 'V1',
  task_id: 'TASK-01',
  age_group: '25_34'
};

function validPayload() {
  const answers = {
    q02: '25_34',
    age_18_confirmed: true,
    q03: 'android',
    q04: 3,
    q05: 4,
    q06: 2,
    q07: ['none'],
    q07_other: null,
    q08: 1,
    q19: null,
    q20: null
  };
  for (let question = 9; question <= 18; question += 1) {
    answers[`q${String(question).padStart(2, '0')}`] = 4;
  }
  return {
    session_id: claims.session_id,
    participant_id: claims.participant_id,
    version: claims.version,
    task_id: claims.task_id,
    response_id: '123e4567-e89b-42d3-b456-426614174001',
    consent_status: true,
    eligibility_status: 'eligible',
    answers
  };
}

test('accepts a complete 20-question response and valid Q08 frequency scale', () => {
  assert.deepEqual(questionnaireValidationIssues(validPayload(), claims), []);
});

test('reports the exact missing answer without returning answer values', () => {
  const payload = validPayload();
  delete payload.answers.q11;
  assert.deepEqual(questionnaireValidationIssues(payload, claims), ['answers.q11']);
});

test('keeps Q07 None exclusive and requires meaningful Other text', () => {
  const noneAndOther = validPayload();
  noneAndOther.answers.q07 = ['none', 'other'];
  assert.ok(questionnaireValidationIssues(noneAndOther, claims).includes('answers.q07'));

  const missingOther = validPayload();
  missingOther.answers.q07 = ['other'];
  missingOther.answers.q07_other = '   ';
  assert.ok(questionnaireValidationIssues(missingOther, claims).includes('answers.q07_other'));
});

test('rejects invalid Q08 values and unconfirmed age eligibility', () => {
  const invalidScale = validPayload();
  invalidScale.answers.q08 = 6;
  assert.ok(questionnaireValidationIssues(invalidScale, claims).includes('answers.q08'));

  const underage = validPayload();
  underage.answers.q02 = 'under_18';
  assert.ok(questionnaireValidationIssues(underage, claims).includes('answers.q02'));

  const unconfirmed = validPayload();
  unconfirmed.answers.age_18_confirmed = false;
  assert.ok(questionnaireValidationIssues(unconfirmed, claims).includes('answers.age_18_confirmed'));
});

test('requires valid Q17 satisfaction and Q12 confidence values', () => {
  const missingSatisfaction = validPayload();
  delete missingSatisfaction.answers.q17;
  assert.ok(questionnaireValidationIssues(missingSatisfaction, claims).includes('answers.q17'));

  const invalidConfidence = validPayload();
  invalidConfidence.answers.q12 = 0;
  assert.ok(questionnaireValidationIssues(invalidConfidence, claims).includes('answers.q12'));
});

test('rejects a response bound to a different age group or session', () => {
  const payload = validPayload();
  payload.session_id = '123e4567-e89b-42d3-a456-426614174002';
  assert.deepEqual(questionnaireValidationIssues(payload, claims), ['session_id']);

  const mismatchedAge = validPayload();
  mismatchedAge.answers.q02 = '18_24';
  assert.deepEqual(questionnaireValidationIssues(mismatchedAge, claims), ['answers.q02']);
});

test('does not disclose arbitrary unexpected answer keys', () => {
  const payload = validPayload();
  payload.answers['private free text'] = 'must not be echoed';
  assert.deepEqual(questionnaireValidationIssues(payload, claims), ['answers']);
});

test('database migration maps Q17/Q12 to legacy required columns and preserves survey fields', () => {
  assert.match(migrationSql, /satisfaction_response,\s*confidence_response/);
  assert.match(migrationSql, /true,\s*'eligible',\s*\(v_answers ->> 'q17'\)::smallint,\s*\(v_answers ->> 'q12'\)::smallint/);
  for (const key of ['q07_other', 'age_18_confirmed', 'q19', 'q20', 'q17', 'q12']) {
    assert.ok(migrationSql.includes(key), `migration should persist ${key}`);
  }
});

test('database migration treats identical retry as idempotent and never overwrites a saved response', () => {
  assert.match(migrationSql, /on conflict \(session_id\) do nothing/i);
  assert.match(migrationSql, /v_existing_response_id is distinct from v_response_id/i);
  assert.match(migrationSql, /v_existing_answers is distinct from v_answers/i);
  assert.doesNotMatch(migrationSql, /on conflict \(session_id\) do update/i);
});
