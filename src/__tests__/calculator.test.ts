import { safeEvaluate } from '../utils/math';

describe('Safe Calculator', () => {
  test('basic arithmetic', () => {
    expect(safeEvaluate('2 + 2')).toBe(4);
    expect(safeEvaluate('10 - 3')).toBe(7);
    expect(safeEvaluate('6 * 7')).toBe(42);
    expect(safeEvaluate('20 / 4')).toBe(5);
  });

  test('order of operations', () => {
    expect(safeEvaluate('2 + 3 * 4')).toBe(14);
    expect(safeEvaluate('(2 + 3) * 4')).toBe(20);
    expect(safeEvaluate('10 / 2 + 3')).toBe(8);
  });

  test('decimal numbers', () => {
    expect(safeEvaluate('1.5 + 2.5')).toBe(4);
    expect(safeEvaluate('0.1 + 0.2')).toBeCloseTo(0.3);
  });

  test('negative numbers', () => {
    expect(safeEvaluate('-5 + 3')).toBe(-2);
    expect(safeEvaluate('--5')).toBe(5);
  });

  test('powers and roots', () => {
    expect(safeEvaluate('2 ^ 3')).toBe(8);
    expect(safeEvaluate('sqrt(16)')).toBe(4);
    expect(safeEvaluate('9 ^ 0.5')).toBe(3);
  });

  test('whitelisted functions', () => {
    expect(safeEvaluate('sin(0)')).toBe(0);
    expect(safeEvaluate('cos(0)')).toBe(1);
    expect(safeEvaluate('log(10)')).toBeCloseTo(2.302585);
    expect(safeEvaluate('max(1, 5, 3)')).toBe(5);
    expect(safeEvaluate('min(1, 5, 3)')).toBe(1);
  });

  test('constants', () => {
    expect(safeEvaluate('pi')).toBeCloseTo(3.14159);
    expect(safeEvaluate('e')).toBeCloseTo(2.71828);
  });

  test('throws on invalid input', () => {
    expect(() => safeEvaluate('2 +')).toThrow();
    expect(() => safeEvaluate('foo')).toThrow();
    expect(() => safeEvaluate('')).toThrow();
  });

  test('rejects non-arithmetic expressions', () => {
    expect(() => safeEvaluate('a = 5')).toThrow();
    expect(() => safeEvaluate('[1, 2, 3]')).toThrow();
    expect(() => safeEvaluate('import("fs")')).toThrow();
    expect(() => safeEvaluate('require("fs").readFileSync("/etc/passwd")')).toThrow();
    expect(() => safeEvaluate('process.exit()')).toThrow();
  });

  test('rejects unsafe function names', () => {
    expect(() => safeEvaluate('random()')).toThrow();
    expect(() => safeEvaluate('accessor("x", 0)')).toThrow();
  });

  test('rejects non-finite results', () => {
    expect(() => safeEvaluate('1 / 0')).toThrow();
  });

  test('rejects overly long expressions', () => {
    expect(() => safeEvaluate('1 + '.repeat(60) + '1')).toThrow();
  });
});
