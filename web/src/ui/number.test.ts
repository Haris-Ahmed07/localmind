import { describe, expect, it } from 'vitest';
import { clampNumber, parseNumber } from './number.js';

describe('clampNumber', () => {
  it('keeps a value inside the bounds', () => {
    expect(clampNumber(5, { min: 1, max: 10 })).toBe(5);
    expect(clampNumber(-3, { min: 1, max: 10 })).toBe(1);
    expect(clampNumber(99, { min: 1, max: 10 })).toBe(10);
  });
  it('works with one bound or none', () => {
    expect(clampNumber(-3, { max: 10 })).toBe(-3);
    expect(clampNumber(99, { min: 1 })).toBe(99);
    expect(clampNumber(7, {})).toBe(7);
  });
});

describe('parseNumber', () => {
  it('returns null for empty or invalid text', () => {
    expect(parseNumber('', {})).toBeNull();
    expect(parseNumber('   ', {})).toBeNull();
    expect(parseNumber('abc', {})).toBeNull();
    expect(parseNumber('Infinity', {})).toBeNull();
  });
  it('clamps the parsed value', () => {
    expect(parseNumber('50', { min: 0, max: 32 })).toBe(32);
    expect(parseNumber('-1', { min: 0 })).toBe(0);
  });
  it('rounds to the step grid that starts at min', () => {
    expect(parseNumber('7', { min: 0, step: 5 })).toBe(5);
    expect(parseNumber('8', { min: 1, step: 5 })).toBe(6);
    expect(parseNumber('0.3', { step: 0.1 })).toBe(0.3);
    expect(parseNumber('0.7000001', { min: 0, step: 0.1 })).toBe(0.7);
  });
  it('clamps after rounding', () => {
    expect(parseNumber('9', { min: 0, max: 8, step: 4 })).toBe(8);
  });
});
