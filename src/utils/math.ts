import { parse, evaluate } from 'mathjs';

const MAX_EXPRESSION_LENGTH = 200;

const ALLOWED_FUNCTIONS = new Set([
  'abs',
  'acos',
  'asin',
  'atan',
  'cbrt',
  'ceil',
  'cos',
  'exp',
  'floor',
  'log',
  'log10',
  'log2',
  'max',
  'min',
  'pow',
  'round',
  'sin',
  'sqrt',
  'tan',
]);

const ALLOWED_SYMBOLS = new Set(['pi', 'e', 'tau', 'phi', ...ALLOWED_FUNCTIONS]);

/**
 * Evaluate a mathematical expression safely.
 *
 * Only arithmetic, a small whitelist of math functions, and the constants
 * `pi`, `e`, `tau`, and `phi` are permitted. The parsed AST is validated before
 * evaluation, so assignments, arrays, imports, or anything that is not a plain
 * arithmetic expression is rejected. No shell or JavaScript execution is
 * possible.
 */
export function safeEvaluate(expression: string): number {
  const expr = expression.trim();
  if (!expr) throw new Error('Empty expression');
  if (expr.length > MAX_EXPRESSION_LENGTH) throw new Error('Expression is too long');
  if (!/^[0-9a-zA-Z_+\-*/%^().,\s]+$/.test(expr)) {
    throw new Error('Expression contains invalid characters');
  }

  const node = parse(expr);
  let valid = true;

  node.traverse((n: any) => {
    if (!valid) return;
    switch (n.type) {
      case 'ConstantNode':
      case 'OperatorNode':
      case 'ParenthesisNode':
        break;
      case 'SymbolNode':
        if (!ALLOWED_SYMBOLS.has(n.name)) valid = false;
        break;
      case 'FunctionNode': {
        const fnName = typeof n.fn === 'string' ? n.fn : n.fn?.name;
        if (!fnName || !ALLOWED_FUNCTIONS.has(fnName)) valid = false;
        break;
      }
      default:
        valid = false;
    }
  });

  if (!valid) throw new Error('Unsupported expression');

  const result = evaluate(expr);
  if (typeof result !== 'number' || !Number.isFinite(result)) {
    throw new Error('Result is not a finite number');
  }
  return result;
}
