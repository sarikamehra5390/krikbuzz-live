import test from "node:test";
import assert from "node:assert/strict";
import { getSpeechRecognition, getVoiceErrorMessage, isVoiceSecureContext } from "../src/services/voice.js";

test("detects standard and prefixed speech recognition APIs", () => {
  class Standard {}
  class Prefixed {}
  assert.equal(getSpeechRecognition({ SpeechRecognition: Standard }), Standard);
  assert.equal(getSpeechRecognition({ webkitSpeechRecognition: Prefixed }), Prefixed);
  assert.equal(getSpeechRecognition({}), null);
});

test("maps browser voice errors to useful user messages", () => {
  assert.match(getVoiceErrorMessage("not-allowed"), /Microphone access was denied/);
  assert.match(getVoiceErrorMessage("no-speech"), /No speech detected/);
  assert.match(getVoiceErrorMessage("audio-capture"), /No microphone was found/);
  assert.match(getVoiceErrorMessage("network"), /could not connect/);
  assert.match(getVoiceErrorMessage("unrecognized"), /ended unexpectedly/);
});

test("allows secure contexts and localhost development only", () => {
  assert.equal(isVoiceSecureContext({ isSecureContext: true, location: { hostname: "example.com" } }), true);
  assert.equal(isVoiceSecureContext({ isSecureContext: false, location: { hostname: "localhost" } }), true);
  assert.equal(isVoiceSecureContext({ isSecureContext: false, location: { hostname: "example.com" } }), false);
});
