import { describe, expect, it } from 'vitest';
import { insecureHint, micMode, micProblem, secureUrl, type MicEnvironment } from './micSupport.js';

const secure: MicEnvironment = { isSecureContext: true, hasGetUserMedia: true, hasMediaRecorder: true, protocol: 'https:', hostname: '192.168.1.20', httpsPort: 3443 };
const plain: MicEnvironment = { ...secure, isSecureContext: false, protocol: 'http:' };

describe('micMode', () => {
  it('records live on a secure page', () => {
    expect(micMode(secure)).toBe('live');
  });

  it('opens the phone recorder on a page that is not secure, even without getUserMedia', () => {
    expect(micMode(plain)).toBe('file');
    expect(micMode({ ...plain, hasGetUserMedia: false, hasMediaRecorder: false })).toBe('file');
  });

  it('has no way on a secure page without recording support', () => {
    expect(micMode({ ...secure, hasGetUserMedia: false })).toBe('none');
    expect(micMode({ ...secure, hasMediaRecorder: false })).toBe('none');
  });
});

describe('micProblem', () => {
  it('is null when a way exists', () => {
    expect(micProblem(secure)).toBeNull();
    expect(micProblem(plain)).toBeNull();
  });

  it('explains a browser without recording support', () => {
    expect(micProblem({ ...secure, hasGetUserMedia: false })).toContain('cannot use the mic');
    expect(micProblem({ ...secure, hasMediaRecorder: false })).toContain('cannot record');
  });
});

describe('insecureHint', () => {
  it('names the https address when the server has HTTPS', () => {
    expect(insecureHint(plain)).toBe('On HTTP the phone recorder opens. For live mic, use https://192.168.1.20:3443 or the Chrome flag (see the README).');
  });

  it('shows a placeholder when HTTPS is off', () => {
    expect(insecureHint({ ...plain, httpsPort: null })).toContain('<HTTPS_PORT>');
  });
});

describe('secureUrl', () => {
  it('keeps the host, path, query and hash', () => {
    expect(secureUrl({ hostname: '192.168.1.20', pathname: '/', search: '?a=1', hash: '#/chat/x' }, 3443)).toBe('https://192.168.1.20:3443/?a=1#/chat/x');
  });

  it('brackets an IPv6 host', () => {
    expect(secureUrl({ hostname: '::1', pathname: '/', search: '', hash: '' }, 3443)).toBe('https://[::1]:3443/');
  });
});
