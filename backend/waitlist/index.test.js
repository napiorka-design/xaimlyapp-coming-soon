"use strict";

const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { createWaitlistHandler } = require("./index");

function createFirestore(existingData = null) {
  let storedData = existingData;

  return {
    collection(name) {
      assert.equal(name, "comingSoonWaitlist");
      return {
        doc(id) {
          return { id };
        },
      };
    },
    async runTransaction(callback) {
      return callback({
        async get() {
          return {
            exists: storedData !== null,
            get(field) {
              return storedData?.[field];
            },
          };
        },
        create(document, data) {
          assert.match(document.id, /^[a-f0-9]{64}$/);
          storedData = data;
        },
        update(_document, data) {
          storedData = { ...storedData, ...data };
        },
      });
    },
    get data() {
      return storedData;
    },
  };
}

function createRequest(overrides = {}) {
  const headers = {
    accept: "application/json",
    origin: "https://xaimly.app",
    ...overrides.headers,
  };

  return {
    method: "POST",
    body: {},
    ...overrides,
    get(name) {
      return headers[name.toLowerCase()];
    },
  };
}

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    payload: undefined,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(value) {
      this.statusCode = value;
      return this;
    },
    json(value) {
      this.payload = value;
      return this;
    },
    end() {
      return this;
    },
    redirect(status, location) {
      this.statusCode = status;
      this.headers.Location = location;
      return this;
    },
  };
}

let database;
let handler;

beforeEach(() => {
  database = createFirestore();
  handler = createWaitlistHandler(database);
});

test("rejects requests from other origins", async () => {
  const request = createRequest({ headers: { origin: "https://example.com" } });
  const response = createResponse();

  await handler(request, response);

  assert.equal(response.statusCode, 403);
  assert.equal(response.payload.error, "origin_not_allowed");
});

test("requires a valid email and consent", async () => {
  const invalidEmailResponse = createResponse();
  await handler(
    createRequest({ body: { email: "not-an-email", consent: true } }),
    invalidEmailResponse,
  );
  assert.equal(invalidEmailResponse.statusCode, 400);
  assert.equal(invalidEmailResponse.payload.error, "invalid_email");

  const consentResponse = createResponse();
  await handler(createRequest({ body: { email: "person@example.com" } }), consentResponse);
  assert.equal(consentResponse.statusCode, 400);
  assert.equal(consentResponse.payload.error, "consent_required");
});

test("silently accepts honeypot submissions without storing them", async () => {
  const response = createResponse();

  await handler(
    createRequest({ body: { companyWebsite: "spam.example", email: "bot@example.com", consent: true } }),
    response,
  );

  assert.deepEqual(response.payload, { success: true });
  assert.equal(database.data, null);
});

test("normalizes and stores a new signup", async () => {
  const response = createResponse();

  await handler(
    createRequest({ body: { email: "  Person@Example.COM ", consent: true } }),
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.payload, { success: true, alreadySubscribed: false });
  assert.equal(database.data.email, "person@example.com");
  assert.equal(database.data.consentTextVersion, "2026-12-20-v2");
  assert.equal(database.data.status, "active");
  assert.equal(database.data.source, "xaimly-coming-soon");
});

test("does not create a second active signup", async () => {
  database = createFirestore({ email: "person@example.com", status: "active" });
  handler = createWaitlistHandler(database);
  const response = createResponse();

  await handler(
    createRequest({ body: { email: "person@example.com", consent: "true" } }),
    response,
  );

  assert.deepEqual(response.payload, { success: true, alreadySubscribed: true });
});
