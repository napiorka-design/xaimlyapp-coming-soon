"use strict";

const { createHash } = require("node:crypto");
const { FieldValue, Firestore } = require("@google-cloud/firestore");

const firestore = new Firestore();
const allowedOrigins = new Set(["https://xaimly.app", "https://www.xaimly.app"]);
const successRedirect = "https://xaimly.app/coming-soon/?waitlist=joined#waitlist";
const errorRedirect = "https://xaimly.app/coming-soon/?waitlist=error#waitlist";

function setResponseHeaders(response, origin) {
  response.set("Cache-Control", "no-store");
  response.set("Vary", "Origin");

  if (allowedOrigins.has(origin)) {
    response.set("Access-Control-Allow-Origin", origin);
  }
}

function sendResult(request, response, status, payload) {
  const acceptsHtml = request.get("accept")?.includes("text/html");

  if (acceptsHtml) {
    response.redirect(303, status < 400 ? successRedirect : errorRedirect);
    return;
  }

  response.status(status).json(payload);
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email);
}

function createWaitlistHandler(firestoreClient) {
  const waitlist = firestoreClient.collection("comingSoonWaitlist");

  return async (request, response) => {
    const origin = request.get("origin") || "";
    setResponseHeaders(response, origin);

    if (request.method === "OPTIONS") {
      if (!allowedOrigins.has(origin)) {
        response.status(403).end();
        return;
      }

      response.set("Access-Control-Allow-Headers", "Content-Type");
      response.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      response.set("Access-Control-Max-Age", "3600");
      response.status(204).end();
      return;
    }

    if (request.method !== "POST") {
      response.set("Allow", "POST, OPTIONS");
      sendResult(request, response, 405, { success: false, error: "method_not_allowed" });
      return;
    }

    if (!allowedOrigins.has(origin)) {
      sendResult(request, response, 403, { success: false, error: "origin_not_allowed" });
      return;
    }

    const body = request.body || {};

    // Bots commonly fill hidden fields. Return a normal response without saving.
    if (String(body.companyWebsite || "").trim()) {
      sendResult(request, response, 200, { success: true });
      return;
    }

    const email = String(body.email || "").trim().toLowerCase();
    const hasConsent = body.consent === true || body.consent === "true";

    if (!isValidEmail(email)) {
      sendResult(request, response, 400, { success: false, error: "invalid_email" });
      return;
    }

    if (!hasConsent) {
      sendResult(request, response, 400, { success: false, error: "consent_required" });
      return;
    }

    const emailHash = createHash("sha256").update(email).digest("hex");
    const document = waitlist.doc(emailHash);

    try {
      const result = await firestoreClient.runTransaction(async (transaction) => {
        const existing = await transaction.get(document);

        if (existing.exists && existing.get("status") === "active") {
          return { alreadySubscribed: true };
        }

        if (existing.exists) {
          transaction.update(document, {
            consent: true,
            consentTextVersion: "2026-12-20-v2",
            status: "active",
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          transaction.create(document, {
            email,
            consent: true,
            consentTextVersion: "2026-12-20-v2",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            source: "xaimly-coming-soon",
            status: "active",
          });
        }

        return { alreadySubscribed: false };
      });

      console.log("Waitlist signup processed", {
        alreadySubscribed: result.alreadySubscribed,
      });

      sendResult(request, response, 200, {
        success: true,
        alreadySubscribed: result.alreadySubscribed,
      });
    } catch (error) {
      console.error("Waitlist signup failed", { message: error.message });
      sendResult(request, response, 500, { success: false, error: "internal_error" });
    }
  };
}

exports.createWaitlistHandler = createWaitlistHandler;
exports.joinComingSoonWaitlist = createWaitlistHandler(firestore);
