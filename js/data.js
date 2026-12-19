(function () {
  const studyData = {
    appName: 'Mobile Banking HCI Research',
    researchTitle: 'How do autofill and intelligent input-correction features affect data-entry errors in simulated mobile banking transactions?',
    ethics: {
      expectedDuration: '10 phút',
      retentionPeriod: '6 tháng sau nghiên cứu',
      dataStorageLocation: 'Supabase PostgreSQL – mobile-banking-hci-research',
      withdrawalContact: 'kobt4312@gmail.com'
    },
    demoLabel: 'DEMO / SIMULATION',
    taskId: 'TASK-01',
    assignmentMode: 'demo-choice',
    researcherVersion: 'V1',
    assignmentDescription: 'This condition is set by the researcher before the session.',
    taskMatchingAssistanceEnabled: false,
    currency: 'USD',
    currencyLocale: 'en-US',
    maxAmount: 10000000,
    amountDecimalPlaces: 2,
    recipientList: [
      { id: 'rcp-001', name: 'Alicia Gomez', accountNumber: '1502087745' },
      { id: 'rcp-002', name: 'Marcus Lee', accountNumber: '4826024451' },
      { id: 'rcp-003', name: 'Priya Nair', accountNumber: '3147890152' },
      { id: 'rcp-004', name: 'Daniel Hart', accountNumber: '2015486397' }
    ],
    targetTransfer: {
      recipientId: 'rcp-002',
      recipientName: 'Marcus Lee',
      accountNumber: '4826024451',
      amount: '245.50',
      memo: 'Shared rent'
    },
    balance: '18450.00',
    instructions: [
      'Read the task details before starting the simulated transfer.',
      'Enter the requested details manually or use available V2 assistance.',
      'Review the simulated transaction before confirmation.',
      'Do not use any real account, card, or personal financial data.'
    ]
  };

  Object.assign(studyData, window.STUDY_CONFIG || {});

  function generateParticipantId() {
    const prefix = 'P';
    const randomPart = Array.from({ length: 6 }, () => {
      const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      return charset[Math.floor(Math.random() * charset.length)];
    }).join('');
    return `${prefix}-${randomPart}`;
  }

  function resolveAssignedCondition(participantId) {
    if (studyData.assignmentMode === 'researcher') {
      return studyData.researcherVersion === 'V2' ? 'V2' : 'V1';
    }

    const cleanId = (participantId || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    let numericHash = 0;

    for (let index = 0; index < cleanId.length; index += 1) {
      numericHash += cleanId.charCodeAt(index) * (index + 1);
    }

    return numericHash % 2 === 0 ? 'V1' : 'V2';
  }

  window.STUDY_DATA = studyData;
  window.generateParticipantId = generateParticipantId;
  window.resolveAssignedCondition = resolveAssignedCondition;
})();
