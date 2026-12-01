import assert from "node:assert/strict";
import test from "node:test";
import { createSignedCaptchaChallenge, verifySignedChallengePayload } from "./captcha.ts";

test("createSignedCaptchaChallenge verifies correct answers and rejects wrong/tampered inputs", () => {
  const { prompt, challengeToken } = createSignedCaptchaChallenge();
  assert.match(prompt, /^What is (\d+) ([+−]) (\d+)\?$/);

  const match = prompt.match(/^What is (\d+) ([+−]) (\d+)\?$/);
  assert.ok(match);
  const a = Number(match[1]);
  const op = match[2];
  const b = Number(match[3]);
  const expected = op === "+" ? a + b : a - b;

  const verified = verifySignedChallengePayload(challengeToken, String(expected));
  assert.ok(verified);
  assert.equal(verified.ans, expected);

  assert.equal(verifySignedChallengePayload(challengeToken, String(expected + 1)), null);
  assert.equal(verifySignedChallengePayload(`${challengeToken}tamper`, String(expected)), null);
});
