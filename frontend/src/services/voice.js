const voiceErrorMessages = {
  "not-allowed": "Microphone access was denied. Allow microphone access in your browser settings and try again.",
  "service-not-allowed": "This browser or device does not allow speech recognition. You can still type your question.",
  "no-speech": "No speech detected. Please try speaking again.",
  "audio-capture": "No microphone was found. Connect a microphone and try again.",
  network: "Voice recognition could not connect. Please try again or type your question.",
  aborted: "Voice input was cancelled.",
  "language-not-supported": "This language is not available for voice input. Choose another language or type your question."
};

export const getSpeechRecognition = (scope = globalThis) => scope.SpeechRecognition || scope.webkitSpeechRecognition || null;

export const getVoiceErrorMessage = (code) => voiceErrorMessages[code] || "Voice input ended unexpectedly. Please try again or type your question.";

export const isVoiceSecureContext = (scope = globalThis) => {
  const hostname = scope.location?.hostname;
  return scope.isSecureContext === true || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
};
