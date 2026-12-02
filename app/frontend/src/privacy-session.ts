let token: string | null = null;

export function privacyToken() { return token; }

export function setPrivacyToken(value: string | null) {
  token = value;
  window.dispatchEvent(new Event('privacy-session-change'));
}
