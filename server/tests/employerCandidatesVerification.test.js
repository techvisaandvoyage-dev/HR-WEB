const assert = require('node:assert/strict');
const test = require('node:test');
const Employee = require('../employee/models/Employee');
const Application = require('../models/Application');
const { getAllEmployees } = require('../employer/controllers/employeeController');

const createResponse = () => {
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
  return response;
};

for (const status of ['unverified', 'pending', 'rejected', undefined]) {
  test(`getAllEmployees blocks ${status || 'missing'} employer/consultant with 403`, async () => {
    const req = {
      employer: {
        _id: 'emp-1',
        verification: status ? { status } : undefined
      }
    };
    const res = createResponse();

    await getAllEmployees(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, 'EMPLOYER_NOT_VERIFIED');
  });
}

test('getAllEmployees allows verified employer/consultant to fetch sanitized candidates', async () => {
  const originalAppFind = Application.find;
  const originalEmpFind = Employee.find;

  Application.find = () => ({
    select: () => ({
      lean: async () => []
    })
  });
  Employee.find = () => ({
    select: () => ({
      sort: () => ({
        lean: async () => [
          {
            _id: 'cand-1',
            name: 'Test Candidate',
            email: 'cand@example.invalid',
            isProfilePrivate: false,
            isPrivate: false
          }
        ]
      })
    })
  });

  try {
    const req = {
      employer: {
        _id: 'emp-verified',
        isConsultant: true,
        verification: { status: 'verified' }
      }
    };
    const res = createResponse();

    await getAllEmployees(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.data[0].name, 'Test Candidate');
  } finally {
    Application.find = originalAppFind;
    Employee.find = originalEmpFind;
  }
});
