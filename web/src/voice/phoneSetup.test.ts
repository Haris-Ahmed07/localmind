import { describe, expect, it } from 'vitest';
import { phoneLinks, sortAddresses } from './phoneSetup.js';

describe('sortAddresses', () => {
  it('puts a home Wi-Fi address first and Docker last', () => {
    expect(sortAddresses(['172.17.0.1', '100.95.24.78', '192.168.100.53', '10.0.0.4'], 'localhost')).toEqual(['192.168.100.53', '10.0.0.4', '100.95.24.78', '172.17.0.1']);
  });

  it('puts the address of the open page first, and removes doubles', () => {
    expect(sortAddresses(['192.168.1.2', '10.0.0.4', '10.0.0.4'], '10.0.0.4')).toEqual(['10.0.0.4', '192.168.1.2']);
  });
});

describe('phoneLinks', () => {
  it('builds the CA and secure links', () => {
    expect(phoneLinks('192.168.1.20', 3000, 3443)).toEqual({ ca: 'http://192.168.1.20:3000/ca.crt', secure: 'https://192.168.1.20:3443' });
  });

  it('has no secure link when HTTPS is off', () => {
    expect(phoneLinks('192.168.1.20', 3000, null).secure).toBeNull();
  });
});
