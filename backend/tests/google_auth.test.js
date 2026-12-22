const test = require('node:test');
const assert = require('node:assert/strict');
const {
  verifyGoogleIdToken,
  getGoogleConfig,
  googleLogin,
} = require('../src/controllers/authController');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('verifyGoogleIdToken validates issuer, aud, email_verified, and returns payload', async () => {
  const clientId = '123456.apps.googleusercontent.com';
  const validFetch = async () => ({
    ok: true,
    json: async () => ({
      iss: 'https://accounts.google.com',
      aud: clientId,
      email: 'hetal@gmail.com',
      email_verified: 'true',
      picture: 'https://lh3.googleusercontent.com/a/test-photo',
    }),
  });

  const payload = await verifyGoogleIdToken('valid-token', clientId, validFetch);
  assert.equal(payload.email, 'hetal@gmail.com');
  assert.equal(payload.picture, 'https://lh3.googleusercontent.com/a/test-photo');

  const wrongAudFetch = async () => ({
    ok: true,
    json: async () => ({
      iss: 'https://accounts.google.com',
      aud: 'other-client-id',
      email: 'hetal@gmail.com',
      email_verified: 'true',
    }),
  });
  assert.equal(await verifyGoogleIdToken('bad-aud', clientId, wrongAudFetch), null);

  const unverifiedFetch = async () => ({
    ok: true,
    json: async () => ({
      iss: 'https://accounts.google.com',
      aud: clientId,
      email: 'hetal@gmail.com',
      email_verified: 'false',
    }),
  });
  assert.equal(await verifyGoogleIdToken('unverified', clientId, unverifiedFetch), null);
});

test('getGoogleConfig and googleLogin handle unconfigured client ID safely', async () => {
  const prevGoogle = process.env.GOOGLE_CLIENT_ID;
  const prevVite = process.env.VITE_GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.VITE_GOOGLE_CLIENT_ID;

  try {
    const cfgRes = createMockRes();
    await getGoogleConfig({}, cfgRes);
    assert.deepEqual(cfgRes.body, { enabled: false, clientId: null });

    const loginRes = createMockRes();
    await googleLogin({ body: { credential: 'abc' } }, loginRes, (e) => {
      throw e;
    });
    assert.equal(loginRes.statusCode, 503);
    assert.match(loginRes.body.message, /not configured/i);
  } finally {
    if (prevGoogle !== undefined) process.env.GOOGLE_CLIENT_ID = prevGoogle;
    if (prevVite !== undefined) process.env.VITE_GOOGLE_CLIENT_ID = prevVite;
  }
});
