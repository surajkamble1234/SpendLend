import test from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../middlewares/errorHandler.js';

function runErrorHandler(err) {
  const result = { statusCode: null, body: null };
  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    errorHandler(err, {}, res, () => {});
  } finally {
    console.error = originalError;
  }
  return result;
}

test('maps email duplicate key to email-specific 409', () => {
  const result = runErrorHandler({
    code: 'ER_DUP_ENTRY',
    sqlMessage: "Duplicate entry 'a@b.com' for key 'users.email'",
  });
  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.body, { message: 'Email is already registered' });
});

test('maps non-email duplicate key to generic 409', () => {
  const result = runErrorHandler({
    code: 'ER_DUP_ENTRY',
    sqlMessage: "Duplicate entry '1-2' for key 'expense_splits.uniq_expense_split_user'",
  });
  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.body, { message: 'Duplicate record conflict' });
});

test('maps unknown duplicate key to generic 409 (no email leak)', () => {
  const result = runErrorHandler({ code: 'ER_DUP_ENTRY', message: 'Duplicate entry' });
  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.body, { message: 'Duplicate record conflict' });
});

test('preserves explicit status and message for non-500 errors', () => {
  const result = runErrorHandler({ statusCode: 403, message: 'Forbidden' });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.body, { message: 'Forbidden' });
});

test('hides internal 500 error details', () => {
  const result = runErrorHandler(new Error('db password leaked'));
  assert.equal(result.statusCode, 500);
  assert.deepEqual(result.body, { message: 'Internal server error' });
});

test('maps rejected CORS origins to 403 without internals', () => {
  const result = runErrorHandler(new Error('CORS origin not allowed'));
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.body, { message: 'Origin not allowed' });
});

test('maps oversized JSON bodies to 413', () => {
  const result = runErrorHandler({ type: 'entity.too.large', status: 413, message: 'secret body content' });
  assert.equal(result.statusCode, 413);
  assert.deepEqual(result.body, { message: 'Request body is too large' });
});

test('maps malformed JSON bodies to 400', () => {
  const error = new SyntaxError('Unexpected token in JSON');
  error.status = 400;
  error.body = '{bad';
  const result = runErrorHandler(error);
  assert.equal(result.statusCode, 400);
  assert.deepEqual(result.body, { message: 'Invalid JSON body' });
});

test('prefers statusCode over status and accepts 4xx status fields', () => {
  const result = runErrorHandler({ status: 413, statusCode: 415, message: 'Unsupported media type' });
  assert.equal(result.statusCode, 415);
  assert.deepEqual(result.body, { message: 'Unsupported media type' });
});

test('hides SQL details and stack traces from 500 responses', () => {
  const error = new Error('SELECT * FROM payments WHERE group_id = ? failed');
  error.sqlMessage = 'SELECT * FROM payments group_id=9';
  error.stack = 'Error: SELECT * FROM payments\n at paymentModel.js:200:11';

  const result = runErrorHandler(error);
  const bodyText = JSON.stringify(result.body);

  assert.equal(result.statusCode, 500);
  assert.deepEqual(result.body, { message: 'Internal server error' });
  assert.ok(!bodyText.includes('SELECT'));
  assert.ok(!bodyText.includes('payments'));
  assert.ok(!bodyText.includes('stack'));
  assert.ok(!bodyText.includes('paymentModel.js'));
});
