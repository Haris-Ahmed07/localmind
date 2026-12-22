import { describe, expect, it } from 'vitest';
import { evaluateExpression } from './calculator.js';

describe('calculator', () => {
  it('follows operator precedence and associativity', () => {
    expect(evaluateExpression('1 + 2 * 3')).toBe(7);
    expect(evaluateExpression('(1 + 2) * 3')).toBe(9);
    expect(evaluateExpression('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluateExpression('-2 ^ 2')).toBe(-4);
    expect(evaluateExpression('2 ** -1')).toBe(0.5);
    expect(evaluateExpression('10 % 4')).toBe(2);
  });

  it('supports functions and constants', () => {
    expect(evaluateExpression('sqrt(16) + max(1, 5, 3)')).toBe(9);
    expect(evaluateExpression('round(pi * 100) / 100')).toBe(3.14);
    expect(evaluateExpression('1.5e2 + .5')).toBe(150.5);
  });

  it('rejects code and bad input', () => {
    for (const bad of ['process.exit()', 'constructor', '1 +', '(1', '1 2', 'alert(1)', '1; 2', '__proto__', '"a"']) {
      expect(() => evaluateExpression(bad)).toThrow();
    }
    expect(() => evaluateExpression('1 / 0')).toThrow(/zero/i);
    expect(() => evaluateExpression('9^9^9^9')).toThrow(/finite/);
    expect(() => evaluateExpression('1+'.repeat(150) + '1')).toThrow(/longer/);
    expect(() => evaluateExpression('('.repeat(80) + '1' + ')'.repeat(80))).toThrow(/deep/);
  });
});
