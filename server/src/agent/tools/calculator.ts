import { ToolError, stringArg, type Tool } from './types.js';

const MAX_LENGTH = 200;
const MAX_DEPTH = 50;

type Token = { kind: 'num'; value: number } | { kind: 'id'; name: string } | { kind: 'op'; op: string };

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, log2: Math.log2, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max,
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([a-zA-Z_]\w*)|(\*\*|[-+*/%^(),]))/y;
  let position = 0;
  while (position < input.length) {
    if (/^\s*$/.test(input.slice(position))) break;
    pattern.lastIndex = position;
    const match = pattern.exec(input);
    if (!match) throw new ToolError(`Unexpected character "${input.slice(position).trim()[0]}"`);
    position = pattern.lastIndex;
    if (match[1] !== undefined) tokens.push({ kind: 'num', value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ kind: 'id', name: match[2].toLowerCase() });
    else tokens.push({ kind: 'op', op: match[3] === '**' ? '^' : (match[3] as string) });
  }
  return tokens;
}

/** Recursive descent parser. It never uses eval or Function. */
class Parser {
  private position = 0;
  private depth = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): number {
    const value = this.expression();
    if (this.position < this.tokens.length) throw new ToolError('Unexpected input after the expression');
    return value;
  }

  private peekOp(...ops: string[]): string | null {
    const token = this.tokens[this.position];
    return token?.kind === 'op' && ops.includes(token.op) ? token.op : null;
  }

  private expression(): number {
    let value = this.term();
    for (let op = this.peekOp('+', '-'); op; op = this.peekOp('+', '-')) {
      this.position++;
      const right = this.term();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  private term(): number {
    let value = this.unary();
    for (let op = this.peekOp('*', '/', '%'); op; op = this.peekOp('*', '/', '%')) {
      this.position++;
      const right = this.unary();
      if ((op === '/' || op === '%') && right === 0) throw new ToolError('Division by zero');
      value = op === '*' ? value * right : op === '/' ? value / right : value % right;
    }
    return value;
  }

  private unary(): number {
    if (this.peekOp('-')) {
      this.position++;
      return -this.unary();
    }
    if (this.peekOp('+')) {
      this.position++;
      return this.unary();
    }
    return this.power();
  }

  // Power binds to the right: 2^3^2 is 2^(3^2). A unary minus on the exponent is allowed.
  private power(): number {
    const base = this.primary();
    if (!this.peekOp('^')) return base;
    this.position++;
    return base ** this.unary();
  }

  private primary(): number {
    if (++this.depth > MAX_DEPTH) throw new ToolError('The expression is nested too deep');
    try {
      const token = this.tokens[this.position++];
      if (!token) throw new ToolError('The expression ends too early');
      if (token.kind === 'num') return token.value;
      if (token.kind === 'op' && token.op === '(') {
        const value = this.expression();
        this.expectOp(')');
        return value;
      }
      if (token.kind === 'id') return this.identifier(token.name);
      throw new ToolError(`Unexpected "${token.op}"`);
    } finally {
      this.depth--;
    }
  }

  private identifier(name: string): number {
    const fn = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
    if (!fn) {
      if (Object.hasOwn(CONSTANTS, name)) return CONSTANTS[name] as number;
      throw new ToolError(`Unknown name "${name}"`);
    }
    this.expectOp('(');
    const args: number[] = [];
    if (!this.peekOp(')')) {
      args.push(this.expression());
      while (this.peekOp(',')) {
        this.position++;
        args.push(this.expression());
      }
    }
    this.expectOp(')');
    return fn(...args);
  }

  private expectOp(op: string): void {
    if (!this.peekOp(op)) throw new ToolError(`Expected "${op}"`);
    this.position++;
  }
}

export function evaluateExpression(input: string): number {
  if (input.length > MAX_LENGTH) throw new ToolError(`The expression is longer than ${MAX_LENGTH} characters`);
  const result = new Parser(tokenize(input)).parse();
  if (!Number.isFinite(result)) throw new ToolError('The result is not a finite number');
  return result;
}

export const calculatorTool: Tool = {
  name: 'calculator',
  description: 'Evaluate a math expression. Supports + - * / % ^, parentheses, pi, e and functions such as sqrt, sin, log, round, min, max.',
  parameters: { type: 'object', properties: { expression: { type: 'string', description: 'For example: (12.5 * 4) / 3' } }, required: ['expression'] },
  run: async (args) => String(evaluateExpression(stringArg(args, 'expression'))),
};
