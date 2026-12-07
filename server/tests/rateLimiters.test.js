const test = require('node:test');
const assert = require('node:assert/strict');
const SecurityEvent = require('../models/SecurityEvent');
const Employee = require('../employee/models/Employee');
const { recordRateLimitStrike, _recentStrikeByAccount } = require('../middleware/rateLimiters');

test('concurrent 429s in the same 60s window record only one RATE_LIMIT strike and do not auto-block', async (t) => {
  _recentStrikeByAccount.clear();

  const createdEvents = [];
  let blockUpdates = 0;

  const origExists = SecurityEvent.exists;
  const origCreate = SecurityEvent.create;
  const origCount = SecurityEvent.countDocuments;
  const origFindOneAndUpdate = Employee.findOneAndUpdate;

  t.after(() => {
    SecurityEvent.exists = origExists;
    SecurityEvent.create = origCreate;
    SecurityEvent.countDocuments = origCount;
    Employee.findOneAndUpdate = origFindOneAndUpdate;
    _recentStrikeByAccount.clear();
  });

  SecurityEvent.exists = async () => null;
  SecurityEvent.create = async (doc) => {
    createdEvents.push(doc);
    return doc;
  };
  SecurityEvent.countDocuments = async () => createdEvents.filter((e) => e.type === 'RATE_LIMIT').length;
  Employee.findOneAndUpdate = async () => {
    blockUpdates += 1;
    return null;
  };

  const account = { user: { _id: '6ab79e38229ebd753edcaa76' }, role: 'candidate' };
  const req = { ip: '127.0.0.1', originalUrl: '/api/employee/profile' };

  // Simulate 3 concurrent 429 responses in the same burst
  await Promise.all([
    recordRateLimitStrike(account, req),
    recordRateLimitStrike(account, req),
    recordRateLimitStrike(account, req)
  ]);

  assert.equal(createdEvents.length, 1);
  assert.equal(createdEvents[0].type, 'RATE_LIMIT');
  assert.equal(blockUpdates, 0);
});

test('auto-block triggers when 5 distinct rate-limit strikes occur within 10 minutes', async (t) => {
  _recentStrikeByAccount.clear();

  const createdEvents = [];
  let blockUpdates = 0;

  const origExists = SecurityEvent.exists;
  const origCreate = SecurityEvent.create;
  const origCount = SecurityEvent.countDocuments;
  const origFindOneAndUpdate = Employee.findOneAndUpdate;

  t.after(() => {
    SecurityEvent.exists = origExists;
    SecurityEvent.create = origCreate;
    SecurityEvent.countDocuments = origCount;
    Employee.findOneAndUpdate = origFindOneAndUpdate;
    _recentStrikeByAccount.clear();
  });

  SecurityEvent.exists = async () => null;
  SecurityEvent.create = async (doc) => {
    createdEvents.push(doc);
    return doc;
  };
  SecurityEvent.countDocuments = async () => 5;
  Employee.findOneAndUpdate = async () => {
    blockUpdates += 1;
    return { _id: '6ab79e38229ebd753edcaa76', account: { status: 'blocked' } };
  };

  const account = { user: { _id: '6ab79e38229ebd753edcaa76' }, role: 'candidate' };
  const req = { ip: '127.0.0.1', originalUrl: '/api/employee/profile' };

  await recordRateLimitStrike(account, req);

  assert.equal(blockUpdates, 1);
  assert.deepEqual(
    createdEvents.map((e) => e.type),
    ['RATE_LIMIT', 'AUTO_BLOCK']
  );
});
